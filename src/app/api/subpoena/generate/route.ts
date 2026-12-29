import { NextRequest, NextResponse } from "next/server";
import JSZip from "jszip";
import type mysql from "mysql2/promise";
import { getPool } from "@/db";
import { getSessionUser } from "@/lib/auth";
import { hexToBuffer32 } from "@/lib/ip-utils";
import { invalidateEventsStatsCache } from "@/lib/events-cache";
import { buildFullEventWhereFromSearchParams } from "@/lib/events-query";
import { normalizeIspName } from "@/lib/isp-normalize";
import { generateSubpoenaDocx, type SubpoenaEventItem } from "@/lib/subpoena/docx-generator";
import {
  buildDestinationForPlatforms,
  getIspShortCode,
  isAisOrTrueDtac,
  matchIspContact,
  renderEmailDraft,
  type IspContactRow,
} from "@/lib/subpoena/matcher";
import {
  formatRegisterProviderName,
  formatRegisterRequestData,
  generateSubpoenaRegisterWorkbook,
  type RegisterLetterRow,
} from "@/lib/subpoena/register-excel";

export const maxDuration = 60;

interface GenerateBody {
  record_keys?: string[];
  filter_query?: string; // optional: load ALL matching filtered rows directly
  mode?: "preview" | "commit";
  letter_prefix?: string;
  start_number?: number;
  issue_date?: string; // YYYY-MM-DD
  due_date?: string; // YYYY-MM-DD
  case_summary?: string;
  contact_name?: string;
  contact_position?: string;
  contact_phone?: string;
  contact_email?: string;
  update_status?: boolean; // default true on commit
  // New batch rules (default ON per investigator policy):
  split_by_account?: boolean; // default true: 1 letter = 1 social account + 1 ISP
  max_ips_per_letter?: number; // default 5: max 5 IPs per letter
  skip_already_requested?: boolean; // default true: never re-request already requested items
  skip_window_duplicates?: boolean; // default true: skip other IPs in the same reported_date ±3d window for the same (account, ISP)
  mobile_min_gap_minutes?: number; // default 30: minimum gap for same-IP mobile events (15 / 30 / 60 min)
  // Register Excel metadata (matching [ปอท.]สมุดคุมออกหมาย_.xlsx):
  register_request_type?: string; // default "ภายใน"
  register_request_unit?: string; // default "ปอท"
  register_responsible?: string; // default "ชัย"
}

const WINDOW_COVERED_NOTE = "อยู่ในห้วงวันรับแจ้งที่ขอข้อมูลแล้ว";

function extractIsoDates(raw?: string | null): string[] {
  const s = String(raw || "").trim();
  if (!s) return [];
  const out: string[] = [];
  for (const m of s.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    out.push(`${m[1]}-${m[2]}-${m[3]}`);
  }
  for (const m of s.matchAll(/\b(\d{2})\/(\d{2})\/(\d{4})\b/g)) {
    out.push(`${m[3]}-${m[2]}-${m[1]}`);
  }
  return out;
}

function isoDateToUtcMs(isoDate: string): number {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function parseLocalTimeMs(localTime?: string | null): number {
  const m = String(localTime || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
}

type MobileOperatorKind = "AIS_MOBILE" | "TRUE_DTAC_MOBILE";

function getMobileOperatorKind(net?: string | null, own?: string | null): MobileOperatorKind | null {
  const norm = normalizeIspName(net, own);
  if (norm === "AIS Mobile (AWN)") return "AIS_MOBILE";
  if (norm === "TrueMove H" || norm === "DTAC TriNet") return "TRUE_DTAC_MOBILE";
  return null;
}

export interface SkippedRequestedItem {
  record_key: string;
  ip: string;
  port: string;
  local_time: string;
  account: string;
  platform: string;
  provider_name: string;
  existing_letter_number: string;
  status_label: string;
}

export interface SkippedWindowItem {
  record_key: string;
  ip: string;
  port: string;
  local_time: string;
  reported_date: string;
  account: string;
  platform: string;
  provider_name: string;
  skip_reason: string;
}

async function getNextSuggestedLetterNumber(pool: mysql.Pool, prefix: string): Promise<number> {
  const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const [rows] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT letter_number FROM ip_request_tracking WHERE letter_number LIKE ? ORDER BY ip_event_id DESC LIMIT 2000`,
    [`${prefix}%`]
  );
  let maxNum = 1000;
  const re = new RegExp(`^${escapedPrefix}(\\d+)`);
  for (const r of rows) {
    const m = String(r.letter_number || "").trim().match(re);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum && n < 999999) maxNum = n;
    }
  }
  // Also check pure numeric letter numbers in subpoena_letters / ip_request_tracking
  const [numRows] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT letter_number FROM subpoena_letters ORDER BY updated_at DESC LIMIT 500`
  );
  for (const r of numRows) {
    const raw = String(r.letter_number || "").trim();
    const m = raw.match(re) || raw.match(/^(\d{3,6})$/);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum && n < 999999) maxNum = n;
    }
  }
  return maxNum + 1;
}

