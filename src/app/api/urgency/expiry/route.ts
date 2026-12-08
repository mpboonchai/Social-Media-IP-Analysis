import { NextRequest, NextResponse } from "next/server";
import type mysql from "mysql2/promise";
import { getPool } from "@/db";
import { getSessionUser } from "@/lib/auth";
import { getCaseWindowHighlight } from "@/lib/date-format";
import { resolveIpCategoryMeta, type IpCategoryCode } from "@/lib/ip-category";
import { normalizeIspName } from "@/lib/isp-normalize";

export const maxDuration = 60;

export interface ExpiryUrgencyEventItem {
  record_key: string;
  platform: string;
  account: string;
  target_id: string;
  event_type: string;
  local_time: string;
  reported_date: string;
  tpo_code: string;
  inst_id: string;
  scammer_case: string;
  team: string;
  ip: string;
  port: number | null;
  network: string;
  isp_normalized: string;
  country: string;
  network_category: IpCategoryCode;
  ip_category_short: string;
  retention_policy: "20D_TRUEDTAC" | "90D_STANDARD";
  retention_days: number;
  age_days: number;
  days_left: number;
  expires_on: string;
  highlight: "reported_day" | "window_7d" | null;
}

export interface ExpiryCaseSummaryItem {
  case_key: string;
  tpo_code: string;
  inst_id: string;
  accounts: string[];
  min_days_left: number;
  urgent_events: number;
  unique_ips: number;
  truedtac_20d_count: number;
  standard_90d_count: number;
  record_keys: string[];
}

function addDaysIso(isoDate: string, days: number): string {
  const ms = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(ms)) return isoDate;
  return new Date(ms + days * 86_400_000).toISOString().slice(0, 10);
}

