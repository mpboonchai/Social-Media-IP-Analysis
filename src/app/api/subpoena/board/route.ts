import { NextRequest, NextResponse } from "next/server";
import type mysql from "mysql2/promise";
import { getPool } from "@/db";
import { getSessionUser } from "@/lib/auth";
import { invalidateEventsStatsCache } from "@/lib/events-cache";
import { normalizeIspName } from "@/lib/isp-normalize";
import {
  getIspShortCode,
  matchIspContact,
  type IspContactRow,
  type RenderedEmailDraft,
} from "@/lib/subpoena/matcher";
import {
  formatOfficialLetterNo,
  generateFollowupDocx,
  renderFollowupEmailDraft,
} from "@/lib/subpoena/followup-docx";

export const maxDuration = 60;

export type SubpoenaSlaStatus =
  | "overdue_14d"
  | "overdue_7d"
  | "waiting"
  | "partial"
  | "completed"
  | "unavailable";

export interface SubpoenaBoardEventItem {
  ip_event_id: number;
  record_key: string;
  ip: string;
  port: string;
  local_time: string;
  platform: string;
  account: string;
  tpo_code: string;
  inst_id: string;
  network: string;
  requested: number;
  replied: number;
  received: number;
  unavailable: number;
  result: string;
  entity_name: string;
  entity_phone: string;
}

export interface SubpoenaBoardLetterItem {
  letter_number: string;
  official_letter_no: string;
  isp_display: string;
  provider_code: string;
  is_thai_isp: boolean;
  recipient: string;
  address: string;
  email_to: string;
  email_cc: string;
  issue_date: string;
  due_date: string;
  waiting_days: number;
  overdue_days: number;
  sla_status: SubpoenaSlaStatus;
  sla_label: string;
  total_events: number;
  unique_ips: number;
  requested_count: number;
  replied_count: number;
  received_count: number;
  unavailable_count: number;
  identified_entities: number;
  tpo_codes: string[];
  inst_ids: string[];
  accounts: string[];
  platforms: string[];
  followup_count: number;
  last_followup_at: string;
  followup_note: string;
  followup_email: RenderedEmailDraft;
  events: SubpoenaBoardEventItem[];
}

function splitSlashTokens(raw?: string | null): string[] {
  if (!raw) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const p of String(raw).split(/\s*\/\s*/)) {
    const t = p.trim();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

function addDaysIso(isoDate: string, days: number): string {
  const ms = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(ms)) return isoDate;
  return new Date(ms + days * 86_400_000).toISOString().slice(0, 10);
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.floor((b - a) / 86_400_000));
}

function isGenuineSubpoenaLetter(
  letterNo: string,
  reqCnt: number,
  repCnt: number,
  recCnt: number
): boolean {
  if (reqCnt > 0 || repCnt > 0 || recCnt > 0) return true;
  if (/ตช|\d{2,}/.test(letterNo)) return true;
  return false;
}