function splitUniqueTokens(raw?: string | null): string[] {
  if (!raw) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const p of String(raw).split(/[\/,;\s]+/)) {
    const t = p.trim();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    if (user.role !== "master_admin") return NextResponse.json({ error: "forbidden" }, { status: 403 });

    const body = (await req.json().catch(() => null)) as GenerateBody | null;
    const hasFilterQuery = typeof body?.filter_query === "string" && body.filter_query.length > 0;
    const hasRecordKeys = Array.isArray(body?.record_keys) && body.record_keys.length > 0;

    if (!body || (!hasFilterQuery && !hasRecordKeys)) {
      return NextResponse.json(
        { error: "กรุณาเลือกรายการ IP อย่างน้อย 1 รายการ หรือใช้โหมดเลือกทั้งหมดตามตัวกรอง" },
        { status: 400 }
      );
    }

    const mode = body.mode === "commit" ? "commit" : "preview";
    const letterPrefix = String(body.letter_prefix || "ตช. 0026.(12)2/").trim();
    const todayIso = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    const issueDate = String(body.issue_date || todayIso).slice(0, 10);
    const defaultDue = new Date(Date.parse(issueDate + "T00:00:00Z") + 7 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const dueDate = String(body.due_date || defaultDue).slice(0, 10);
    const caseSummary = String(
      body.case_summary || "การกระทำความผิดเกี่ยวกับการฉ้อโกงทางออนไลน์ (หลอกลวงขายสินค้า/บริการทางออนไลน์)"
    ).trim();
    const contactName = String(body.contact_name || "ร้อยตำรวจเอก บุญชัย ถิรภัทรไพบูลย์").trim();
    const contactPosition = String(body.contact_position || "สารวัตร กก.2 บก.ปอท.").trim();
    const contactPhone = String(body.contact_phone || "0874427676").trim();
    const contactEmail = String(body.contact_email || "tcsd2@cib.go.th").trim();
    const shouldUpdateStatus = body.update_status !== false;

    // Batch generation policy defaults
    const splitByAccount = body.split_by_account === true; // default false: pack up to 5 IPs per ISP letter
    const maxIpsPerLetter =
      typeof body.max_ips_per_letter === "number" && Number.isFinite(body.max_ips_per_letter)
        ? Math.max(1, Math.min(50, Math.floor(body.max_ips_per_letter)))
        : 5;
    const skipAlreadyRequested = body.skip_already_requested !== false; // default true
    const skipWindowDuplicates = body.skip_window_duplicates !== false; // default true
    const mobileMinGapMinutes =
      typeof body.mobile_min_gap_minutes === "number" && Number.isFinite(body.mobile_min_gap_minutes)
        ? Math.max(5, Math.min(240, Math.floor(body.mobile_min_gap_minutes)))
        : 30;

    // Register Excel metadata
    const registerRequestType = String(body.register_request_type || "ภายใน").trim() || "ภายใน";
    const registerRequestUnit = String(body.register_request_unit || "ปอท").trim() || "ปอท";
    const registerResponsible = String(body.register_responsible || "ชัย").trim() || "ชัย";

    const pool = getPool();

    // 1. Load ISP contacts directory
    const [contactRows] = await pool.query<mysql.RowDataPacket[]>(
      `SELECT id, provider_code, provider_name, category, is_thai_isp, recipient, email_recipient,
              head_office_address, aliases, primary_channel, email_to, email_cc,
              email_subject_template, email_body_template, language, notes
       FROM isp_contacts
       ORDER BY is_thai_isp DESC, id ASC`
    );
    const contacts: IspContactRow[] = contactRows.map((r) => ({
      id: Number(r.id),
      provider_code: String(r.provider_code || ""),
      provider_name: String(r.provider_name || ""),
      category: String(r.category || ""),
      is_thai_isp: Number(r.is_thai_isp || 0),
      recipient: String(r.recipient || ""),
      email_recipient: String(r.email_recipient || ""),
      head_office_address: String(r.head_office_address || ""),
      aliases: String(r.aliases || ""),
      primary_channel: String(r.primary_channel || ""),
      email_to: String(r.email_to || ""),
      email_cc: String(r.email_cc || ""),
      email_subject_template: String(r.email_subject_template || ""),
      email_body_template: String(r.email_body_template || ""),
      language: String(r.language || "TH"),
      notes: String(r.notes || ""),
    }));

    // 2. Load selected IP events (either by explicit record_keys OR by active filter_query)
    let eventRows: mysql.RowDataPacket[] = [];
    let truncatedByLimit = false;
    const MAX_BATCH_EVENTS = 5000;

    if (hasRecordKeys && !hasFilterQuery) {
      const uniqueHexKeys = [
        ...new Set(
          (body.record_keys || [])
            .map((k) => String(k || "").trim().toLowerCase())
            .filter((k) => /^[0-9a-f]{64}$/.test(k))
        ),
      ];
      if (!uniqueHexKeys.length) {
        return NextResponse.json({ error: "ไม่พบ record_key ที่ถูกต้อง" }, { status: 400 });
      }
      if (uniqueHexKeys.length > MAX_BATCH_EVENTS) {
        return NextResponse.json(
          { error: `รองรับสูงสุด ${MAX_BATCH_EVENTS.toLocaleString("th-TH")} รายการต่อครั้ง` },
          { status: 400 }
        );
      }

      const keyBufs = uniqueHexKeys.map((k) => hexToBuffer32(k));
      const [rows] = await pool.query<mysql.RowDataPacket[]>(
        `SELECT e.id, LOWER(HEX(e.record_key)) AS record_key, e.platform, e.port,
                DATE_FORMAT(e.event_local, '%Y-%m-%d %H:%i:%s') AS local_time,
                COALESCE(e.reported_date, '') AS reported_date,
                INET6_NTOA(e.ip_bin) AS ip,
                COALESCE(e.tpo_code, '') AS tpo_code,
                COALESCE(e.inst_id, '') AS inst_id,
                COALESCE(r.network_name, '') AS network,
                COALESCE(r.owner_name, '') AS owner,
                COALESCE(r.country, '') AS country,
                e.account_id,
                COALESCE(sa.account_name, '') AS account,
                e.no_ip_data,
                COALESCE(t.requested, 0) AS already_requested,
                COALESCE(t.replied, 0) AS already_replied,
                COALESCE(t.received, 0) AS already_received,
                COALESCE(t.unavailable, 0) AS already_unavailable,
                COALESCE(t.no_ip_request_needed, 0) AS already_no_need,
                COALESCE(TRIM(t.letter_number), '') AS existing_letter_number
         FROM ip_events e
         JOIN social_accounts sa ON sa.id = e.account_id
         LEFT JOIN rdap_networks r ON r.id = e.rdap_network_id
         LEFT JOIN ip_request_tracking t ON t.ip_event_id = e.id
         WHERE e.record_key IN (?)
         ORDER BY sa.account_name ASC, e.event_local ASC, e.id ASC`,
        [keyBufs]
      );
      eventRows = rows;
    } else {
      const sp = new URLSearchParams(body.filter_query || "");
      const { whereSql, params } = buildFullEventWhereFromSearchParams(sp);
      const [rows] = await pool.query<mysql.RowDataPacket[]>(
        `SELECT e.id, LOWER(HEX(e.record_key)) AS record_key, e.platform, e.port,
                DATE_FORMAT(e.event_local, '%Y-%m-%d %H:%i:%s') AS local_time,
                COALESCE(e.reported_date, '') AS reported_date,
                INET6_NTOA(e.ip_bin) AS ip,
                COALESCE(e.tpo_code, '') AS tpo_code,
                COALESCE(e.inst_id, '') AS inst_id,
                COALESCE(r.network_name, '') AS network,
                COALESCE(r.owner_name, '') AS owner,
                COALESCE(r.country, '') AS country,
                e.account_id,
                COALESCE(sa.account_name, '') AS account,
                e.no_ip_data,
                COALESCE(t.requested, 0) AS already_requested,
                COALESCE(t.replied, 0) AS already_replied,
                COALESCE(t.received, 0) AS already_received,
                COALESCE(t.unavailable, 0) AS already_unavailable,
                COALESCE(t.no_ip_request_needed, 0) AS already_no_need,
                COALESCE(TRIM(t.letter_number), '') AS existing_letter_number
         FROM ip_events e
         JOIN social_accounts sa ON sa.id = e.account_id
         LEFT JOIN rdap_networks r ON r.id = e.rdap_network_id
         LEFT JOIN ip_request_tracking t ON t.ip_event_id = e.id
         ${whereSql}
         ORDER BY sa.account_name ASC, e.event_local ASC, e.id ASC
         LIMIT ${MAX_BATCH_EVENTS + 1}`,
        params
      );
      if (rows.length > MAX_BATCH_EVENTS) {
        truncatedByLimit = true;
        eventRows = rows.slice(0, MAX_BATCH_EVENTS);
      } else {
        eventRows = rows;
      }
    }

    const withIpRows = eventRows.filter((r) => !Number(r.no_ip_data) && r.ip && r.local_time);
    const skippedNoIpCount = eventRows.length - withIpRows.length;

    if (!withIpRows.length) {
      return NextResponse.json(
        { error: "รายการที่เลือกไม่มีข้อมูล IP หรือเวลาที่สามารถออกหมายเรียกได้" },
        { status: 400 }
      );
    }

    // 3. Separate already-requested items (Rule 5: warn via popup & do not duplicate!)
    const skippedAlreadyRequested: SkippedRequestedItem[] = [];
    const pendingRows: mysql.RowDataPacket[] = [];

    for (const r of withIpRows) {
      const isReq =
        Number(r.already_requested) === 1 ||
        Number(r.already_replied) === 1 ||
        Number(r.already_received) === 1 ||
        Boolean(String(r.existing_letter_number || "").trim());

      if (skipAlreadyRequested && isReq) {
        const net = String(r.network || "").trim();
        const own = String(r.owner || "").trim();
        const matched = matchIspContact(contacts, net, own);
        const statusLabel =
          Number(r.already_received) === 1
            ? "ได้รับข้อมูลแล้ว"
            : Number(r.already_replied) === 1
            ? "ตอบกลับแล้ว"
            : "ขอข้อมูลแล้ว";
        skippedAlreadyRequested.push({
          record_key: String(r.record_key),
          ip: String(r.ip),
          port: r.port !== null && r.port !== undefined && Number(r.port) > 0 ? String(r.port) : "",
          local_time: String(r.local_time),
          account: String(r.account || ""),
          platform: String(r.platform || ""),
          provider_name: matched ? matched.provider_name : net || own || "ไม่ระบุผู้ให้บริการ",
          existing_letter_number: String(r.existing_letter_number || ""),
          status_label: statusLabel,
        });
        continue;
      }

      pendingRows.push(r);
    }

    // 4. Determine starting sequence number (Rule 6)
    const suggestedStart = await getNextSuggestedLetterNumber(pool, letterPrefix);
    const startNum =
      typeof body.start_number === "number" && Number.isFinite(body.start_number) && body.start_number >= 1
        ? Math.floor(body.start_number)
        : suggestedStart;

    // If all selected items were already requested, return cleanly so UI shows popup alert!
    if (!pendingRows.length) {
      return NextResponse.json({
        ok: true,
        mode,
        suggested_start_number: suggestedStart,
        start_number: startNum,
        end_number: startNum,
        letter_prefix: letterPrefix,
        issue_date: issueDate,
        due_date: dueDate,
        total_input: eventRows.length,
        total_selected: 0,
        skipped_no_ip_count: skippedNoIpCount,
        skipped_already_requested_count: skippedAlreadyRequested.length,
        skipped_already_requested: skippedAlreadyRequested.slice(0, 200),
        skipped_window_count: 0,
        skipped_window_items: [],
        updated_window_events: 0,
        truncated_by_limit: truncatedByLimit,
        total_letters: 0,
        updated_events: 0,
        zip_filename: null,
        zip_base64: null,
        register_excel_filename: null,
        register_excel_base64: null,
        register_rows: [],
        letters: [],
      });
    }

    // 4.5 Deduplicate within reported_date ±3 days per (Social Account + ISP) within the current batch
    // Special rule for AIS Mobile (AWN) & TRUE/DTAC Mobile: link all reported_dates of each social account, pick up to 3 items per (rd ± 3d) window >= 30 minutes apart.
    const THREE_DAYS_MS = 3 * 86_400_000;
    const mobileMinGapMs = mobileMinGapMinutes * 60_000;
    const windowCoveredEventIds: number[] = [];
    const skippedWindowItems: SkippedWindowItem[] = [];
    const pushSkippedWindowItem = (r: mysql.RowDataPacket, skipReason: string) => {
      const net = String(r.network || "").trim();
      const own = String(r.owner || "").trim();
      const matched = matchIspContact(contacts, net, own);
      skippedWindowItems.push({
        record_key: String(r.record_key),
        ip: String(r.ip),
        port: r.port !== null && r.port !== undefined && Number(r.port) > 0 ? String(r.port) : "",
        local_time: String(r.local_time),
        reported_date: String(r.reported_date || ""),
        account: String(r.account || ""),
        platform: String(r.platform || ""),
        provider_name: matched ? matched.provider_name : net || own || "ไม่ระบุผู้ให้บริการ",
        skip_reason: skipReason,
      });
    };
    let activePendingRows: mysql.RowDataPacket[] = pendingRows;

    if (pendingRows.length > 0) {
      const accountAllRdMsMap = new Map<string, Set<number>>();
      const getAccWindowKey = (r: mysql.RowDataPacket) => {
        const accId = Number(r.account_id) || 0;
        const accName = String(r.account || "").trim() || "(ไม่ระบุบัญชี)";
        return accId > 0 ? `ID:${accId}` : `NAME:${accName.toLowerCase()}`;
      };

      for (const r of pendingRows) {
        const accWindowKey = getAccWindowKey(r);
        let rdSet = accountAllRdMsMap.get(accWindowKey);
        if (!rdSet) {
          rdSet = new Set<number>();
          accountAllRdMsMap.set(accWindowKey, rdSet);
        }
        for (const rdIso of extractIsoDates(r.reported_date)) {
          const rdMs = isoDateToUtcMs(rdIso);
          if (Number.isFinite(rdMs)) rdSet.add(rdMs);
        }
      }

      const mobileSpecialRows: mysql.RowDataPacket[] = [];
      const otherPendingRows: mysql.RowDataPacket[] = [];
      for (const r of pendingRows) {
        if (getMobileOperatorKind(r.network, r.owner) !== null) {
          mobileSpecialRows.push(r);
        } else {
          otherPendingRows.push(r);
        }
      }

      // 4.5a Other ISPs: deduplicate 1 representative per (account + ISP + reported_date ±3d)
      let keptOtherRows: mysql.RowDataPacket[] = otherPendingRows;
      if (skipWindowDuplicates && otherPendingRows.length > 0) {
        type AnnotatedPending = {
          row: mysql.RowDataPacket;
          accWindowKey: string;
          ispKey: string;
          evMs: number;
          matchedRdMs: number | null;
          diffToRdMs: number;
        };

        const annotated: AnnotatedPending[] = otherPendingRows.map((r) => {
          const net = String(r.network || "").trim();
          const own = String(r.owner || "").trim();
          const matched = matchIspContact(contacts, net, own);
          const ispKey = matched ? matched.provider_code : `RAW:${net || own || "UNKNOWN"}`;
          const accWindowKey = getAccWindowKey(r);

          const evIso = extractIsoDates(r.local_time)[0];
          const evMs = evIso ? isoDateToUtcMs(evIso) : NaN;
          const rdMsList = extractIsoDates(r.reported_date).map(isoDateToUtcMs).filter(Number.isFinite);

          let matchedRdMs: number | null = null;
          let diffToRdMs = Number.POSITIVE_INFINITY;
          if (Number.isFinite(evMs) && rdMsList.length > 0) {
            for (const rdMs of rdMsList) {
              const diff = Math.abs(evMs - rdMs);
              if (diff <= THREE_DAYS_MS && diff < diffToRdMs) {
                diffToRdMs = diff;
                matchedRdMs = rdMs;
              }
            }
          }

          return { row: r, accWindowKey, ispKey, evMs, matchedRdMs, diffToRdMs };
        });

        annotated.sort((a, b) => {
          if (a.diffToRdMs !== b.diffToRdMs) return a.diffToRdMs - b.diffToRdMs;
          const ta = String(a.row.local_time || "");
          const tb = String(b.row.local_time || "");
          if (ta !== tb) return ta.localeCompare(tb);
          return Number(a.row.id) - Number(b.row.id);
        });

        const batchClaimedEvMsMap = new Map<string, number[]>();
        const batchClaimedRdSet = new Set<string>();
        const kept: mysql.RowDataPacket[] = [];

        for (const item of annotated) {
          if (item.matchedRdMs === null || !Number.isFinite(item.evMs)) {
            kept.push(item.row);
            continue;
          }

          const pairKey = `${item.accWindowKey}::${item.ispKey}`;
          const rdWindowKey = `${pairKey}::${item.matchedRdMs}`;

          const batchEvList = batchClaimedEvMsMap.get(pairKey) || [];
          const coveredByBatch =
            batchClaimedRdSet.has(rdWindowKey) ||
            batchEvList.some((bEvMs) => Math.abs(bEvMs - item.matchedRdMs!) <= THREE_DAYS_MS);

          if (coveredByBatch) {
            windowCoveredEventIds.push(Number(item.row.id));
            pushSkippedWindowItem(item.row, "อยู่ในห้วงวันรับแจ้ง ±3 วันเดียวกับรายการที่เลือกแล้ว");
            continue;
          }

          kept.push(item.row);
          batchClaimedRdSet.add(rdWindowKey);
          batchEvList.push(item.evMs);
          batchClaimedEvMsMap.set(pairKey, batchEvList);
        }

        keptOtherRows = kept;
      }

      // 4.5b AIS Mobile & TRUE/DTAC Mobile: link all reported_dates of each social account, pick up to 3 items per (rd ± 3d) >= 1 hour apart
      const keptAisMobileRows: mysql.RowDataPacket[] = [];
      if (mobileSpecialRows.length > 0) {
        const mobileByAccAndKind = new Map<string, { accKey: string; rows: mysql.RowDataPacket[] }>();
        for (const r of mobileSpecialRows) {
          const accKey = getAccWindowKey(r);
          const kind = getMobileOperatorKind(r.network, r.owner) || "AIS_MOBILE";
          const k = `${accKey}::${kind}`;
          let entry = mobileByAccAndKind.get(k);
          if (!entry) {
            entry = { accKey, rows: [] };
            mobileByAccAndKind.set(k, entry);
          }
          entry.rows.push(r);
        }

        for (const { accKey, rows } of mobileByAccAndKind.values()) {
          const rdMsList = Array.from(accountAllRdMsMap.get(accKey) || []).sort((a, b) => a - b);
          if (rdMsList.length === 0) {
            keptAisMobileRows.push(...rows);
            continue;
          }

          const items = rows.map((r) => {
            const evIso = extractIsoDates(r.local_time)[0];
            return {
              id: Number(r.id),
              ip: String(r.ip || "").trim(),
              row: r,
              evDateMs: evIso ? isoDateToUtcMs(evIso) : NaN,
              evTimeMs: parseLocalTimeMs(r.local_time),
            };
          });

          const selectedIds = new Set<number>();
          const selectedItems: typeof items = [];
          const inAnyWindowIds = new Set<number>();
          const rejectedTooCloseIds = new Set<number>();

          for (const rdMs of rdMsList) {
            const candidates = items.filter(
              (it) => Number.isFinite(it.evDateMs) && Math.abs(it.evDateMs - rdMs) <= THREE_DAYS_MS
            );
            for (const c of candidates) inAnyWindowIds.add(c.id);

            candidates.sort((a, b) => {
              const da = Math.abs(a.evDateMs - rdMs);
              const db = Math.abs(b.evDateMs - rdMs);
              if (da !== db) return da - db;
              if (Number.isFinite(a.evTimeMs) && Number.isFinite(b.evTimeMs) && a.evTimeMs !== b.evTimeMs) {
                return a.evTimeMs - b.evTimeMs;
              }
              return a.id - b.id;
            });

            const pickedInWindow: typeof candidates = [];
            for (const c of candidates) {
              if (pickedInWindow.length >= 3) break;
              if (selectedIds.has(c.id)) continue;
              const farEnough = pickedInWindow.every(
                (p) =>
                  p.ip !== c.ip ||
                  !Number.isFinite(c.evTimeMs) ||
                  !Number.isFinite(p.evTimeMs) ||
                  Math.abs(c.evTimeMs - p.evTimeMs) >= mobileMinGapMs
              );
              if (farEnough) {
                pickedInWindow.push(c);
                selectedIds.add(c.id);
                selectedItems.push(c);
              } else {
                rejectedTooCloseIds.add(c.id);
              }
            }
          }

          // Pass 2: Ensure each social account has at least 5 items (or >= 4) whenever available:
          // First prefer distinct IPs not yet selected, then additional timestamps >= 30 min apart for same IP.
          const MIN_MOBILE_ITEMS_PER_ACCOUNT = 5;
          if (selectedIds.size < MIN_MOBILE_ITEMS_PER_ACCOUNT) {
            const selectedIps = new Set(selectedItems.map((s) => s.ip));
            const minDiffToAnyRd = (evDateMs: number) => {
              if (!Number.isFinite(evDateMs)) return Number.POSITIVE_INFINITY;
              let best = Number.POSITIVE_INFINITY;
              for (const rdMs of rdMsList) {
                const d = Math.abs(evDateMs - rdMs);
                if (d < best) best = d;
              }
              return best;
            };

            const remaining = items
              .filter((it) => !selectedIds.has(it.id))
              .sort((a, b) => {
                const aIn = inAnyWindowIds.has(a.id) ? 0 : 1;
                const bIn = inAnyWindowIds.has(b.id) ? 0 : 1;
                if (aIn !== bIn) return aIn - bIn;
                const da = minDiffToAnyRd(a.evDateMs);
                const db = minDiffToAnyRd(b.evDateMs);
                if (da !== db) return da - db;
                if (Number.isFinite(a.evTimeMs) && Number.isFinite(b.evTimeMs) && a.evTimeMs !== b.evTimeMs) {
                  return a.evTimeMs - b.evTimeMs;
                }
                return a.id - b.id;
              });

            // 2a: Pick distinct new IPs first
            for (const c of remaining) {
              if (selectedIds.size >= MIN_MOBILE_ITEMS_PER_ACCOUNT) break;
              if (!selectedIps.has(c.ip)) {
                selectedIds.add(c.id);
                selectedItems.push(c);
                selectedIps.add(c.ip);
                rejectedTooCloseIds.delete(c.id);
              }
            }

            // 2b: If still < 5, pick same-IP items >= 30 min apart from already-selected items of that IP
            if (selectedIds.size < MIN_MOBILE_ITEMS_PER_ACCOUNT) {
              for (const c of remaining) {
                if (selectedIds.size >= MIN_MOBILE_ITEMS_PER_ACCOUNT) break;
                if (selectedIds.has(c.id)) continue;
                const farEnough = selectedItems.every(
                  (p) =>
                    p.ip !== c.ip ||
                    !Number.isFinite(c.evTimeMs) ||
                    !Number.isFinite(p.evTimeMs) ||
                    Math.abs(c.evTimeMs - p.evTimeMs) >= mobileMinGapMs
                );
                if (farEnough) {
                  selectedIds.add(c.id);
                  selectedItems.push(c);
                  rejectedTooCloseIds.delete(c.id);
                }
              }
            }
          }

          for (const it of items) {
            if (selectedIds.has(it.id) || !inAnyWindowIds.has(it.id)) {
              keptAisMobileRows.push(it.row);
            } else if (skipWindowDuplicates) {
              windowCoveredEventIds.push(it.id);
              const reason = rejectedTooCloseIds.has(it.id)
                ? `เลข IP เดียวกันและเวลาห่างจากรายการที่เลือกไม่ถึง ${mobileMinGapMinutes} นาที (ในห้วงวันรับแจ้ง ±3 วัน)`
                : "เกินจำนวนคัดเลือก (ครบตามโควตาวันรับแจ้ง ±3 วัน และขั้นต่ำ 5 รายการของบัญชีนี้แล้ว)";
              pushSkippedWindowItem(it.row, reason);
            } else {
              keptAisMobileRows.push(it.row);
            }
          }
        }
      }

      activePendingRows = [...keptOtherRows, ...keptAisMobileRows];
      activePendingRows.sort((a, b) => {
        const ta = String(a.local_time || "");
        const tb = String(b.local_time || "");
        if (ta !== tb) return ta.localeCompare(tb);
        return Number(a.id) - Number(b.id);
      });
    }

    // 5. Group by (Social Account + ISP) [Rules 1, 2, 4] then chunk by maxIpsPerLetter [Rule 3]
    interface RawGroupBucket {
      account_key: string;
      account_name: string;
      isp_key: string;
      is_mobile_special: boolean;
      contact: IspContactRow | null;
      display_name: string;
      recipient: string;
      address: string;
      platforms: Set<string>;
      accounts: Set<string>;
      tpo_codes: Set<string>;
      inst_ids: Set<string>;
      items: Array<{
        event_id: number;
        record_key: string;
        ip: string;
        port: string;
        local_time: string;
        account: string;
        platform: string;
        tpo_codes: string[];
        inst_ids: string[];
      }>;
    }

    const rawGroupMap = new Map<string, RawGroupBucket>();

    for (const r of activePendingRows) {
      const net = String(r.network || "").trim();
      const own = String(r.owner || "").trim();
      const matched = matchIspContact(contacts, net, own);
      const mobileKind = getMobileOperatorKind(net, own);
      const baseIspKey = matched ? matched.provider_code : `RAW:${net || own || "UNKNOWN"}`;
      const ispKey = mobileKind ? `${baseIspKey}:${mobileKind}` : baseIspKey;

      const accName = String(r.account || "").trim() || "(ไม่ระบุบัญชี)";
      const useAccountSplit = splitByAccount || mobileKind !== null;
      const accKey = useAccountSplit ? `ACC:${Number(r.account_id) || accName.toLowerCase()}` : "ALL_ACCOUNTS";
      const compositeKey = `${accKey}::${ispKey}`;

      let bucket = rawGroupMap.get(compositeKey);
      if (!bucket) {
        const displayName = matched ? matched.provider_name : net || own || "ไม่ระบุผู้ให้บริการ";
        bucket = {
          account_key: accKey,
          account_name: useAccountSplit ? accName : "",
          isp_key: ispKey,
          is_mobile_special: mobileKind !== null,
          contact: matched,
          display_name: displayName,
          recipient: matched?.recipient || `กรรมการผู้จัดการ ${displayName}`,
          address: matched?.head_office_address || "-",
          platforms: new Set<string>(),
          accounts: new Set<string>(),
          tpo_codes: new Set<string>(),
          inst_ids: new Set<string>(),
          items: [],
        };
        rawGroupMap.set(compositeKey, bucket);
      }

      const itemPlatform = r.platform ? String(r.platform) : "";
      const itemTpos = splitUniqueTokens(r.tpo_code);
      const itemInsts = splitUniqueTokens(r.inst_id);
      if (itemPlatform) bucket.platforms.add(itemPlatform);
      if (accName) bucket.accounts.add(accName);
      itemTpos.forEach((t) => bucket!.tpo_codes.add(t));
      itemInsts.forEach((ins) => bucket!.inst_ids.add(ins));

      bucket.items.push({
        event_id: Number(r.id),
        record_key: String(r.record_key),
        ip: String(r.ip),
        port: r.port !== null && r.port !== undefined && Number(r.port) > 0 ? String(r.port) : "",
        local_time: String(r.local_time),
        account: accName,
        platform: itemPlatform,
        tpo_codes: itemTpos,
        inst_ids: itemInsts,
      });
    }

    // Sort groups cleanly: Account Name ASC -> Thai ISPs first -> ISP Name ASC
    const sortedRawGroups = Array.from(rawGroupMap.values()).sort((a, b) => {
      if (splitByAccount) {
        const ac = a.account_name.localeCompare(b.account_name, "th");
        if (ac !== 0) return ac;
      }
      const ta = a.contact?.is_thai_isp ?? 0;
      const tb = b.contact?.is_thai_isp ?? 0;
      if (tb !== ta) return tb - ta;
      return a.display_name.localeCompare(b.display_name, "th");
    });

    // Split each group into letters of at most maxIpsPerLetter (default 5 IPs)
    interface LetterChunk {
      group_key: string;
      account_name: string;
      part_index: number;
      part_total: number;
      isp_key: string;
      contact: IspContactRow | null;
      display_name: string;
      recipient: string;
      address: string;
      platforms: string[];
      accounts: string[];
      tpo_codes: string[];
      inst_ids: string[];
      event_ids: number[];
      record_keys: string[];
      events: SubpoenaEventItem[];
    }

    const letterChunks: LetterChunk[] = [];

    for (const grp of sortedRawGroups) {
      // Sort events chronologically
      grp.items.sort((a, b) => a.local_time.localeCompare(b.local_time) || a.event_id - b.event_id);

      // Deduplicate exact (ip, port, local_time) entries so 1 letter doesn't waste slots on identical rows,
      // while retaining all underlying event_ids for DB status updates.
      const uniqueSlots: Array<{
        event: SubpoenaEventItem;
        event_ids: number[];
        record_keys: string[];
        accounts: Set<string>;
        platforms: Set<string>;
        tpo_codes: Set<string>;
        inst_ids: Set<string>;
      }> = [];
      const slotIndex = new Map<string, number>();

      for (const it of grp.items) {
        const sig = `${it.ip}|${it.port}|${it.local_time}`;
        const existingIdx = slotIndex.get(sig);
        if (existingIdx !== undefined) {
          const sl = uniqueSlots[existingIdx];
          sl.event_ids.push(it.event_id);
          sl.record_keys.push(it.record_key);
          if (it.account) sl.accounts.add(it.account);
          if (it.platform) sl.platforms.add(it.platform);
          it.tpo_codes.forEach((t) => sl.tpo_codes.add(t));
          it.inst_ids.forEach((ins) => sl.inst_ids.add(ins));
        } else {
          slotIndex.set(sig, uniqueSlots.length);
          uniqueSlots.push({
            event: { ip: it.ip, port: it.port, local_time: it.local_time },
            event_ids: [it.event_id],
            record_keys: [it.record_key],
            accounts: new Set(it.account ? [it.account] : []),
            platforms: new Set(it.platform ? [it.platform] : []),
            tpo_codes: new Set(it.tpo_codes),
            inst_ids: new Set(it.inst_ids),
          });
        }
      }

      const letterSlices: Array<typeof uniqueSlots> = [];
      if (grp.is_mobile_special) {
        const ipCounts = new Map<string, number>();
        for (const s of uniqueSlots) {
          ipCounts.set(s.event.ip, (ipCounts.get(s.event.ip) || 0) + 1);
        }
        const distinctIpSlots = uniqueSlots.filter((s) => (ipCounts.get(s.event.ip) || 0) === 1);
        const repeatedIpSlots = uniqueSlots.filter((s) => (ipCounts.get(s.event.ip) || 0) > 1);

        for (let i = 0; i < distinctIpSlots.length; i += maxIpsPerLetter) {
          letterSlices.push(distinctIpSlots.slice(i, i + maxIpsPerLetter));
        }
        for (const s of repeatedIpSlots) {
          letterSlices.push([s]);
        }
      } else {
        for (let i = 0; i < uniqueSlots.length; i += maxIpsPerLetter) {
          letterSlices.push(uniqueSlots.slice(i, i + maxIpsPerLetter));
        }
      }

      const totalParts = Math.max(1, letterSlices.length);

      for (let p = 0; p < totalParts; p++) {
        const slice = letterSlices[p] || [];
        const slicePlatforms = Array.from(new Set(slice.flatMap((s) => Array.from(s.platforms))));
        const sliceAccounts = Array.from(new Set(slice.flatMap((s) => Array.from(s.accounts))));
        const sliceTpos = Array.from(new Set(slice.flatMap((s) => Array.from(s.tpo_codes))));
        const sliceInsts = Array.from(new Set(slice.flatMap((s) => Array.from(s.inst_ids))));

        letterChunks.push({
          group_key: `${grp.account_key}::${grp.isp_key}::P${p + 1}`,
          account_name: grp.account_name || sliceAccounts.join(" / "),
          part_index: p + 1,
          part_total: totalParts,
          isp_key: grp.isp_key,
          contact: grp.contact,
          display_name: grp.display_name,
          recipient: grp.recipient,
          address: grp.address,
          platforms: slicePlatforms,
          accounts: sliceAccounts,
          tpo_codes: sliceTpos,
          inst_ids: sliceInsts,
          event_ids: slice.flatMap((s) => s.event_ids),
          record_keys: slice.flatMap((s) => s.record_keys),
          events: slice.map((s) => s.event),
        });
      }
    }

    // 6. Build previews (and DOCX + Excel Register + ZIP + DB updates on commit)
    const zipOut = mode === "commit" ? new JSZip() : null;
    const results: Array<{
      group_key: string;
      seq_no: number;
      provider_code: string;
      provider_name: string;
      is_thai_isp: boolean;
      matched_preset: boolean;
      letter_no: string;
      docx_filename: string;
      recipient: string;
      address: string;
      event_count: number;
      account_name: string;
      part_index: number;
      part_total: number;
      tpo_codes: string[];
      accounts: string[];
      platforms: string[];
      events: SubpoenaEventItem[];
      email: ReturnType<typeof renderEmailDraft>;
    }> = [];

    const registerRows: RegisterLetterRow[] = [];
    let totalDbUpdated = 0;

    const issueYearMatch = issueDate.match(/^(\d{4})-/);
    const thaiYear2Digit = String(
      ((issueYearMatch ? Number(issueYearMatch[1]) : new Date().getFullYear()) + 543) % 100
    ).padStart(2, "0");

    for (let i = 0; i < letterChunks.length; i++) {
      const g = letterChunks[i];
      const seqNo = startNum + i;
      const letterNo = `${letterPrefix}${seqNo}`;
      const destination = buildDestinationForPlatforms(g.platforms);
      const ispShort = getIspShortCode(g.contact, g.display_name);
      const docxFilename = `TCSD2_${thaiYear2Digit}-${seqNo}_${ispShort}.docx`;
      const includeTrafficLog90d = !isAisOrTrueDtac(g.contact?.provider_code, g.display_name, g.isp_key);

      const caseNameForReg =
        g.tpo_codes.length > 0
          ? `TPO (${g.tpo_codes.slice(0, 3).join(", ")})`
          : g.inst_ids.length > 0
          ? `TPO (${g.inst_ids.slice(0, 2).join(", ")})`
          : "TPO";

      const regRow: RegisterLetterRow = {
        seq_no: seqNo,
        letter_no: letterNo,
        provider_name: formatRegisterProviderName(g.display_name),
        request_type: registerRequestType,
        request_unit: registerRequestUnit,
        case_name: caseNameForReg,
        account: g.account_name || g.accounts.join(" / "),
        issue_date: issueDate,
        responsible_person: registerResponsible,
        events: g.events,
      };
      registerRows.push(regRow);

      const email = renderEmailDraft({
        contact: g.contact,
        fallbackName: g.display_name,
        letter_no: letterNo,
        issue_date: issueDate,
        due_date: dueDate,
        case_summary: caseSummary,
        platforms: g.platforms,
        destination,
        contact_name: contactName,
        contact_position: contactPosition,
        contact_phone: contactPhone,
        contact_email: contactEmail,
        events: g.events,
      });

      if (mode === "commit" && zipOut) {
        const docxBuf = await generateSubpoenaDocx({
          letter_no: letterNo,
          issue_date: issueDate,
          recipient: g.recipient,
          address: g.address,
          case_summary: caseSummary,
          destination,
          contact_name: contactName,
          contact_position: contactPosition,
          contact_phone: contactPhone,
          contact_email: contactEmail,
          include_traffic_log_90d: includeTrafficLog90d,
          events: g.events,
        });
        zipOut.file(docxFilename, docxBuf);

        // Automatically tick "ขอข้อมูลแล้ว" (requested = 1) + assign auto letter_number in TiDB
        if (shouldUpdateStatus && g.event_ids.length > 0) {
          const values = g.event_ids.map((id) => [id, 1, letterNo, user.username]);
          for (let c = 0; c < values.length; c += 500) {
            const chunk = values.slice(c, c + 500);
            await pool.query(
              `INSERT INTO ip_request_tracking (ip_event_id, requested, letter_number, updated_by)
               VALUES ?
               ON DUPLICATE KEY UPDATE
                 requested = 1,
                 letter_number = VALUES(letter_number),
                 updated_by = VALUES(updated_by)`,
              [chunk]
            );
          }
          await pool.query(
            `INSERT INTO subpoena_letters (letter_number, issue_date, due_date, updated_by)
             VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               issue_date = COALESCE(VALUES(issue_date), issue_date),
               due_date = COALESCE(VALUES(due_date), due_date),
               updated_by = VALUES(updated_by)`,
            [letterNo, issueDate, dueDate, user.username]
          );
          totalDbUpdated += g.event_ids.length;
        }
      }

      results.push({
        group_key: g.group_key,
        seq_no: seqNo,
        provider_code: g.contact?.provider_code || "UNMATCHED",
        provider_name: g.display_name,
        is_thai_isp: Boolean(g.contact?.is_thai_isp),
        matched_preset: Boolean(g.contact),
        letter_no: letterNo,
        docx_filename: docxFilename,
        recipient: g.recipient,
        address: g.address,
        event_count: g.events.length,
        account_name: g.account_name,
        part_index: g.part_index,
        part_total: g.part_total,
        tpo_codes: g.tpo_codes,
        accounts: g.accounts.slice(0, 10),
        platforms: g.platforms,
        events: g.events,
        email,
      });
    }

    const endNum = results.length > 0 ? startNum + results.length - 1 : startNum;
    let zipBase64: string | null = null;
    let zipFilename: string | null = null;
    let registerExcelBase64: string | null = null;
    let registerExcelFilename: string | null = null;
    let updatedWindowEvents = 0;

    if (mode === "commit" && zipOut) {
      if (results.length > 0) {
        // Generate the copy-paste ready Excel register matching [ปอท.]สมุดคุมออกหมาย_.xlsx
        const excelBuf = await generateSubpoenaRegisterWorkbook(registerRows, issueDate);
        registerExcelFilename = `สมุดคุมออกหมาย_ปอท_${issueDate}_${startNum}-${endNum}.xlsx`;
        registerExcelBase64 = excelBuf.toString("base64");
        zipOut.file(registerExcelFilename, excelBuf);

        // Include Email_Drafts_All_ISPs.txt inside the ZIP
        const emailTxt = results
          .map(
            (r, idx) =>
              `==================== [${idx + 1}] ${r.provider_name} (${r.letter_no}) ====================\n` +
              `บัญชีโซเชียล: ${r.account_name || r.accounts.join(" / ")}\n` +
              `ไฟล์แนบ: ${r.docx_filename}\n` +
              `To: ${r.email.to || "(โปรดระบุอีเมลปลายทาง)"}\n` +
              `CC: ${r.email.cc || "-"}\n` +
              `Subject: ${r.email.subject}\n\n` +
              `${r.email.body}\n`
          )
          .join("\n\n");
        zipOut.file("Email_Drafts_All_ISPs.txt", emailTxt);

        const zipBuf = await zipOut.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
        zipBase64 = zipBuf.toString("base64");
        zipFilename = `Subpoena_Batch_${issueDate}_${startNum}-${endNum}_${results.length}Letters.zip`;
      }

      if (shouldUpdateStatus && windowCoveredEventIds.length > 0) {
        const CHUNK = 300;
        for (let i = 0; i < windowCoveredEventIds.length; i += CHUNK) {
          const batchIds = windowCoveredEventIds.slice(i, i + CHUNK);
          const placeholders = batchIds.map(() => "(?, 1, ?)").join(", ");
          const params: Array<number | string> = [];
          for (const eid of batchIds) {
            params.push(eid, WINDOW_COVERED_NOTE);
          }
          await pool.query(
            `INSERT INTO ip_request_tracking (ip_event_id, no_ip_request_needed, result)
             VALUES ${placeholders}
             ON DUPLICATE KEY UPDATE
               no_ip_request_needed = 1,
               result = IF(
                 result IS NULL OR result = '',
                 VALUES(result),
                 IF(LOCATE(?, result) > 0, result, CONCAT(result, ' | ', VALUES(result)))
               )`,
            [...params, WINDOW_COVERED_NOTE]
          );
          updatedWindowEvents += batchIds.length;
        }
      }

      if (totalDbUpdated > 0 || updatedWindowEvents > 0) {
        invalidateEventsStatsCache();
      }
    }

    return NextResponse.json({
      ok: true,
      mode,
      suggested_start_number: suggestedStart,
      start_number: startNum,
      end_number: endNum,
      letter_prefix: letterPrefix,
      issue_date: issueDate,
      due_date: dueDate,
      split_by_account: splitByAccount,
      max_ips_per_letter: maxIpsPerLetter,
      total_input: eventRows.length,
      total_selected: activePendingRows.length,
      skipped_no_ip_count: skippedNoIpCount,
      skipped_already_requested_count: skippedAlreadyRequested.length,
      skipped_already_requested: skippedAlreadyRequested.slice(0, 200),
      skipped_window_count: windowCoveredEventIds.length,
      skipped_window_items: skippedWindowItems.slice(0, 300),
      updated_window_events: updatedWindowEvents,
      truncated_by_limit: truncatedByLimit,
      total_letters: results.length,
      updated_events: totalDbUpdated,
      zip_filename: zipFilename,
      zip_base64: zipBase64,
      register_excel_filename: registerExcelFilename,
      register_excel_base64: registerExcelBase64,
      register_rows: registerRows.map((rr) => ({
        seq_no: rr.seq_no,
        provider_name: rr.provider_name,
        request_type: rr.request_type,
        request_unit: rr.request_unit,
        case_name: rr.case_name,
        request_data: formatRegisterRequestData(rr.events),
        issue_date: rr.issue_date,
        responsible_person: rr.responsible_person,
        remark: rr.account,
        received: false,
      })),
      letters: results,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