const TRUE_DTAC_MOBILE_RE =
  /truemove|true\s*move|realmove|dtac-mobile|dtac.*mobile|dtac.*trinet|trinet/i;

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

    const sp = req.nextUrl.searchParams;
    const warnDays20 = Math.min(20, Math.max(1, Number(sp.get("warn_days_20") || 10)));
    const warnDays90 = Math.min(45, Math.max(1, Number(sp.get("warn_days_90") || 15)));
    const caseWindowOnly = sp.get("case_window_only") !== "false"; // default true
    const thaiOnly = sp.get("thai_only") !== "false"; // default true
    const scammerOnly = sp.get("scammer_only") === "true";
    const search = (sp.get("search") || "").trim().toLowerCase();

    const todayIso = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    const todayMs = Date.parse(`${todayIso}T00:00:00Z`);

    // Date bounds so TiDB only scans the two narrow retention windows:
    // Window A (TRUE/DTAC 20d): age between (20 - warnDays20) and 20 -> [today - 20d, today - (20 - warnDays20)d]
    // Window B (Other ISPs 90d): age between (90 - warnDays90) and 90 -> [today - 90d, today - (90 - warnDays90)d]
    const w20Start = `${addDaysIso(todayIso, -20)} 00:00:00`;
    const w20End = `${addDaysIso(todayIso, -(20 - warnDays20))} 23:59:59`;
    const w90Start = `${addDaysIso(todayIso, -90)} 00:00:00`;
    const w90End = `${addDaysIso(todayIso, -(90 - warnDays90))} 23:59:59`;

    const extraConds: string[] = [];
    const params: unknown[] = [w20Start, w20End, w90Start, w90End];

    if (caseWindowOnly) {
      extraConds.push(`e.case_window_match = 1`);
    }
    if (scammerOnly) {
      extraConds.push(`e.scammer_case = 'Scammer'`);
    }
    if (thaiOnly) {
      extraConds.push(
        `(r.country = 'Thailand' OR r.network_category IN ('MOBILE_TH', 'HOME_TH'))`
      );
    }

    const pool = getPool();
    const [rows] = await pool.query<mysql.RowDataPacket[]>(
      `SELECT
         e.id,
         LOWER(HEX(e.record_key)) AS record_key,
         e.platform,
         e.event_type,
         DATE_FORMAT(e.event_local, '%Y-%m-%d %H:%i:%s') AS local_time,
         DATE_FORMAT(e.event_local, '%Y-%m-%d') AS local_date,
         e.reported_date,
         e.tpo_code,
         e.inst_id,
         e.scammer_case,
         e.team,
         e.case_window_match,
         INET6_NTOA(e.ip_bin) AS ip,
         e.port,
         e.ip_type,
         sa.account_name AS account,
         COALESCE(sa.target_id, '') AS target_id,
         COALESCE(r.country, '') AS country,
         COALESCE(r.network_name, '') AS network,
         COALESCE(r.owner_name, '') AS owner,
         COALESCE(r.network_category, '') AS network_category
       FROM ip_events e
       JOIN social_accounts sa ON sa.id = e.account_id
       JOIN rdap_networks r ON r.id = e.rdap_network_id
       LEFT JOIN ip_request_tracking t ON t.ip_event_id = e.id
       WHERE e.no_ip_data = 0
         AND (
           (e.event_local >= ? AND e.event_local <= ?)
           OR
           (e.event_local >= ? AND e.event_local <= ?)
         )
         AND (
           t.ip_event_id IS NULL
           OR (
             COALESCE(t.requested, 0) = 0
             AND COALESCE(t.replied, 0) = 0
             AND COALESCE(t.received, 0) = 0
             AND COALESCE(t.unavailable, 0) = 0
             AND COALESCE(t.no_ip_request_needed, 0) = 0
             AND LOCATE('TRUE/DTAC ข้อมูลเกิน 20 วัน', COALESCE(t.result, '')) = 0
           )
         )
         ${extraConds.length ? `AND ${extraConds.join(" AND ")}` : ""}
       ORDER BY e.event_local ASC
       LIMIT 3500`,
      params
    );

    const events: ExpiryUrgencyEventItem[] = [];

    for (const r of rows) {
      const localDate = String(r.local_date || "");
      const evMs = Date.parse(`${localDate}T00:00:00Z`);
      if (!Number.isFinite(evMs)) continue;

      const ageDays = Math.max(0, Math.floor((todayMs - evMs) / 86_400_000));
      const combinedNet = `${r.network || ""} ${r.owner || ""}`;
      const isTrueDtacMobile = TRUE_DTAC_MOBILE_RE.test(combinedNet);

      const retentionDays = isTrueDtacMobile ? 20 : 90;
      const warnThreshold = isTrueDtacMobile ? warnDays20 : warnDays90;
      const daysLeft = retentionDays - ageDays;

      // Filter strictly to items NOT YET expired (daysLeft >= 0) and within warning threshold
      if (daysLeft < 0 || daysLeft > warnThreshold) continue;

      const ispNorm = normalizeIspName(r.network, r.owner);
      if (search) {
        const hay = [
          r.account,
          r.tpo_code,
          r.inst_id,
          r.ip,
          r.network,
          ispNorm,
          r.team,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(search)) continue;
      }

      const catMeta = resolveIpCategoryMeta({
        network_category: r.network_category,
        country: r.country,
        network: r.network,
        owner: r.owner,
        ip_type: r.ip_type,
      });

      const rawHl = getCaseWindowHighlight(r.local_time, r.reported_date, r.case_window_match);
      const hl = rawHl === "none" ? null : rawHl;

      events.push({
        record_key: String(r.record_key),
        platform: String(r.platform || ""),
        account: String(r.account || ""),
        target_id: String(r.target_id || ""),
        event_type: String(r.event_type || ""),
        local_time: String(r.local_time || ""),
        reported_date: String(r.reported_date || ""),
        tpo_code: String(r.tpo_code || ""),
        inst_id: String(r.inst_id || ""),
        scammer_case: String(r.scammer_case || ""),
        team: String(r.team || ""),
        ip: String(r.ip || ""),
        port: r.port !== null && r.port !== undefined ? Number(r.port) : null,
        network: String(r.network || ""),
        isp_normalized: ispNorm,
        country: String(r.country || ""),
        network_category: catMeta.code,
        ip_category_short: catMeta.shortLabel,
        retention_policy: isTrueDtacMobile ? "20D_TRUEDTAC" : "90D_STANDARD",
        retention_days: retentionDays,
        age_days: ageDays,
        days_left: daysLeft,
        expires_on: addDaysIso(localDate, retentionDays),
        highlight: hl,
      });
    }

    // Sort strictly by urgency: days_left ASC -> exact reported_day -> window_7d -> MOBILE_TH/HOME_TH
    events.sort((a, b) => {
      if (a.days_left !== b.days_left) return a.days_left - b.days_left;
      const hlRank = (h: "reported_day" | "window_7d" | null) =>
        h === "reported_day" ? 0 : h === "window_7d" ? 1 : 2;
      const hr = hlRank(a.highlight) - hlRank(b.highlight);
      if (hr !== 0) return hr;
      const catRank = (c: IpCategoryCode) =>
        c === "MOBILE_TH" ? 0 : c === "HOME_TH" ? 1 : c === "IDC_CLOUD_VPN" ? 2 : 3;
      return catRank(a.network_category) - catRank(b.network_category);
    });

    // Build Case-Level Urgency Summary
    const caseMap = new Map<
      string,
      {
        case_key: string;
        tpo_code: string;
        inst_id: string;
        accounts: Set<string>;
        ips: Set<string>;
        min_days_left: number;
        urgent_events: number;
        truedtac_20d_count: number;
        standard_90d_count: number;
        record_keys: string[];
      }
    >();

    for (const ev of events) {
      const cKey = ev.tpo_code || ev.inst_id || `ACC:${ev.account}`;
      let cg = caseMap.get(cKey);
      if (!cg) {
        cg = {
          case_key: cKey,
          tpo_code: ev.tpo_code,
          inst_id: ev.inst_id,
          accounts: new Set(),
          ips: new Set(),
          min_days_left: ev.days_left,
          urgent_events: 0,
          truedtac_20d_count: 0,
          standard_90d_count: 0,
          record_keys: [],
        };
        caseMap.set(cKey, cg);
      }
      cg.accounts.add(ev.account);
      if (ev.ip) cg.ips.add(ev.ip);
      if (ev.days_left < cg.min_days_left) cg.min_days_left = ev.days_left;
      cg.urgent_events += 1;
      if (ev.retention_policy === "20D_TRUEDTAC") cg.truedtac_20d_count += 1;
      else cg.standard_90d_count += 1;
      cg.record_keys.push(ev.record_key);
    }

    const caseSummaries: ExpiryCaseSummaryItem[] = Array.from(caseMap.values())
      .map((c) => ({
        case_key: c.case_key,
        tpo_code: c.tpo_code,
        inst_id: c.inst_id,
        accounts: Array.from(c.accounts),
        min_days_left: c.min_days_left,
        urgent_events: c.urgent_events,
        unique_ips: c.ips.size,
        truedtac_20d_count: c.truedtac_20d_count,
        standard_90d_count: c.standard_90d_count,
        record_keys: c.record_keys,
      }))
      .sort((a, b) => a.min_days_left - b.min_days_left || b.urgent_events - a.urgent_events);

    const kpis = {
      total_urgent_events: events.length,
      critical_3d_events: events.filter((e) => e.days_left <= 3).length,
      truedtac_20d_events: events.filter((e) => e.retention_policy === "20D_TRUEDTAC").length,
      standard_90d_events: events.filter((e) => e.retention_policy === "90D_STANDARD").length,
      at_risk_cases: caseSummaries.length,
      window_7d_events: events.filter((e) => e.highlight !== null).length,
    };

    return NextResponse.json({
      today: todayIso,
      warn_days_20: warnDays20,
      warn_days_90: warnDays90,
      kpis,
      case_summaries: caseSummaries.slice(0, 60),
      events: events.slice(0, 500),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "โหลดคิว IP ใกล้หมดอายุไม่สำเร็จ" },
      { status: 500 }
    );
  }
}
