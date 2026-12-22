import { NextRequest, NextResponse } from "next/server";
import type mysql from "mysql2/promise";
import { getPool } from "@/db";
import { getSessionUser } from "@/lib/auth";
import { ipToBuffer } from "@/lib/ip-utils";
import { getCachedEventStats, invalidateEventsStatsCache, setCachedEventStats } from "@/lib/events-cache";
import { buildIpCategorySqlCondition } from "@/lib/events-query";

const globalAisMobileFix = globalThis as unknown as { __aisMobileCatFixed?: boolean };

const SORT_COLUMNS: Record<string, string> = {
  id: "e.id",
  local_time: "e.event_local",
  platform: "e.platform",
  it_no: "e.it_no",
  target_id: "sa.target_id",
  inst_id: "e.inst_id",
  tpo_code: "e.tpo_code",
  scammer_case: "e.scammer_case",
  reported_date: "e.reported_date",
  team: "e.team",
  account: "sa.account_name",
  ip: "e.ip_bin",
  network: "r.network_name",
  country: "r.country",
  letter_number: "t.letter_number",
};

function parseCsvParam(val: string | null): string[] {
  if (!val) return [];
  return val
    .split("||")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  if (!globalAisMobileFix.__aisMobileCatFixed) {
    globalAisMobileFix.__aisMobileCatFixed = true;
    try {
      const [upd] = await getPool().query<mysql.ResultSetHeader>(
        `UPDATE rdap_networks
         SET network_category = 'MOBILE_TH',
             isp_group = 'AIS Mobile (AWN)'
         WHERE UPPER(network_name) REGEXP 'AIS[[:space:]_-]*MOBILE'
           AND (network_category <> 'MOBILE_TH' OR isp_group <> 'AIS Mobile (AWN)')`
      );
      if (Number(upd.affectedRows || 0) > 0) {
        invalidateEventsStatsCache();
      }
    } catch {
      // ignore if concurrent or read-only
    }
  }

  const sp = req.nextUrl.searchParams;
  const limit = Math.min(200, Math.max(1, Number(sp.get("limit") || 25)));
  const offset = Math.max(0, Number(sp.get("offset") || 0));
  const skipStats = sp.get("skip_stats") === "1";

  const search = (sp.get("search") || "").trim();
  const platform = (sp.get("platform") || "").trim();
  const eventType = (sp.get("event_type") || "").trim();
  const country = (sp.get("country") || "").trim();
  const network = (sp.get("network") || "").trim();
  const ipCategory = (sp.get("ip_category") || "").trim();
  const requestStatus = (sp.get("request_status") || "").trim();
  const dateFrom = (sp.get("date_from") || "").trim();
  const dateTo = (sp.get("date_to") || "").trim();
  const reportedFrom = (sp.get("reported_from") || "").trim();
  const reportedTo = (sp.get("reported_to") || "").trim();
  const scammerOnly = sp.get("scammer_only") === "true";
  const caseWindowOnly = sp.get("case_window_only") === "true";
  const trueDtacWithin20d = sp.get("true_dtac_within_20d") === "true";

  // Excel-style multi-value column filters (delimited by "||") — ALL columns
  const colLocalDate = parseCsvParam(sp.get("col_local_date"));
  const colPlatform = parseCsvParam(sp.get("col_platform"));
  const colItNo = parseCsvParam(sp.get("col_it_no"));
  const colTargetId = parseCsvParam(sp.get("col_target_id"));
  const colInstId = parseCsvParam(sp.get("col_inst_id"));
  const colTpoCode = parseCsvParam(sp.get("col_tpo_code"));
  const colScammerCase = parseCsvParam(sp.get("col_scammer_case"));
  const colReportedDate = parseCsvParam(sp.get("col_reported_date"));
  const colTeam = parseCsvParam(sp.get("col_team"));
  const colAccount = parseCsvParam(sp.get("col_account"));
  const colMetaType = parseCsvParam(sp.get("col_meta_type"));
  const colIp = parseCsvParam(sp.get("col_ip"));
  const colIpCategory = parseCsvParam(sp.get("col_ip_category"));
  const colNetwork = parseCsvParam(sp.get("col_network"));
  const colCountry = parseCsvParam(sp.get("col_country"));
  const colLetter = parseCsvParam(sp.get("col_letter"));

  // Sorting
  const sortByRaw = (sp.get("sort_by") || "id").trim();
  const sortDir = sp.get("sort_dir") === "asc" ? "ASC" : "DESC";
  const sortExpr = SORT_COLUMNS[sortByRaw] || "e.id";

  const where: string[] = [];
  const params: unknown[] = [];

  let needsSaJoin = sortExpr.startsWith("sa.");
  let needsRdapJoin = sortExpr.startsWith("r.");
  let needsTrackingJoin = sortExpr.startsWith("t.");

  if (platform === "META") {
    where.push(`e.platform IN ('Facebook', 'Instagram')`);
  } else if (platform) {
    where.push(`e.platform = ?`);
    params.push(platform);
  }
  if (eventType) {
    where.push(`e.event_type = ?`);
    params.push(eventType);
  }
  if (country) {
    where.push(`r.country = ?`);
    params.push(country);
    needsRdapJoin = true;
  }
  if (network) {
    where.push(`(r.isp_group = ? OR r.network_name = ?)`);
    params.push(network, network);
    needsRdapJoin = true;
  }
  if (ipCategory || colIpCategory.length) {
    const catCond = buildIpCategorySqlCondition(ipCategory, colIpCategory);
    where.push(...catCond.sqls);
    params.push(...catCond.params);
    if (catCond.needsRdap) needsRdapJoin = true;
  }
  if (dateFrom) {
    where.push(`e.event_local >= ?`);
    params.push(`${dateFrom} 00:00:00`);
  }
  if (dateTo) {
    where.push(`e.event_local <= ?`);
    params.push(`${dateTo} 23:59:59`);
  }
  if (reportedFrom) {
    where.push(`e.reported_date <> '' AND LEFT(e.reported_date, 10) >= ?`);
    params.push(reportedFrom);
  }
  if (reportedTo) {
    where.push(`e.reported_date <> '' AND LEFT(e.reported_date, 10) <= ?`);
    params.push(reportedTo);
  }
  if (scammerOnly) {
    where.push(`e.scammer_case = 'Scammer'`);
  }
  if (caseWindowOnly) {
    where.push(`e.case_window_match = 1`);
  }
  if (trueDtacWithin20d) {
    where.push(
      `(e.no_ip_data = 0 AND e.event_local IS NOT NULL AND DATEDIFF(DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+07:00')), DATE(e.event_local)) <= 20 AND UPPER(CONCAT_WS(' ', COALESCE(r.network_name, ''), COALESCE(r.owner_name, ''))) REGEXP 'TRUEMOVE|TRUE MOVE|REALMOVE|DTAC|TRINET')`
    );
    needsRdapJoin = true;
  }
  if (requestStatus === "no_ip_data") {
    where.push(`e.no_ip_data = 1`);
  } else if (requestStatus === "unavailable") {
    where.push(`t.unavailable = 1`);
    needsTrackingJoin = true;
  } else if (requestStatus === "requested") {
    where.push(`t.requested = 1`);
    needsTrackingJoin = true;
  } else if (requestStatus === "replied") {
    where.push(`t.replied = 1`);
    needsTrackingJoin = true;
  } else if (requestStatus === "received") {
    where.push(`t.received = 1`);
    needsTrackingJoin = true;
  } else if (requestStatus === "complete") {
    where.push(`t.no_ip_request_needed = 1`);
    needsTrackingJoin = true;
  } else if (requestStatus === "pending") {
    where.push(
      `e.no_ip_data = 0 AND COALESCE(t.unavailable,0)=0 AND COALESCE(t.requested,0)=0 AND COALESCE(t.no_ip_request_needed,0)=0`
    );
    needsTrackingJoin = true;
  }

  // Helper for Excel multi-select column filter
  const addColIn = (expr: string, values: string[]) => {
    if (!values.length) return;
    const normalized = values.map((v) => (v === "(ว่าง)" ? "" : v));
    where.push(`COALESCE(${expr}, '') IN (${normalized.map(() => "?").join(",")})`);
    params.push(...normalized);
  };

  if (colLocalDate.length) {
    const normalized = colLocalDate.map((v) => (v === "(ว่าง)" ? "" : v));
    where.push(`COALESCE(DATE_FORMAT(e.event_local, '%Y-%m-%d'), '') IN (${normalized.map(() => "?").join(",")})`);
    params.push(...normalized);
  }
  if (colPlatform.length) {
    where.push(`e.platform IN (${colPlatform.map(() => "?").join(",")})`);
    params.push(...colPlatform);
  }
  addColIn("e.it_no", colItNo);
  if (colTargetId.length) {
    addColIn("sa.target_id", colTargetId);
    needsSaJoin = true;
  }
  addColIn("e.inst_id", colInstId);
  addColIn("e.tpo_code", colTpoCode);
  addColIn("e.scammer_case", colScammerCase);
  addColIn("e.reported_date", colReportedDate);
  addColIn("e.team", colTeam);
  if (colAccount.length) {
    addColIn("sa.account_name", colAccount);
    needsSaJoin = true;
  }
  if (colMetaType.length) {
    addColIn("sa.meta_account_type", colMetaType);
    needsSaJoin = true;
  }
  if (colIp.length) {
    const ipBufs = colIp.map((ip) => ipToBuffer(ip)?.buf).filter((b): b is Buffer => Boolean(b));
    if (ipBufs.length) {
      where.push(`e.ip_bin IN (${ipBufs.map(() => "?").join(",")})`);
      params.push(...ipBufs);
    }
  }
  if (colNetwork.length) {
    addColIn("r.network_name", colNetwork);
    needsRdapJoin = true;
  }
  if (colCountry.length) {
    addColIn("r.country", colCountry);
    needsRdapJoin = true;
  }
  if (colLetter.length) {
    addColIn("t.letter_number", colLetter);
    needsTrackingJoin = true;
  }

  if (search) {
    const ipParsed = ipToBuffer(search);
    if (ipParsed) {
      where.push(`e.ip_bin = ?`);
      params.push(ipParsed.buf);
    } else {
      const like = `%${search}%`;
      where.push(
        `(sa.account_name LIKE ? OR sa.account_identifier LIKE ? OR e.inst_id LIKE ? OR e.tpo_code LIKE ? OR r.network_name LIKE ? OR t.letter_number LIKE ?)`
      );
      params.push(like, like, like, like, like, like);
      needsSaJoin = true;
      needsRdapJoin = true;
      needsTrackingJoin = true;
    }
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const isEventOnlyFilter = !needsSaJoin && !needsRdapJoin && !needsTrackingJoin;
  const isUnfiltered = where.length === 0;

  const fullFrom = `
    FROM ip_events e
    JOIN social_accounts sa ON sa.id = e.account_id
    LEFT JOIN rdap_networks r ON r.id = e.rdap_network_id
    LEFT JOIN ip_request_tracking t ON t.ip_event_id = e.id
  `;

  const minimalFilterFrom = `
    FROM ip_events e
    ${needsSaJoin ? "JOIN social_accounts sa ON sa.id = e.account_id" : ""}
    ${needsRdapJoin ? "LEFT JOIN rdap_networks r ON r.id = e.rdap_network_id" : ""}
    ${needsTrackingJoin ? "LEFT JOIN ip_request_tracking t ON t.ip_event_id = e.id" : ""}
  `;

  const pool = getPool();

  const recordsSelect = `
    SELECT
      LOWER(HEX(e.record_key)) AS record_key,
      e.platform,
      e.event_type,
      DATE_FORMAT(e.event_local, '%Y-%m-%d %H:%i:%s') AS local_time,
      DATE_FORMAT(e.event_utc, '%Y-%m-%d %H:%i:%s') AS utc_at,
      INET6_NTOA(e.ip_bin) AS ip,
      e.ip_version,
      e.port,
      e.ip_type,
      e.it_no,
      e.inst_id,
      e.tpo_code,
      e.scammer_case,
      e.reported_date,
      e.team,
      e.case_window_match,
      e.source_zip,
      e.source_pdf,
      e.source_no,
      e.tiktok_country,
      e.no_ip_data,
      sa.account_name AS account,
      sa.account_identifier,
      sa.target_id,
      sa.meta_account_type,
      e.page_admin,
      e.meta_actor_display,
      COALESCE(r.country, '') AS country,
      COALESCE(r.network_name, '') AS network,
      COALESCE(r.owner_name, '') AS owner,
      COALESCE(r.network_category, '') AS network_category,
      COALESCE(r.from_ip, '') AS from_ip,
      COALESCE(r.to_ip, '') AS to_ip,
      COALESCE(t.unavailable, 0) AS unavailable,
      COALESCE(t.requested, 0) AS requested,
      COALESCE(t.replied, 0) AS replied,
      COALESCE(t.received, 0) AS received,
      COALESCE(t.no_ip_request_needed, 0) AS no_ip_request_needed,
      COALESCE(t.letter_number, '') AS letter_number,
      COALESCE(t.result, '') AS result,
      COALESCE(t.entity_user_id, '') AS entity_user_id,
      COALESCE(t.entity_name, '') AS entity_name,
      COALESCE(t.entity_country, '') AS entity_country,
      COALESCE(t.entity_address, '') AS entity_address,
      COALESCE(t.entity_email, '') AS entity_email,
      COALESCE(t.entity_phone, '') AS entity_phone,
      COALESCE(t.entity_payment, '') AS entity_payment,
      COALESCE(t.entity_account_no, '') AS entity_account_no,
      COALESCE(t.access_service, '') AS access_service,
      COALESCE(t.access_datetime_local, '') AS access_datetime_local,
      COALESCE(t.access_ip, '') AS access_ip,
      COALESCE(t.access_remote_port, '') AS access_remote_port,
      COALESCE(t.access_ip_country, '') AS access_ip_country,
      COALESCE(t.access_network, '') AS access_network,
      COALESCE(t.access_isp, '') AS access_isp,
      COALESCE(t.updated_by, '') AS updated_by,
      DATE_FORMAT(t.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
  `;

  const recordsPromise =
    isEventOnlyFilter && sortExpr.startsWith("e.")
      ? pool.query<mysql.RowDataPacket[]>(
          `${recordsSelect}
           FROM (
             SELECT e.* FROM ip_events e ${whereSql} ORDER BY ${sortExpr} ${sortDir} LIMIT ? OFFSET ?
           ) e
           JOIN social_accounts sa ON sa.id = e.account_id
           LEFT JOIN rdap_networks r ON r.id = e.rdap_network_id
           LEFT JOIN ip_request_tracking t ON t.ip_event_id = e.id
           ORDER BY ${sortExpr} ${sortDir}`,
          [...params, limit, offset]
        )
      : pool.query<mysql.RowDataPacket[]>(
          `${recordsSelect}
           ${fullFrom} ${whereSql}
           ORDER BY ${sortExpr} ${sortDir}
           LIMIT ? OFFSET ?`,
          [...params, limit, offset]
        );

  if (skipStats) {
    const [records] = await recordsPromise;
    return NextResponse.json({
      records,
      pagination: { limit, offset },
      stats_skipped: true,
    });
  }

  const cacheKey = JSON.stringify({
    search,
    platform,
    eventType,
    country,
    network,
    ipCategory,
    requestStatus,
    dateFrom,
    dateTo,
    reportedFrom,
    reportedTo,
    scammerOnly,
    caseWindowOnly,
    trueDtacWithin20d,
    colLocalDate,
    colPlatform,
    colItNo,
    colTargetId,
    colInstId,
    colTpoCode,
    colScammerCase,
    colReportedDate,
    colTeam,
    colAccount,
    colMetaType,
    colIp,
    colIpCategory,
    colNetwork,
    colCountry,
    colLetter,
  });

  const cached = getCachedEventStats(cacheKey);
  if (cached) {
    const [records] = await recordsPromise;
    return NextResponse.json({
      kpi: cached.kpi,
      account_coverage: cached.account_coverage,
      tpo_coverage: cached.tpo_coverage,
      tracking_summary: cached.tracking_summary,
      top_networks: cached.top_networks,
      top_countries: cached.top_countries,
      category_breakdown: cached.category_breakdown,
      filter_options: cached.filter_options,
      records,
      pagination: {
        limit,
        offset,
        total: Number(cached.kpi?.total_events || 0),
      },
      cached_stats: true,
    });
  }

  // Parallel KPI + Request Coverage + RDAP pre-aggregation
  const kpiPromise: Promise<Record<string, unknown>> = isUnfiltered
    ? Promise.all([
        pool.query<mysql.RowDataPacket[]>(
          `SELECT
             COUNT(*) AS total_events,
             COUNT(DISTINCT account_id) AS unique_accounts,
             COUNT(DISTINCT ip_bin) AS unique_ips,
             SUM(CASE WHEN scammer_case = 'Scammer' THEN 1 ELSE 0 END) AS scammer_events,
             SUM(CASE WHEN no_ip_data = 1 THEN 1 ELSE 0 END) AS no_ip_data_count,
             COUNT(DISTINCT CONCAT(account_id, '|', COALESCE(reported_date, ''))) AS acc_date_total,
             COUNT(DISTINCT NULLIF(tpo_code, '')) AS tpo_total
           FROM ip_events`
        ),
        pool.query<mysql.RowDataPacket[]>(
          `SELECT
             SUM(CASE WHEN t.requested = 1 THEN 1 ELSE 0 END) AS requested_count,
             SUM(CASE WHEN t.unavailable = 1 THEN 1 ELSE 0 END) AS unavailable_count,
             SUM(CASE WHEN t.replied = 1 THEN 1 ELSE 0 END) AS replied_count,
             SUM(CASE WHEN t.received = 1 THEN 1 ELSE 0 END) AS received_count,
             COUNT(DISTINCT NULLIF(t.letter_number, '')) AS distinct_letters,
             COUNT(DISTINCT CASE WHEN t.requested = 1 THEN CONCAT(e.account_id, '|', COALESCE(e.reported_date, '')) END) AS acc_date_requested,
             COUNT(DISTINCT CASE WHEN t.requested = 1 AND e.tpo_code <> '' THEN e.tpo_code END) AS tpo_requested
           FROM ip_request_tracking t
           JOIN ip_events e ON e.id = t.ip_event_id`
        ),
      ]).then(([[evRows], [trRows]]) => ({
        ...(evRows[0] as Record<string, unknown>),
        requested_count: trRows[0]?.requested_count ?? 0,
        unavailable_count: trRows[0]?.unavailable_count ?? 0,
        replied_count: trRows[0]?.replied_count ?? 0,
        received_count: trRows[0]?.received_count ?? 0,
        distinct_letters: trRows[0]?.distinct_letters ?? 0,
        acc_date_requested: trRows[0]?.acc_date_requested ?? 0,
        tpo_requested: trRows[0]?.tpo_requested ?? 0,
      }))
    : pool
        .query<mysql.RowDataPacket[]>(
          `SELECT
             COUNT(*) AS total_events,
             COUNT(DISTINCT e.account_id) AS unique_accounts,
             COUNT(DISTINCT e.ip_bin) AS unique_ips,
             SUM(CASE WHEN t.requested = 1 THEN 1 ELSE 0 END) AS requested_count,
             SUM(CASE WHEN t.unavailable = 1 THEN 1 ELSE 0 END) AS unavailable_count,
             SUM(CASE WHEN t.replied = 1 THEN 1 ELSE 0 END) AS replied_count,
             SUM(CASE WHEN t.received = 1 THEN 1 ELSE 0 END) AS received_count,
             SUM(CASE WHEN e.scammer_case = 'Scammer' THEN 1 ELSE 0 END) AS scammer_events,
             SUM(CASE WHEN e.no_ip_data = 1 THEN 1 ELSE 0 END) AS no_ip_data_count,
             COUNT(DISTINCT NULLIF(t.letter_number, '')) AS distinct_letters,
             COUNT(DISTINCT CONCAT(e.account_id, '|', COALESCE(e.reported_date, ''))) AS acc_date_total,
             COUNT(DISTINCT CASE WHEN t.requested = 1 THEN CONCAT(e.account_id, '|', COALESCE(e.reported_date, '')) END) AS acc_date_requested,
             COUNT(DISTINCT NULLIF(e.tpo_code, '')) AS tpo_total,
             COUNT(DISTINCT CASE WHEN t.requested = 1 AND e.tpo_code <> '' THEN e.tpo_code END) AS tpo_requested
           FROM ip_events e
           ${needsSaJoin ? "JOIN social_accounts sa ON sa.id = e.account_id" : ""}
           ${needsRdapJoin ? "LEFT JOIN rdap_networks r ON r.id = e.rdap_network_id" : ""}
           LEFT JOIN ip_request_tracking t ON t.ip_event_id = e.id
           ${whereSql}`,
          params
        )
        .then(([rows]) => (rows[0] as Record<string, unknown>) || {});

  const rdapAggPromise = pool.query<mysql.RowDataPacket[]>(
    `SELECT
       COALESCE(NULLIF(r.isp_group, ''), NULLIF(r.network_name, ''), 'ไม่ระบุ') AS isp_group,
       COALESCE(NULLIF(r.country, ''), 'ไม่ระบุ') AS country,
       COALESCE(r.network_category, '') AS network_category,
       agg.cnt
     FROM (
       SELECT e.rdap_network_id, COUNT(*) AS cnt
       ${minimalFilterFrom} ${whereSql}
       GROUP BY e.rdap_network_id
     ) agg
     LEFT JOIN rdap_networks r ON r.id = agg.rdap_network_id`,
    params
  );

  const [[records], kpiRaw, [rdapRows]] = await Promise.all([
    recordsPromise,
    kpiPromise,
    rdapAggPromise,
  ]);

  const netMap = new Map<string, number>();
  const countryMap = new Map<string, number>();
  const categoryBreakdown = {
    MOBILE_TH: 0,
    HOME_TH: 0,
    IDC_CLOUD_VPN: 0,
    FOREIGN_ISP: 0,
    UNKNOWN: 0,
  };
  for (const row of rdapRows) {
    const cnt = Number(row.cnt || 0);
    const netLabel = String(row.isp_group || "ไม่ระบุ");
    const cLabel = String(row.country || "ไม่ระบุ");
    const cat = String(row.network_category || "").toUpperCase();
    netMap.set(netLabel, (netMap.get(netLabel) || 0) + cnt);
    countryMap.set(cLabel, (countryMap.get(cLabel) || 0) + cnt);
    if (cat === "MOBILE_TH") categoryBreakdown.MOBILE_TH += cnt;
    else if (cat === "HOME_TH") categoryBreakdown.HOME_TH += cnt;
    else if (cat === "IDC_CLOUD_VPN") categoryBreakdown.IDC_CLOUD_VPN += cnt;
    else if (cat === "FOREIGN_ISP") categoryBreakdown.FOREIGN_ISP += cnt;
    else categoryBreakdown.UNKNOWN += cnt;
  }

  const sortedNets = Array.from(netMap.entries()).sort((a, b) => b[1] - a[1]);
  const sortedCountries = Array.from(countryMap.entries()).sort((a, b) => b[1] - a[1]);

  const topNetworks = sortedNets.slice(0, 6).map(([label, value]) => ({ label, value }));
  const topCountries = sortedCountries.slice(0, 6).map(([label, value]) => ({ label, value }));

  const filterOptions = {
    countries: sortedCountries.map(([l]) => l).filter((l) => l !== "ไม่ระบุ").slice(0, 40),
    networks: sortedNets.map(([l]) => l).filter((l) => l !== "ไม่ระบุ").slice(0, 50),
  };

  const accTotal = Number(kpiRaw.acc_date_total || 0);
  const accReq = Number(kpiRaw.acc_date_requested || 0);
  const tpoTotal = Number(kpiRaw.tpo_total || 0);
  const tpoReq = Number(kpiRaw.tpo_requested || 0);

  const accountCoverage = {
    total: accTotal,
    requested: accReq,
    pending: Math.max(0, accTotal - accReq),
    pct: accTotal > 0 ? Math.round((accReq / accTotal) * 100) : 0,
  };

  const tpoCoverage = {
    total: tpoTotal,
    requested: tpoReq,
    pending: Math.max(0, tpoTotal - tpoReq),
    pct: tpoTotal > 0 ? Math.round((tpoReq / tpoTotal) * 100) : 0,
  };

  const trackingSummary = {
    no_ip_data_count: Number(kpiRaw.no_ip_data_count || 0),
    unavailable_count: Number(kpiRaw.unavailable_count || 0),
    requested_count: Number(kpiRaw.requested_count || 0),
    replied_count: Number(kpiRaw.replied_count || 0),
    received_count: Number(kpiRaw.received_count || 0),
    distinct_letters: Number(kpiRaw.distinct_letters || 0),
    total_networks: sortedNets.filter(([l]) => l !== "ไม่ระบุ").length,
  };

  setCachedEventStats(cacheKey, {
    kpi: kpiRaw,
    account_coverage: accountCoverage,
    tpo_coverage: tpoCoverage,
    tracking_summary: trackingSummary,
    top_networks: topNetworks,
    top_countries: topCountries,
    category_breakdown: categoryBreakdown,
    filter_options: filterOptions,
  });

  return NextResponse.json({
    kpi: kpiRaw,
    account_coverage: accountCoverage,
    tpo_coverage: tpoCoverage,
    tracking_summary: trackingSummary,
    top_networks: topNetworks,
    top_countries: topCountries,
    category_breakdown: categoryBreakdown,
    filter_options: filterOptions,
    records,
    pagination: {
      limit,
      offset,
      total: Number(kpiRaw?.total_events || 0),
    },
  });
}