async function loadBoardLetters(
  pool: mysql.Pool,
  filterLetterNo?: string
): Promise<{
  todayIso: string;
  letters: SubpoenaBoardLetterItem[];
  contactsByCode: Map<string, IspContactRow>;
}> {
  const todayIso = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

  const [[contactRows], [rows]] = await Promise.all([
    pool.query<mysql.RowDataPacket[]>(
      `SELECT id, provider_code, provider_name, category, is_thai_isp, recipient, email_recipient,
              head_office_address, aliases, primary_channel, email_to, email_cc,
              email_subject_template, email_body_template, language, notes
       FROM isp_contacts
       ORDER BY is_thai_isp DESC, id ASC`
    ),
    pool.query<mysql.RowDataPacket[]>(
      `SELECT
         TRIM(t.letter_number) AS letter_number,
         t.ip_event_id,
         COALESCE(t.requested, 0) AS requested,
         COALESCE(t.replied, 0) AS replied,
         COALESCE(t.received, 0) AS received,
         COALESCE(t.unavailable, 0) AS unavailable,
         COALESCE(t.no_ip_request_needed, 0) AS no_ip_request_needed,
         COALESCE(t.result, '') AS result,
         COALESCE(t.entity_name, '') AS entity_name,
         COALESCE(t.entity_phone, '') AS entity_phone,
         DATE_FORMAT(t.updated_at, '%Y-%m-%d') AS row_updated_date,
         LOWER(HEX(e.record_key)) AS record_key,
         INET6_NTOA(e.ip_bin) AS ip,
         e.port,
         DATE_FORMAT(e.event_local, '%Y-%m-%d %H:%i:%s') AS local_time,
         e.platform,
         COALESCE(e.tpo_code, '') AS tpo_code,
         COALESCE(e.inst_id, '') AS inst_id,
         sa.account_name AS account,
         COALESCE(r.network_name, '') AS network,
         COALESCE(r.owner_name, '') AS owner,
         DATE_FORMAT(sl.issue_date, '%Y-%m-%d') AS meta_issue_date,
         DATE_FORMAT(sl.due_date, '%Y-%m-%d') AS meta_due_date,
         COALESCE(sl.followup_count, 0) AS followup_count,
         COALESCE(DATE_FORMAT(sl.last_followup_at, '%Y-%m-%d %H:%i'), '') AS last_followup_at,
         COALESCE(sl.followup_note, '') AS followup_note
       FROM ip_request_tracking t
       JOIN ip_events e ON e.id = t.ip_event_id
       JOIN social_accounts sa ON sa.id = e.account_id
       LEFT JOIN rdap_networks r ON r.id = e.rdap_network_id
       LEFT JOIN subpoena_letters sl ON sl.letter_number = TRIM(t.letter_number)
       WHERE TRIM(COALESCE(t.letter_number, '')) <> ''
       ${filterLetterNo ? `AND TRIM(t.letter_number) = ?` : ""}
       ORDER BY e.event_local ASC, e.id ASC`,
      filterLetterNo ? [filterLetterNo] : []
    ),
  ]);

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
  const contactsByCode = new Map(contacts.map((c) => [c.provider_code, c]));

  const groups = new Map<
    string,
    {
      letter_number: string;
      min_updated_date: string;
      meta_issue_date: string;
      meta_due_date: string;
      followup_count: number;
      last_followup_at: string;
      followup_note: string;
      netCounts: Map<string, { count: number; net: string; own: string }>;
      ips: Set<string>;
      tpos: Set<string>;
      insts: Set<string>;
      accounts: Set<string>;
      platforms: Set<string>;
      requested_count: number;
      replied_count: number;
      received_count: number;
      unavailable_count: number;
      identified_entities: number;
      events: SubpoenaBoardEventItem[];
    }
  >();

  for (const r of rows) {
    const letterNo = String(r.letter_number || "").trim();
    if (!letterNo) continue;

    let g = groups.get(letterNo);
    if (!g) {
      g = {
        letter_number: letterNo,
        min_updated_date: String(r.row_updated_date || todayIso),
        meta_issue_date: String(r.meta_issue_date || ""),
        meta_due_date: String(r.meta_due_date || ""),
        followup_count: Number(r.followup_count || 0),
        last_followup_at: String(r.last_followup_at || ""),
        followup_note: String(r.followup_note || ""),
        netCounts: new Map(),
        ips: new Set(),
        tpos: new Set(),
        insts: new Set(),
        accounts: new Set(),
        platforms: new Set(),
        requested_count: 0,
        replied_count: 0,
        received_count: 0,
        unavailable_count: 0,
        identified_entities: 0,
        events: [],
      };
      groups.set(letterNo, g);
    }

    const rowUpd = String(r.row_updated_date || "");
    if (rowUpd && rowUpd < g.min_updated_date) g.min_updated_date = rowUpd;

    const net = String(r.network || "").trim();
    const own = String(r.owner || "").trim();
    if (net || own) {
      const k = `${net}|${own}`;
      const cur = g.netCounts.get(k);
      if (cur) cur.count += 1;
      else g.netCounts.set(k, { count: 1, net, own });
    }

    const ipStr = String(r.ip || "");
    if (ipStr) g.ips.add(ipStr);
    splitSlashTokens(r.tpo_code).forEach((x) => g!.tpos.add(x));
    splitSlashTokens(r.inst_id).forEach((x) => g!.insts.add(x));
    if (r.account) g.accounts.add(String(r.account));
    if (r.platform) g.platforms.add(String(r.platform));

    const req = Number(r.requested || 0);
    const rep = Number(r.replied || 0);
    const rec = Number(r.received || 0);
    const unav = Number(r.unavailable || 0);
    if (req) g.requested_count += 1;
    if (rep) g.replied_count += 1;
    if (rec) g.received_count += 1;
    if (unav) g.unavailable_count += 1;
    if (String(r.entity_name || "").trim() || String(r.entity_phone || "").trim()) {
      g.identified_entities += 1;
    }

    g.events.push({
      ip_event_id: Number(r.ip_event_id),
      record_key: String(r.record_key),
      ip: ipStr,
      port: r.port !== null && r.port !== undefined && Number(r.port) > 0 ? String(r.port) : "",
      local_time: String(r.local_time || ""),
      platform: String(r.platform || ""),
      account: String(r.account || ""),
      tpo_code: splitSlashTokens(r.tpo_code).join(" / "),
      inst_id: splitSlashTokens(r.inst_id).join(" / "),
      network: net,
      requested: req,
      replied: rep,
      received: rec,
      unavailable: unav,
      result: String(r.result || ""),
      entity_name: String(r.entity_name || ""),
      entity_phone: String(r.entity_phone || ""),
    });
  }

  const letters: SubpoenaBoardLetterItem[] = [];

  for (const g of groups.values()) {
    if (
      !filterLetterNo &&
      !isGenuineSubpoenaLetter(
        g.letter_number,
        g.requested_count,
        g.replied_count,
        g.received_count
      )
    ) {
      continue;
    }

    // Pick dominant network/owner in this letter to match isp_contacts
    const sortedNetEntries = Array.from(g.netCounts.values()).sort((a, b) => b.count - a.count);
    const primaryNet = sortedNetEntries[0]?.net || "";
    const primaryOwn = sortedNetEntries[0]?.own || "";
    const matchedContact = matchIspContact(contacts, primaryNet, primaryOwn);

    const normalizedIsps = Array.from(
      new Set(sortedNetEntries.map((e) => normalizeIspName(e.net, e.own)).filter((x) => x !== "ไม่ระบุ"))
    );
    const ispDisplay =
      matchedContact?.provider_name || normalizedIsps.join(", ") || primaryNet || "ไม่ระบุ ISP";

    const issueDate = g.meta_issue_date || g.min_updated_date || todayIso;
    const dueDate = g.meta_due_date || addDaysIso(issueDate, 7);
    const waitingDays = diffDaysIso(issueDate, todayIso);
    const dueDiff = Date.parse(`${todayIso}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`);
    const overdueDays = Number.isFinite(dueDiff) && dueDiff > 0 ? Math.floor(dueDiff / 86_400_000) : 0;

    const totalEv = g.events.length;
    const actionableEv = Math.max(0, totalEv - g.unavailable_count);

    let slaStatus: SubpoenaSlaStatus = "waiting";
    let slaLabel = "อยู่ระหว่างรอผล (≤ 7 วัน)";

    if (g.unavailable_count >= totalEv && g.received_count === 0 && g.replied_count === 0) {
      slaStatus = "unavailable";
      slaLabel = "ขอข้อมูลไม่ได้ / ยกเลิก";
    } else if (
      (actionableEv > 0 && g.received_count >= actionableEv) ||
      (g.received_count > 0 && g.received_count === totalEv)
    ) {
      slaStatus = "completed";
      slaLabel = "ได้รับข้อมูลครบแล้ว";
    } else if (g.received_count > 0 || g.replied_count > 0) {
      slaStatus = "partial";
      slaLabel = "ตอบกลับ / ได้รับบางส่วน";
    } else if (waitingDays > 14 || overdueDays > 7) {
      slaStatus = "overdue_14d";
      slaLabel = `ค้างตอบ ${waitingDays} วัน (เกินกำหนด > 14 วัน)`;
    } else if (waitingDays > 7 || overdueDays > 0) {
      slaStatus = "overdue_7d";
      slaLabel = `รอผล ${waitingDays} วัน (เกินกำหนด 7 วัน)`;
    } else {
      slaStatus = "waiting";
      slaLabel = `อยู่ระหว่างรอผล (${waitingDays} วัน)`;
    }

    const pendingEventsForFollowup = g.events.filter((ev) => !ev.received && !ev.unavailable);
    const followupEventsSource =
      pendingEventsForFollowup.length > 0 ? pendingEventsForFollowup : g.events;

    const followupEmail = renderFollowupEmailDraft({
      contact: matchedContact,
      fallbackIspName: ispDisplay,
      raw_letter_no: g.letter_number,
      issue_date: issueDate,
      waiting_days: waitingDays,
      followup_seq: g.followup_count + 1,
      events: followupEventsSource.map((e) => ({
        ip: e.ip,
        port: e.port,
        local_time: e.local_time,
      })),
    });

    letters.push({
      letter_number: g.letter_number,
      official_letter_no: formatOfficialLetterNo(g.letter_number),
      isp_display: ispDisplay,
      provider_code: matchedContact?.provider_code || "",
      is_thai_isp: Boolean(matchedContact?.is_thai_isp ?? true),
      recipient: matchedContact?.recipient || `กรรมการผู้จัดการ ${ispDisplay}`,
      address: matchedContact?.head_office_address || "-",
      email_to: matchedContact?.email_to || "",
      email_cc: matchedContact?.email_cc || "",
      issue_date: issueDate,
      due_date: dueDate,
      waiting_days: waitingDays,
      overdue_days: overdueDays,
      sla_status: slaStatus,
      sla_label: slaLabel,
      total_events: totalEv,
      unique_ips: g.ips.size,
      requested_count: g.requested_count,
      replied_count: g.replied_count,
      received_count: g.received_count,
      unavailable_count: g.unavailable_count,
      identified_entities: g.identified_entities,
      tpo_codes: Array.from(g.tpos),
      inst_ids: Array.from(g.insts),
      accounts: Array.from(g.accounts),
      platforms: Array.from(g.platforms),
      followup_count: g.followup_count,
      last_followup_at: g.last_followup_at,
      followup_note: g.followup_note,
      followup_email: followupEmail,
      events: g.events,
    });
  }

  // Sort urgency first: overdue_14d -> overdue_7d -> waiting -> partial -> completed -> unavailable
  const slaRank: Record<SubpoenaSlaStatus, number> = {
    overdue_14d: 1,
    overdue_7d: 2,
    waiting: 3,
    partial: 4,
    completed: 5,
    unavailable: 6,
  };
  letters.sort(
    (a, b) =>
      slaRank[a.sla_status] - slaRank[b.sla_status] ||
      b.waiting_days - a.waiting_days ||
      b.letter_number.localeCompare(a.letter_number, undefined, { numeric: true })
  );

  return { todayIso, letters, contactsByCode };
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

    const sp = req.nextUrl.searchParams;
    const format = (sp.get("format") || "json").trim().toLowerCase();
    const targetLetter = (sp.get("letter_number") || "").trim();
    const pool = getPool();

    if (format === "followup_docx" && targetLetter) {
      const { todayIso, letters, contactsByCode } = await loadBoardLetters(pool, targetLetter);
      const item = letters[0];
      if (!item) {
        return NextResponse.json({ error: "ไม่พบเลขหนังสือหมายเรียกที่ระบุ" }, { status: 404 });
      }
      const contact = item.provider_code ? contactsByCode.get(item.provider_code) || null : null;
      const ispShort = getIspShortCode(contact, item.isp_display);
      const pendingEvents = item.events.filter((ev) => !ev.received && !ev.unavailable);
      const sourceEvents = pendingEvents.length > 0 ? pendingEvents : item.events;

      const docxBuf = await generateFollowupDocx({
        raw_letter_no: item.letter_number,
        issue_date: item.issue_date,
        followup_date: todayIso,
        followup_seq: item.followup_count + 1,
        waiting_days: item.waiting_days,
        recipient: item.recipient,
        address: item.address,
        isp_name: item.isp_display,
        events: sourceEvents.map((e) => ({
          ip: e.ip,
          port: e.port,
          local_time: e.local_time,
        })),
      });

      const safeNo = item.letter_number.replace(/[^0-9A-Za-z._-]+/g, "_").slice(0, 32) || "LETTER";
      const filename = `TCSD2_FollowUp_${safeNo}_${ispShort}.docx`;

      return new NextResponse(new Uint8Array(docxBuf), {
        status: 200,
        headers: {
          "content-type":
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "content-disposition": `attachment; filename="${filename}"`,
          "cache-control": "no-store",
        },
      });
    }

    const { todayIso, letters } = await loadBoardLetters(pool);

    const kpis = {
      total_letters: letters.length,
      total_ips: letters.reduce((s, l) => s + l.unique_ips, 0),
      total_events: letters.reduce((s, l) => s + l.total_events, 0),
      waiting_normal: letters.filter((l) => l.sla_status === "waiting").length,
      overdue_7d: letters.filter((l) => l.sla_status === "overdue_7d").length,
      overdue_14d: letters.filter((l) => l.sla_status === "overdue_14d").length,
      overdue_total: letters.filter(
        (l) => l.sla_status === "overdue_7d" || l.sla_status === "overdue_14d"
      ).length,
      partial_letters: letters.filter((l) => l.sla_status === "partial").length,
      completed_letters: letters.filter((l) => l.sla_status === "completed").length,
      unavailable_letters: letters.filter((l) => l.sla_status === "unavailable").length,
      total_followups_logged: letters.reduce((s, l) => s + l.followup_count, 0),
      completion_rate_pct:
        letters.length > 0
          ? Math.round(
              (letters.filter((l) => l.sla_status === "completed").length / letters.length) * 100
            )
          : 0,
    };

    const ispOptions = Array.from(new Set(letters.map((l) => l.isp_display).filter(Boolean))).sort();

    return NextResponse.json({
      today: todayIso,
      kpis,
      isp_options: ispOptions,
      letters,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "โหลดข้อมูลกระดานติดตามหมายเรียกไม่สำเร็จ" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    if (user.role !== "master_admin") return NextResponse.json({ error: "forbidden" }, { status: 403 });

    const body = (await req.json().catch(() => null)) as {
      letter_number?: string;
      action?: "mark_status" | "log_followup" | "update_meta";
      status?: "replied" | "received" | "requested" | "unavailable";
      result_note?: string;
      issue_date?: string;
      due_date?: string;
      followup_note?: string;
    } | null;

    const letterNo = String(body?.letter_number || "").trim();
    if (!letterNo || !body?.action) {
      return NextResponse.json({ error: "ข้อมูลไม่ครบถ้วน" }, { status: 400 });
    }

    const pool = getPool();

    if (body.action === "mark_status") {
      const st = body.status;
      const resultNote = String(body.result_note || "").trim();
      let setSql = "";
      const params: unknown[] = [];

      if (st === "received") {
        setSql = `requested = 1, replied = 1, received = 1, unavailable = 0`;
      } else if (st === "replied") {
        setSql = `requested = 1, replied = 1, unavailable = 0`;
      } else if (st === "unavailable") {
        setSql = `unavailable = 1`;
      } else {
        setSql = `requested = 1, replied = 0, received = 0, unavailable = 0`;
      }

      if (resultNote) {
        setSql += `, result = ?`;
        params.push(resultNote);
      }
      setSql += `, updated_by = ?`;
      params.push(user.username, letterNo);

      const [res] = await pool.query<mysql.ResultSetHeader>(
        `UPDATE ip_request_tracking
         SET ${setSql}
         WHERE TRIM(letter_number) = ?`,
        params
      );
      invalidateEventsStatsCache();
      return NextResponse.json({ ok: true, updated_rows: res.affectedRows });
    }

    if (body.action === "log_followup") {
      const note = String(body.followup_note || "").trim();
      await pool.query(
        `INSERT INTO subpoena_letters (letter_number, followup_count, last_followup_at, followup_note, updated_by)
         VALUES (?, 1, NOW(), ?, ?)
         ON DUPLICATE KEY UPDATE
           followup_count = followup_count + 1,
           last_followup_at = NOW(),
           followup_note = IF(VALUES(followup_note) <> '', VALUES(followup_note), followup_note),
           updated_by = VALUES(updated_by)`,
        [letterNo, note, user.username]
      );
      return NextResponse.json({ ok: true });
    }

    if (body.action === "update_meta") {
      const issueDate = String(body.issue_date || "").trim() || null;
      const dueDate = String(body.due_date || "").trim() || null;
      const note = String(body.followup_note ?? "").trim();
      await pool.query(
        `INSERT INTO subpoena_letters (letter_number, issue_date, due_date, followup_note, updated_by)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           issue_date = VALUES(issue_date),
           due_date = VALUES(due_date),
           followup_note = VALUES(followup_note),
           updated_by = VALUES(updated_by)`,
        [letterNo, issueDate, dueDate, note, user.username]
      );
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "unknown_action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "อัปเดตข้อมูลไม่สำเร็จ" },
      { status: 500 }
    );
  }
}
