import type mysql from "mysql2/promise";
import { getCaseWindowHighlight } from "@/lib/date-format";
import { resolveIpCategoryMeta, type IpCategoryCode } from "@/lib/ip-category";
import { normalizeIspName } from "@/lib/isp-normalize";

export interface CaseDirectoryItem {
  case_key: string;
  tpo_code: string;
  inst_id: string;
  reported_date: string;
  team: string;
  scammer_case: string;
  platforms: string;
  accounts_preview: string;
  account_count: number;
  total_events: number;
  unique_ips: number;
  window_7d_events: number;
  requested_events: number;
  received_events: number;
  identified_entities: number;
}

export interface DossierAdminTimelineDay {
  date: string;
  event_count: number;
  unique_ip_count: number;
  highlight: "reported_day" | "window_7d" | null;
}

export interface DossierAdminItem {
  admin_key: string;
  display_name: string;
  uid: string;
  event_count: number;
  exact_day_events: number;
  window_7d_events: number;
  active_days_count: number;
  window_7d_days_count: number;
  accounts_in_case: string[];
  first_seen: string;
  last_seen: string;
  daily_timeline: DossierAdminTimelineDay[];
  other_pages: Array<{
    account_name: string;
    platform: string;
    tpo_code: string;
    inst_id: string;
    scammer_case: string;
    event_count: number;
  }>;
}

export interface DossierAccountItem {
  account_id: number;
  platform: string;
  meta_account_type: string;
  account_name: string;
  account_identifier: string;
  target_id: string;
  source_files: string;
  total_events: number;
  unique_ips: number;
  window_7d_events: number;
  requested_events: number;
  first_seen: string;
  last_seen: string;
  admins: string[];
}

export interface DossierCrossCaseIp {
  ip: string;
  network: string;
  ip_category_label: string;
  in_case_accounts: string[];
  other_account_name: string;
  other_platform: string;
  other_tpo_code: string;
  other_inst_id: string;
  other_scammer_case: string;
  other_event_count: number;
  other_first_seen: string;
  other_last_seen: string;
}

export interface DossierSubpoenaGroup {
  letter_number: string;
  isp_names: string;
  event_count: number;
  unique_ip_count: number;
  requested_count: number;
  replied_count: number;
  received_count: number;
  unavailable_count: number;
  status_summary: string;
  last_updated: string;
}

export interface DossierEntityRecord {
  entity_name: string;
  entity_user_id: string;
  entity_phone: string;
  entity_email: string;
  entity_address: string;
  entity_country: string;
  entity_payment: string;
  entity_account_no: string;
  access_service: string;
  access_datetime_local: string;
  access_ip: string;
  access_remote_port: string;
  access_isp: string;
  letter_number: string;
  result: string;
  ip: string;
  port: number | null;
  local_time: string;
  network: string;
  account: string;
  platform: string;
}

export interface DossierEventRow {
  record_key: string;
  platform: string;
  account: string;
  event_type: string;
  meta_actor_display: string;
  local_time: string;
  utc_at: string;
  reported_date: string;
  ip: string;
  port: number | null;
  ip_type: string;
  network_category: IpCategoryCode;
  ip_category_short: string;
  ip_category_label: string;
  network: string;
  isp_normalized: string;
  owner: string;
  country: string;
  highlight: "reported_day" | "window_7d" | null;
  no_ip_data: number;
  unavailable: number;
  requested: number;
  replied: number;
  received: number;
  no_ip_request_needed: number;
  status_label: string;
  letter_number: string;
  result: string;
  entity_name: string;
  entity_phone: string;
  source_zip: string;
  source_pdf: string;
}

export interface CaseDossierData {
  query_id: string;
  primary_case_id: string;
  tpo_codes: string[];
  inst_ids: string[];
  tracking_codes: string[];
  reported_dates: string[];
  teams: string[];
  scammer_case: string;
  cases_table_rows: Array<{
    inst_id: string;
    tpo_code: string;
    tracking_code: string;
    reported_date: string;
    team: string;
    platform: string;
    platform_url: string;
    account_name: string;
    tracking_status: string;
    replied_at: string;
    note: string;
    response_account: string;
  }>;
  kpis: {
    total_accounts: number;
    total_admins: number;
    cross_case_admins: number;
    total_events: number;
    unique_ips: number;
    exact_day_events: number;
    window_7d_events: number;
    subpoena_letters: number;
    requested_events: number;
    replied_events: number;
    received_events: number;
    identified_entities: number;
    cross_case_ips: number;
  };
  category_breakdown: Record<IpCategoryCode, number>;
  top_isps: Array<{ label: string; count: number; unique_ips: number }>;
  top_countries: Array<{ label: string; count: number }>;
  accounts: DossierAccountItem[];
  admins: DossierAdminItem[];
  cross_case_ips: DossierCrossCaseIp[];
  subpoenas: DossierSubpoenaGroup[];
  entities: DossierEntityRecord[];
  key_events: DossierEventRow[];
  generated_at: string;
}

interface DistinctCaseTokenCache {
  expiresAt: number;
  tpoStrings: string[];
  instStrings: string[];
}

interface CachedDirectory {
  expiresAt: number;
  items: CaseDirectoryItem[];
}

interface CachedAdminPageRef {
  account_id: number;
  account_name: string;
  platform: string;
  tpo_code: string;
  inst_id: string;
  scammer_case: string;
  event_count: number;
}

interface CachedAdminGraph {
  expiresAt: number;
  byAdminKey: Map<string, Map<number, CachedAdminPageRef>>;
}

const gDossierCache = globalThis as unknown as {
  __caseTokenCache?: DistinctCaseTokenCache;
  __caseDirectoryCache?: CachedDirectory;
  __caseAdminGraph?: CachedAdminGraph;
};

function splitTokens(raw?: string | null): string[] {
  if (!raw) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of String(raw).split(/\s*[\/,;]\s*/)) {
    const t = part.trim();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

function parseAdminToken(raw: string): { key: string; display: string; uid: string } | null {
  const cleaned = String(raw || "").replace(/\s+/g, " ").trim();
  if (!cleaned || cleaned === "-" || cleaned === "—") return null;
  const uidMatch = cleaned.match(/\((\d{6,})\)/);
  if (uidMatch) {
    return { key: `uid:${uidMatch[1]}`, display: cleaned, uid: uidMatch[1] };
  }
  if (/^\d{7,}$/.test(cleaned)) {
    return { key: `uid:${cleaned}`, display: cleaned, uid: cleaned };
  }
  return { key: `name:${cleaned.toLowerCase()}`, display: cleaned, uid: "" };
}

function computeStatusLabel(r: Record<string, unknown>): string {
  if (Number(r.no_ip_data)) return "ไม่มีข้อมูล IP";
  if (Number(r.unavailable)) return "ขอข้อมูลไม่ได้";
  if (Number(r.received)) return "ได้รับข้อมูลแล้ว";
  if (Number(r.no_ip_request_needed)) return "ไม่ต้องขอข้อมูล IP";
  if (Number(r.replied)) return "ตอบกลับแล้ว";
  if (Number(r.requested)) return "ขอข้อมูลแล้ว";
  return "ยังไม่ดำเนินการ";
}

async function getDistinctCaseTokenCache(pool: mysql.Pool): Promise<DistinctCaseTokenCache> {
  const now = Date.now();
  if (gDossierCache.__caseTokenCache && now < gDossierCache.__caseTokenCache.expiresAt) {
    return gDossierCache.__caseTokenCache;
  }
  const [[tpoRows], [instRows]] = await Promise.all([
    pool.query<mysql.RowDataPacket[]>(`SELECT DISTINCT tpo_code FROM ip_events WHERE tpo_code <> ''`),
    pool.query<mysql.RowDataPacket[]>(`SELECT DISTINCT inst_id FROM ip_events WHERE inst_id <> ''`),
  ]);
  const entry: DistinctCaseTokenCache = {
    expiresAt: now + 60_000,
    tpoStrings: tpoRows.map((r) => String(r.tpo_code || "").trim()).filter(Boolean),
    instStrings: instRows.map((r) => String(r.inst_id || "").trim()).filter(Boolean),
  };
  gDossierCache.__caseTokenCache = entry;
  return entry;
}

/**
 * Searchable Case Directory across all Case IDs (TPO / INST) with aggregated stats.
 */
export async function listCaseDirectory(
  pool: mysql.Pool,
  opts: { search?: string; filter?: string; limit?: number } = {}
): Promise<{ total: number; items: CaseDirectoryItem[] }> {
  const now = Date.now();
  let allItems: CaseDirectoryItem[];

  if (gDossierCache.__caseDirectoryCache && now < gDossierCache.__caseDirectoryCache.expiresAt) {
    allItems = gDossierCache.__caseDirectoryCache.items;
  } else {
    const [rows] = await pool.query<mysql.RowDataPacket[]>(
      `SELECT
         e.tpo_code,
         e.inst_id,
         MAX(e.reported_date) AS reported_date,
         MAX(e.team) AS team,
         MAX(e.scammer_case) AS scammer_case,
         GROUP_CONCAT(DISTINCT e.platform SEPARATOR ', ') AS platforms,
         SUBSTRING(GROUP_CONCAT(DISTINCT sa.account_name SEPARATOR ' || '), 1, 240) AS accounts_preview,
         COUNT(DISTINCT e.account_id) AS account_count,
         COUNT(e.id) AS total_events,
         COUNT(DISTINCT e.ip_bin) AS unique_ips,
         SUM(CASE WHEN e.case_window_match = 1 THEN 1 ELSE 0 END) AS window_7d_events,
         SUM(CASE WHEN COALESCE(t.requested, 0) = 1 THEN 1 ELSE 0 END) AS requested_events,
         SUM(CASE WHEN COALESCE(t.received, 0) = 1 THEN 1 ELSE 0 END) AS received_events,
         SUM(
           CASE WHEN COALESCE(TRIM(t.entity_name), '') <> '' OR COALESCE(TRIM(t.entity_phone), '') <> ''
             THEN 1 ELSE 0 END
         ) AS identified_entities
       FROM ip_events e
       JOIN social_accounts sa ON sa.id = e.account_id
       LEFT JOIN ip_request_tracking t ON t.ip_event_id = e.id
       WHERE e.tpo_code <> '' OR e.inst_id <> ''
       GROUP BY e.tpo_code, e.inst_id
       ORDER BY reported_date DESC, total_events DESC`
    );

    // Split multi-case groups into individual clickable Case IDs and merge stats cleanly
    const map = new Map<
      string,
      {
        case_key: string;
        tpo_set: Set<string>;
        inst_set: Set<string>;
        reported_date: string;
        team: string;
        scammer_case: string;
        platforms: Set<string>;
        accounts: Set<string>;
        account_count: number;
        total_events: number;
        unique_ips: number;
        window_7d_events: number;
        requested_events: number;
        received_events: number;
        identified_entities: number;
      }
    >();

    for (const r of rows) {
      const tpos = splitTokens(r.tpo_code);
      const insts = splitTokens(r.inst_id);
      const keys = tpos.length > 0 ? tpos : insts;
      for (let idx = 0; idx < keys.length; idx++) {
        const key = keys[idx];
        let cur = map.get(key);
        if (!cur) {
          cur = {
            case_key: key,
            tpo_set: new Set<string>(),
            inst_set: new Set<string>(),
            reported_date: String(r.reported_date || ""),
            team: String(r.team || ""),
            scammer_case: String(r.scammer_case || ""),
            platforms: new Set<string>(),
            accounts: new Set<string>(),
            account_count: 0,
            total_events: 0,
            unique_ips: 0,
            window_7d_events: 0,
            requested_events: 0,
            received_events: 0,
            identified_entities: 0,
          };
          map.set(key, cur);
        }
        if (tpos.includes(key)) cur.tpo_set.add(key);
        else tpos.forEach((t) => cur!.tpo_set.add(t));
        if (insts[idx]) cur.inst_set.add(insts[idx]);
        else insts.forEach((ins) => cur!.inst_set.add(ins));

        const rep = String(r.reported_date || "");
        if (rep && rep > cur.reported_date) cur.reported_date = rep;
        if (!cur.team && r.team) cur.team = String(r.team);
        if (!cur.scammer_case && r.scammer_case) cur.scammer_case = String(r.scammer_case);
        splitTokens(String(r.platforms || "").replace(/,\s*/g, " / ")).forEach((p) => cur!.platforms.add(p));
        String(r.accounts_preview || "")
          .split(" || ")
          .map((s) => s.trim())
          .filter(Boolean)
          .forEach((a) => cur!.accounts.add(a));

        cur.account_count += Number(r.account_count || 0);
        cur.total_events += Number(r.total_events || 0);
        cur.unique_ips += Number(r.unique_ips || 0);
        cur.window_7d_events += Number(r.window_7d_events || 0);
        cur.requested_events += Number(r.requested_events || 0);
        cur.received_events += Number(r.received_events || 0);
        cur.identified_entities += Number(r.identified_entities || 0);
      }
    }

    allItems = Array.from(map.values())
      .map((c) => ({
        case_key: c.case_key,
        tpo_code: Array.from(c.tpo_set).join(" / "),
        inst_id: Array.from(c.inst_set).join(" / "),
        reported_date: c.reported_date,
        team: c.team,
        scammer_case: c.scammer_case,
        platforms: Array.from(c.platforms).join(", "),
        accounts_preview: Array.from(c.accounts).slice(0, 4).join(" / "),
        account_count: c.account_count,
        total_events: c.total_events,
        unique_ips: c.unique_ips,
        window_7d_events: c.window_7d_events,
        requested_events: c.requested_events,
        received_events: c.received_events,
        identified_entities: c.identified_entities,
      }))
      .sort(
        (a, b) =>
          b.identified_entities - a.identified_entities ||
          b.requested_events - a.requested_events ||
          b.reported_date.localeCompare(a.reported_date) ||
          b.total_events - a.total_events
      );

    gDossierCache.__caseDirectoryCache = {
      expiresAt: now + 60_000,
      items: allItems,
    };
  }

  const q = String(opts.search || "").trim().toLowerCase();
  const f = String(opts.filter || "").trim();
  const filtered = allItems.filter((item) => {
    if (f === "has_entity" && item.identified_entities < 1) return false;
    if (f === "has_subpoena" && item.requested_events < 1) return false;
    if (f === "pending_7d" && (item.window_7d_events < 1 || item.requested_events > 0)) return false;
    if (f === "scammer" && !item.scammer_case) return false;
    if (q) {
      return (
        item.case_key.toLowerCase().includes(q) ||
        item.tpo_code.toLowerCase().includes(q) ||
        item.inst_id.toLowerCase().includes(q) ||
        item.accounts_preview.toLowerCase().includes(q) ||
        item.team.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const maxLimit = Math.min(300, Math.max(20, opts.limit || 120));
  return {
    total: filtered.length,
    items: filtered.slice(0, maxLimit),
  };
}

/**
 * Builds a complete 360-degree Case Dossier for any Case ID (TPO Code or INST ID).
 */
export async function buildCaseDossier(
  pool: mysql.Pool,
  rawCaseQuery: string
): Promise<CaseDossierData | null> {
  const inputTokens = splitTokens(rawCaseQuery);
  if (!inputTokens.length) return null;

  // 1. Match cases table rows first (discovers paired inst_id <-> tpo_code)
  const caseLikes = inputTokens.map((t) => `%${t}%`);
  const caseConds: string[] = [
    `tpo_code IN (${inputTokens.map(() => "?").join(",")})`,
    `inst_id IN (${inputTokens.map(() => "?").join(",")})`,
    `tracking_code IN (${inputTokens.map(() => "?").join(",")})`,
  ];
  const caseParams: unknown[] = [...inputTokens, ...inputTokens, ...inputTokens];
  for (const lk of caseLikes) {
    caseConds.push(`tpo_code LIKE ?`, `inst_id LIKE ?`);
    caseParams.push(lk, lk);
  }

  const [caseRowsRaw] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT
       inst_id, tpo_code, tracking_code,
       DATE_FORMAT(reported_date, '%Y-%m-%d') AS reported_date,
       team, platform, platform_url, account_name, scammer_case,
       tracking_status, replied_at, note, response_account
     FROM cases
     WHERE ${caseConds.join(" OR ")}
     ORDER BY reported_date DESC, id DESC`,
    caseParams
  );

  // Filter strictly to token-exact matches after splitting slashes
  const targetTokenSet = new Set(inputTokens.map((t) => t.toLowerCase()));
  const matchedCaseRows = caseRowsRaw.filter((c) => {
    const rowTokens = [
      ...splitTokens(c.tpo_code),
      ...splitTokens(c.inst_id),
      ...splitTokens(c.tracking_code),
    ].map((x) => x.toLowerCase());
    return rowTokens.some((rt) => targetTokenSet.has(rt));
  });

  // Expand known tokens for THIS specific case from matched cases table rows
  const expandedTpos = new Set<string>();
  const expandedInsts = new Set<string>();
  for (const t of inputTokens) {
    if (/^[A-Za-z]/.test(t)) expandedTpos.add(t);
    else expandedInsts.add(t);
  }
  for (const c of matchedCaseRows) {
    const cTpos = splitTokens(c.tpo_code);
    const cInsts = splitTokens(c.inst_id);
    // Only add paired inst/tpo if the row belongs directly to the requested token
    if (
      cTpos.some((x) => targetTokenSet.has(x.toLowerCase())) ||
      cInsts.some((x) => targetTokenSet.has(x.toLowerCase()))
    ) {
      if (inputTokens.length === 1) {
        // Keep focused on the requested case's direct pair
        cTpos.forEach((x) => {
          if (targetTokenSet.has(x.toLowerCase()) || expandedTpos.size === 0) expandedTpos.add(x);
        });
        cInsts.forEach((x) => {
          if (targetTokenSet.has(x.toLowerCase()) || expandedInsts.size === 0) expandedInsts.add(x);
        });
      } else {
        cTpos.forEach((x) => expandedTpos.add(x));
        cInsts.forEach((x) => expandedInsts.add(x));
      }
    }
  }

  // 2. Use distinct token cache for index-backed IN (?) lookup on ip_events
  const tokenCache = await getDistinctCaseTokenCache(pool);
  const tpoLookupLower = new Set(Array.from(expandedTpos).map((s) => s.toLowerCase()));
  const instLookupLower = new Set(Array.from(expandedInsts).map((s) => s.toLowerCase()));
  // Also allow raw input tokens against both columns in case user typed an unprefixed code
  inputTokens.forEach((t) => {
    tpoLookupLower.add(t.toLowerCase());
    instLookupLower.add(t.toLowerCase());
  });

  const matchedDbTpoStrings = tokenCache.tpoStrings.filter((s) =>
    splitTokens(s).some((tok) => tpoLookupLower.has(tok.toLowerCase()))
  );
  const matchedDbInstStrings = tokenCache.instStrings.filter((s) =>
    splitTokens(s).some((tok) => instLookupLower.has(tok.toLowerCase()))
  );

  const evWhereOr: string[] = [];
  const evParams: unknown[] = [];
  if (matchedDbTpoStrings.length > 0) {
    evWhereOr.push(`e.tpo_code IN (${matchedDbTpoStrings.map(() => "?").join(",")})`);
    evParams.push(...matchedDbTpoStrings);
  }
  if (matchedDbInstStrings.length > 0) {
    evWhereOr.push(`e.inst_id IN (${matchedDbInstStrings.map(() => "?").join(",")})`);
    evParams.push(...matchedDbInstStrings);
  }

  let eventRows: mysql.RowDataPacket[] = [];
  if (evWhereOr.length > 0) {
    const [rows] = await pool.query<mysql.RowDataPacket[]>(
      `SELECT
         e.id,
         e.account_id,
         LOWER(HEX(e.record_key)) AS record_key,
         e.platform,
         e.event_type,
         DATE_FORMAT(e.event_local, '%Y-%m-%d %H:%i:%s') AS local_time,
         DATE_FORMAT(e.event_utc, '%Y-%m-%d %H:%i:%s') AS utc_at,
         e.ip_bin,
         INET6_NTOA(e.ip_bin) AS ip,
         e.port,
         e.ip_type,
         e.inst_id,
         e.tpo_code,
         e.scammer_case,
         e.reported_date,
         e.team,
         e.case_window_match,
         e.source_zip,
         e.source_pdf,
         e.no_ip_data,
         e.page_admin,
         e.meta_actor_display,
         sa.account_name AS account,
         sa.account_identifier,
         COALESCE(sa.target_id, '') AS target_id,
         COALESCE(sa.meta_account_type, '') AS meta_account_type,
         COALESCE(r.country, '') AS country,
         COALESCE(r.network_name, '') AS network,
         COALESCE(r.owner_name, '') AS owner,
         COALESCE(r.network_category, '') AS network_category,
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
         COALESCE(t.access_isp, '') AS access_isp,
         DATE_FORMAT(t.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
       FROM ip_events e
       JOIN social_accounts sa ON sa.id = e.account_id
       LEFT JOIN rdap_networks r ON r.id = e.rdap_network_id
       LEFT JOIN ip_request_tracking t ON t.ip_event_id = e.id
       WHERE ${evWhereOr.join(" OR ")}
       ORDER BY e.event_local DESC, e.id DESC`,
      evParams
    );
    eventRows = rows;
  }

  if (matchedCaseRows.length === 0 && eventRows.length === 0) {
    return null;
  }

  // 3. Aggregate Metadata, KPIs, Accounts, Admins, Subpoenas, Entities, and Key Events
  const allTpos = new Set<string>(Array.from(expandedTpos));
  const allInsts = new Set<string>(Array.from(expandedInsts));
  const allTrackingCodes = new Set<string>();
  const allReportedDates = new Set<string>();
  const allTeams = new Set<string>();
  let scammerCase = "";

  for (const c of matchedCaseRows) {
    splitTokens(c.tpo_code).forEach((x) => allTpos.add(x));
    splitTokens(c.inst_id).forEach((x) => allInsts.add(x));
    splitTokens(c.tracking_code).forEach((x) => allTrackingCodes.add(x));
    if (c.reported_date) allReportedDates.add(String(c.reported_date));
    if (c.team) allTeams.add(String(c.team));
    if (!scammerCase && c.scammer_case) scammerCase = String(c.scammer_case);
  }

  const uniqueIpSet = new Set<string>();
  const categoryBreakdown: Record<IpCategoryCode, number> = {
    MOBILE_TH: 0,
    HOME_TH: 0,
    IDC_CLOUD_VPN: 0,
    FOREIGN_ISP: 0,
    UNKNOWN: 0,
  };
  const ispMap = new Map<string, { count: number; ips: Set<string> }>();
  const countryMap = new Map<string, number>();

  const accountMap = new Map<
    number,
    {
      account_id: number;
      platform: string;
      meta_account_type: string;
      account_name: string;
      account_identifier: string;
      target_id: string;
      sources: Set<string>;
      total_events: number;
      ips: Set<string>;
      window_7d_events: number;
      requested_events: number;
      first_seen: string;
      last_seen: string;
      admins: Map<string, string>;
    }
  >();

  const adminMap = new Map<
    string,
    {
      admin_key: string;
      display_name: string;
      uid: string;
      event_count: number;
      exact_day_events: number;
      window_7d_events: number;
      accounts: Set<string>;
      first_seen: string;
      last_seen: string;
      dailyMap: Map<
        string,
        {
          event_count: number;
          ips: Set<string>;
          highlight: "reported_day" | "window_7d" | null;
        }
      >;
    }
  >();

  const subpoenaMap = new Map<
    string,
    {
      letter_number: string;
      isps: Set<string>;
      event_count: number;
      ips: Set<string>;
      requested_count: number;
      replied_count: number;
      received_count: number;
      unavailable_count: number;
      last_updated: string;
    }
  >();

  const entitiesMap = new Map<string, DossierEntityRecord>();
  const subscriberIpBufMap = new Map<string, { buf: Buffer; accounts: Set<string>; priority: number }>();

  let exactDayEvents = 0;
  let window7dEvents = 0;
  let requestedEvents = 0;
  let repliedEvents = 0;
  let receivedEvents = 0;

  const formattedEvents: Array<DossierEventRow & { _priority: number }> = [];

  for (const r of eventRows) {
    splitTokens(r.tpo_code).forEach((x) => allTpos.add(x));
    splitTokens(r.inst_id).forEach((x) => allInsts.add(x));
    splitTokens(r.reported_date).forEach((d) => {
      if (d) allReportedDates.add(d.slice(0, 10));
    });
    if (r.team) allTeams.add(String(r.team));
    if (!scammerCase && r.scammer_case) scammerCase = String(r.scammer_case);

    const ipStr = String(r.ip || "");
    if (ipStr && !Number(r.no_ip_data)) uniqueIpSet.add(ipStr);

    const catMeta = resolveIpCategoryMeta({
      network_category: r.network_category,
      no_ip_data: r.no_ip_data,
      country: r.country,
      network: r.network,
      owner: r.owner,
      ip_type: r.ip_type,
    });
    categoryBreakdown[catMeta.code] += 1;

    const ispNorm = normalizeIspName(r.network, r.owner);
    if (!Number(r.no_ip_data) && ispNorm !== "ไม่ระบุ") {
      let im = ispMap.get(ispNorm);
      if (!im) {
        im = { count: 0, ips: new Set<string>() };
        ispMap.set(ispNorm, im);
      }
      im.count += 1;
      if (ipStr) im.ips.add(ipStr);
    }

    const cName = String(r.country || "").trim();
    if (!Number(r.no_ip_data) && cName) {
      countryMap.set(cName, (countryMap.get(cName) || 0) + 1);
    }

    // Multi-date highlight check against ALL reported dates of this case
    const rawHl = getCaseWindowHighlight(r.local_time, r.reported_date, r.case_window_match);
    let hl: "reported_day" | "window_7d" | null = rawHl === "none" ? null : rawHl;
    if (!hl && r.local_time) {
      for (const repDate of allReportedDates) {
        const alt = getCaseWindowHighlight(r.local_time, repDate, 0);
        if (alt === "reported_day") {
          hl = "reported_day";
          break;
        }
        if (alt === "window_7d") hl = "window_7d";
      }
    }

    if (hl === "reported_day") {
      exactDayEvents += 1;
      window7dEvents += 1;
    } else if (hl === "window_7d") {
      window7dEvents += 1;
    }

    if (Number(r.requested)) requestedEvents += 1;
    if (Number(r.replied)) repliedEvents += 1;
    if (Number(r.received)) receivedEvents += 1;

    // Collect Thai subscriber IPs (MOBILE_TH / HOME_TH) for cross-case IP link detection
    if (
      !Number(r.no_ip_data) &&
      ipStr &&
      r.ip_bin &&
      (catMeta.code === "MOBILE_TH" || catMeta.code === "HOME_TH")
    ) {
      let sb = subscriberIpBufMap.get(ipStr);
      const prio = (Number(r.requested) ? 10 : 0) + (hl ? 5 : 0) + 1;
      if (!sb) {
        sb = { buf: r.ip_bin as Buffer, accounts: new Set<string>(), priority: prio };
        subscriberIpBufMap.set(ipStr, sb);
      } else {
        sb.priority += prio;
      }
      if (r.account) sb.accounts.add(String(r.account));
    }

    // Account summary
    const accId = Number(r.account_id);
    let acc = accountMap.get(accId);
    if (!acc) {
      acc = {
        account_id: accId,
        platform: String(r.platform || ""),
        meta_account_type: String(r.meta_account_type || ""),
        account_name: String(r.account || ""),
        account_identifier: String(r.account_identifier || ""),
        target_id: String(r.target_id || ""),
        sources: new Set<string>(),
        total_events: 0,
        ips: new Set<string>(),
        window_7d_events: 0,
        requested_events: 0,
        first_seen: "",
        last_seen: "",
        admins: new Map<string, string>(),
      };
      accountMap.set(accId, acc);
    }
    acc.total_events += 1;
    if (ipStr && !Number(r.no_ip_data)) acc.ips.add(ipStr);
    if (hl) acc.window_7d_events += 1;
    if (Number(r.requested)) acc.requested_events += 1;
    if (r.source_zip) acc.sources.add(String(r.source_zip));
    else if (r.source_pdf) acc.sources.add(String(r.source_pdf));
    const lt = String(r.local_time || "");
    if (lt) {
      if (!acc.first_seen || lt < acc.first_seen) acc.first_seen = lt;
      if (!acc.last_seen || lt > acc.last_seen) acc.last_seen = lt;
    }

    // Parse Page Admins
    if (r.page_admin) {
      for (const rawTok of String(r.page_admin).split(/\s+\/\s+/)) {
        const parsed = parseAdminToken(rawTok);
        if (!parsed) continue;
        acc.admins.set(parsed.key, parsed.display);

        let adm = adminMap.get(parsed.key);
        if (!adm) {
          adm = {
            admin_key: parsed.key,
            display_name: parsed.display,
            uid: parsed.uid,
            event_count: 0,
            exact_day_events: 0,
            window_7d_events: 0,
            accounts: new Set<string>(),
            first_seen: "",
            last_seen: "",
            dailyMap: new Map(),
          };
          adminMap.set(parsed.key, adm);
        } else if (parsed.display.length > adm.display_name.length) {
          adm.display_name = parsed.display;
        }
        adm.event_count += 1;
        if (hl === "reported_day") {
          adm.exact_day_events += 1;
          adm.window_7d_events += 1;
        } else if (hl === "window_7d") {
          adm.window_7d_events += 1;
        }
        if (r.account) adm.accounts.add(String(r.account));
        if (lt) {
          if (!adm.first_seen || lt < adm.first_seen) adm.first_seen = lt;
          if (!adm.last_seen || lt > adm.last_seen) adm.last_seen = lt;
          const dayStr = lt.slice(0, 10);
          if (/^\d{4}-\d{2}-\d{2}$/.test(dayStr)) {
            let dayEntry = adm.dailyMap.get(dayStr);
            if (!dayEntry) {
              dayEntry = { event_count: 0, ips: new Set<string>(), highlight: null };
              adm.dailyMap.set(dayStr, dayEntry);
            }
            dayEntry.event_count += 1;
            if (ipStr && !Number(r.no_ip_data)) dayEntry.ips.add(ipStr);
            if (hl === "reported_day") {
              dayEntry.highlight = "reported_day";
            } else if (hl === "window_7d" && dayEntry.highlight !== "reported_day") {
              dayEntry.highlight = "window_7d";
            }
          }
        }
      }
    }

    // Subpoena Letter summary
    const letterNo = String(r.letter_number || "").trim();
    if (letterNo) {
      let sg = subpoenaMap.get(letterNo);
      if (!sg) {
        sg = {
          letter_number: letterNo,
          isps: new Set<string>(),
          event_count: 0,
          ips: new Set<string>(),
          requested_count: 0,
          replied_count: 0,
          received_count: 0,
          unavailable_count: 0,
          last_updated: "",
        };
        subpoenaMap.set(letterNo, sg);
      }
      if (ispNorm && ispNorm !== "ไม่ระบุ") sg.isps.add(ispNorm);
      sg.event_count += 1;
      if (ipStr) sg.ips.add(ipStr);
      if (Number(r.requested)) sg.requested_count += 1;
      if (Number(r.replied)) sg.replied_count += 1;
      if (Number(r.received)) sg.received_count += 1;
      if (Number(r.unavailable)) sg.unavailable_count += 1;
      const upd = String(r.updated_at || "");
      if (upd && upd > sg.last_updated) sg.last_updated = upd;
    }

    // Identified Subscriber / Entity records
    const hasEntity =
      String(r.entity_name || "").trim() !== "" ||
      String(r.entity_phone || "").trim() !== "" ||
      String(r.entity_user_id || "").trim() !== "" ||
      String(r.entity_address || "").trim() !== "" ||
      String(r.entity_email || "").trim() !== "" ||
      String(r.access_ip || "").trim() !== "";

    if (hasEntity) {
      const entKey = [
        r.entity_name,
        r.entity_user_id,
        r.entity_phone,
        r.access_ip,
        ipStr,
        letterNo,
      ]
        .map((x) => String(x || "").trim().toLowerCase())
        .join("|");
      if (!entitiesMap.has(entKey)) {
        entitiesMap.set(entKey, {
          entity_name: String(r.entity_name || ""),
          entity_user_id: String(r.entity_user_id || ""),
          entity_phone: String(r.entity_phone || ""),
          entity_email: String(r.entity_email || ""),
          entity_address: String(r.entity_address || ""),
          entity_country: String(r.entity_country || ""),
          entity_payment: String(r.entity_payment || ""),
          entity_account_no: String(r.entity_account_no || ""),
          access_service: String(r.access_service || ""),
          access_datetime_local: String(r.access_datetime_local || ""),
          access_ip: String(r.access_ip || ""),
          access_remote_port: String(r.access_remote_port || ""),
          access_isp: String(r.access_isp || ""),
          letter_number: letterNo,
          result: String(r.result || ""),
          ip: ipStr,
          port: r.port !== null && r.port !== undefined ? Number(r.port) : null,
          local_time: lt,
          network: String(r.network || ""),
          account: String(r.account || ""),
          platform: String(r.platform || ""),
        });
      }
    }

    // Score events for Key Investigation Events table
    let prio = 0;
    if (hasEntity) prio += 1000;
    if (Number(r.received) || Number(r.replied)) prio += 500;
    if (Number(r.requested)) prio += 300;
    if (hl === "reported_day") prio += 200;
    else if (hl === "window_7d") prio += 120;
    if (catMeta.code === "MOBILE_TH" || catMeta.code === "HOME_TH") prio += 40;
    if (Number(r.no_ip_data)) prio -= 500;

    formattedEvents.push({
      _priority: prio,
      record_key: String(r.record_key),
      platform: String(r.platform || ""),
      account: String(r.account || ""),
      event_type: String(r.event_type || ""),
      meta_actor_display: String(r.meta_actor_display || ""),
      local_time: lt,
      utc_at: String(r.utc_at || ""),
      reported_date: String(r.reported_date || ""),
      ip: ipStr,
      port: r.port !== null && r.port !== undefined ? Number(r.port) : null,
      ip_type: String(r.ip_type || ""),
      network_category: catMeta.code,
      ip_category_short: catMeta.shortLabel,
      ip_category_label: catMeta.exportLabel,
      network: String(r.network || ""),
      isp_normalized: ispNorm,
      owner: String(r.owner || ""),
      country: cName,
      highlight: hl,
      no_ip_data: Number(r.no_ip_data || 0),
      unavailable: Number(r.unavailable || 0),
      requested: Number(r.requested || 0),
      replied: Number(r.replied || 0),
      received: Number(r.received || 0),
      no_ip_request_needed: Number(r.no_ip_request_needed || 0),
      status_label: computeStatusLabel(r),
      letter_number: letterNo,
      result: String(r.result || ""),
      entity_name: String(r.entity_name || ""),
      entity_phone: String(r.entity_phone || ""),
      source_zip: String(r.source_zip || ""),
      source_pdf: String(r.source_pdf || ""),
    });
  }

  // 4. Cross-Case Intelligence Queries (Cached Admin Graph + Indexed Shared Thai Subscriber IPs!)
  const caseAccountIds = Array.from(accountMap.keys());
  const caseAccountIdSet = new Set<number>(caseAccountIds);

  const topSubscriberIps = Array.from(subscriberIpBufMap.entries())
    .sort((a, b) => b[1].priority - a[1].priority)
    .slice(0, 150);

  async function getCachedAdminGraph(): Promise<Map<string, Map<number, CachedAdminPageRef>>> {
    const now = Date.now();
    if (gDossierCache.__caseAdminGraph && now < gDossierCache.__caseAdminGraph.expiresAt) {
      return gDossierCache.__caseAdminGraph.byAdminKey;
    }
    const [rows] = await pool.query<mysql.RowDataPacket[]>(
      `SELECT
         e.account_id,
         sa.account_name,
         e.platform,
         GROUP_CONCAT(DISTINCT NULLIF(TRIM(e.tpo_code), '') SEPARATOR ' / ') AS tpo_code,
         GROUP_CONCAT(DISTINCT NULLIF(TRIM(e.inst_id), '') SEPARATOR ' / ') AS inst_id,
         MAX(e.scammer_case) AS scammer_case,
         e.page_admin,
         COUNT(*) AS cnt
       FROM ip_events e
       JOIN social_accounts sa ON sa.id = e.account_id
       WHERE e.page_admin IS NOT NULL AND e.page_admin <> ''
       GROUP BY e.account_id, sa.account_name, e.platform, e.page_admin`
    );
    const byAdminKey = new Map<string, Map<number, CachedAdminPageRef>>();
    for (const row of rows) {
      const accId = Number(row.account_id);
      const cnt = Number(row.cnt || 0);
      for (const tok of String(row.page_admin || "").split(/\s+\/\s+/)) {
        const parsed = parseAdminToken(tok);
        if (!parsed) continue;
        let sub = byAdminKey.get(parsed.key);
        if (!sub) {
          sub = new Map();
          byAdminKey.set(parsed.key, sub);
        }
        const ex = sub.get(accId);
        if (ex) {
          ex.event_count += cnt;
        } else {
          sub.set(accId, {
            account_id: accId,
            account_name: String(row.account_name || ""),
            platform: String(row.platform || ""),
            tpo_code: splitTokens(row.tpo_code).join(" / "),
            inst_id: splitTokens(row.inst_id).join(" / "),
            scammer_case: String(row.scammer_case || ""),
            event_count: cnt,
          });
        }
      }
    }
    gDossierCache.__caseAdminGraph = {
      expiresAt: now + 120_000,
      byAdminKey,
    };
    return byAdminKey;
  }

  const [adminGraph, crossIpRows] = await Promise.all([
    adminMap.size > 0 ? getCachedAdminGraph() : Promise.resolve(new Map<string, Map<number, CachedAdminPageRef>>()),
    topSubscriberIps.length > 0 && caseAccountIds.length > 0
      ? pool
          .query<mysql.RowDataPacket[]>(
            `SELECT
               INET6_NTOA(e.ip_bin) AS ip,
               sa.account_name AS other_account_name,
               e.platform AS other_platform,
               GROUP_CONCAT(DISTINCT NULLIF(TRIM(e.tpo_code), '') SEPARATOR ' / ') AS other_tpo_code,
               GROUP_CONCAT(DISTINCT NULLIF(TRIM(e.inst_id), '') SEPARATOR ' / ') AS other_inst_id,
               MAX(e.scammer_case) AS other_scammer_case,
               COALESCE(r.network_name, '') AS network,
               COALESCE(r.network_category, '') AS network_category,
               COUNT(*) AS other_event_count,
               DATE_FORMAT(MIN(e.event_local), '%Y-%m-%d %H:%i:%s') AS other_first_seen,
               DATE_FORMAT(MAX(e.event_local), '%Y-%m-%d %H:%i:%s') AS other_last_seen
             FROM ip_events e
             JOIN social_accounts sa ON sa.id = e.account_id
             LEFT JOIN rdap_networks r ON r.id = e.rdap_network_id
             WHERE e.ip_bin IN (${topSubscriberIps.map(() => "?").join(",")})
               AND e.account_id NOT IN (${caseAccountIds.map(() => "?").join(",")})
             GROUP BY e.ip_bin, e.account_id, sa.account_name, e.platform, r.network_name, r.network_category
             ORDER BY other_event_count DESC
             LIMIT 40`,
            [...topSubscriberIps.map(([, v]) => v.buf), ...caseAccountIds]
          )
          .then(([rows]) => rows)
      : Promise.resolve([] as mysql.RowDataPacket[]),
  ]);

  const adminsList: DossierAdminItem[] = Array.from(adminMap.values())
    .map((a) => {
      const otherPages: DossierAdminItem["other_pages"] = [];
      const pagesForAdmin = adminGraph.get(a.admin_key);
      if (pagesForAdmin) {
        for (const [otherAccId, ref] of pagesForAdmin.entries()) {
          if (caseAccountIdSet.has(otherAccId)) continue;
          otherPages.push({
            account_name: ref.account_name,
            platform: ref.platform,
            tpo_code: ref.tpo_code,
            inst_id: ref.inst_id,
            scammer_case: ref.scammer_case,
            event_count: ref.event_count,
          });
        }
      }
      otherPages.sort((x, y) => y.event_count - x.event_count);
      const dailyTimeline = Array.from(a.dailyMap.entries())
        .sort(([d1], [d2]) => d1.localeCompare(d2))
        .map(([date, info]) => ({
          date,
          event_count: info.event_count,
          unique_ip_count: info.ips.size,
          highlight: info.highlight,
        }));
      const window7dDaysCount = dailyTimeline.filter((d) => d.highlight !== null).length;
      return {
        admin_key: a.admin_key,
        display_name: a.display_name,
        uid: a.uid,
        event_count: a.event_count,
        exact_day_events: a.exact_day_events,
        window_7d_events: a.window_7d_events,
        active_days_count: dailyTimeline.length,
        window_7d_days_count: window7dDaysCount,
        accounts_in_case: Array.from(a.accounts),
        first_seen: a.first_seen,
        last_seen: a.last_seen,
        daily_timeline: dailyTimeline,
        other_pages: otherPages,
      };
    })
    .sort(
      (a, b) =>
        (b.exact_day_events > 0 ? 1 : 0) - (a.exact_day_events > 0 ? 1 : 0) ||
        (b.window_7d_events > 0 ? 1 : 0) - (a.window_7d_events > 0 ? 1 : 0) ||
        b.other_pages.length - a.other_pages.length ||
        b.window_7d_events - a.window_7d_events ||
        b.event_count - a.event_count
    );

  const crossCaseIps: DossierCrossCaseIp[] = crossIpRows.map((r) => {
    const ipStr = String(r.ip || "");
    const inCaseAccs = Array.from(subscriberIpBufMap.get(ipStr)?.accounts || []);
    const catMeta = resolveIpCategoryMeta({
      network_category: r.network_category,
      network: r.network,
      country: "Thailand",
    });
    return {
      ip: ipStr,
      network: String(r.network || ""),
      ip_category_label: catMeta.shortLabel,
      in_case_accounts: inCaseAccs,
      other_account_name: String(r.other_account_name || ""),
      other_platform: String(r.other_platform || ""),
      other_tpo_code: splitTokens(r.other_tpo_code).join(" / "),
      other_inst_id: splitTokens(r.other_inst_id).join(" / "),
      other_scammer_case: String(r.other_scammer_case || ""),
      other_event_count: Number(r.other_event_count || 0),
      other_first_seen: String(r.other_first_seen || ""),
      other_last_seen: String(r.other_last_seen || ""),
    };
  });

  const accountsList: DossierAccountItem[] = Array.from(accountMap.values())
    .map((a) => ({
      account_id: a.account_id,
      platform: a.platform,
      meta_account_type: a.meta_account_type,
      account_name: a.account_name,
      account_identifier: a.account_identifier,
      target_id: a.target_id,
      source_files: Array.from(a.sources).slice(0, 6).join(" / "),
      total_events: a.total_events,
      unique_ips: a.ips.size,
      window_7d_events: a.window_7d_events,
      requested_events: a.requested_events,
      first_seen: a.first_seen,
      last_seen: a.last_seen,
      admins: Array.from(a.admins.values()),
    }))
    .sort((a, b) => b.window_7d_events - a.window_7d_events || b.total_events - a.total_events);

  const subpoenasList: DossierSubpoenaGroup[] = Array.from(subpoenaMap.values())
    .map((s) => {
      let statusSummary = "รอส่ง / บันทึกเลขหนังสือ";
      if (s.received_count > 0 && s.received_count >= s.event_count) statusSummary = "ได้รับข้อมูลครบแล้ว";
      else if (s.received_count > 0 || s.replied_count > 0) statusSummary = "ตอบกลับ / ได้รับข้อมูลบางส่วน";
      else if (s.unavailable_count >= s.event_count) statusSummary = "ขอข้อมูลไม่ได้";
      else if (s.requested_count > 0) statusSummary = "ขอข้อมูลแล้ว (รอ ISP ตอบกลับ)";
      return {
        letter_number: s.letter_number,
        isp_names: Array.from(s.isps).join(", ") || "—",
        event_count: s.event_count,
        unique_ip_count: s.ips.size,
        requested_count: s.requested_count,
        replied_count: s.replied_count,
        received_count: s.received_count,
        unavailable_count: s.unavailable_count,
        status_summary: statusSummary,
        last_updated: s.last_updated,
      };
    })
    .sort((a, b) => b.letter_number.localeCompare(a.letter_number));

  formattedEvents.sort(
    (a, b) => b._priority - a._priority || b.local_time.localeCompare(a.local_time)
  );
  const keyEvents: DossierEventRow[] = formattedEvents.slice(0, 300).map(({ _priority, ...rest }) => {
    void _priority;
    return rest;
  });

  const tpoArr = Array.from(allTpos);
  const instArr = Array.from(allInsts);
  const primaryCaseId = inputTokens[0] || tpoArr[0] || instArr[0] || rawCaseQuery;

  return {
    query_id: rawCaseQuery,
    primary_case_id: primaryCaseId,
    tpo_codes: tpoArr,
    inst_ids: instArr,
    tracking_codes: Array.from(allTrackingCodes),
    reported_dates: Array.from(allReportedDates).sort(),
    teams: Array.from(allTeams),
    scammer_case: scammerCase,
    cases_table_rows: matchedCaseRows.map((c) => ({
      inst_id: String(c.inst_id || ""),
      tpo_code: String(c.tpo_code || ""),
      tracking_code: String(c.tracking_code || ""),
      reported_date: String(c.reported_date || ""),
      team: String(c.team || ""),
      platform: String(c.platform || ""),
      platform_url: String(c.platform_url || ""),
      account_name: String(c.account_name || ""),
      tracking_status: String(c.tracking_status || ""),
      replied_at: String(c.replied_at || ""),
      note: String(c.note || ""),
      response_account: String(c.response_account || ""),
    })),
    kpis: {
      total_accounts: accountsList.length,
      total_admins: adminsList.length,
      cross_case_admins: adminsList.filter((a) => a.other_pages.length > 0).length,
      total_events: eventRows.length,
      unique_ips: uniqueIpSet.size,
      exact_day_events: exactDayEvents,
      window_7d_events: window7dEvents,
      subpoena_letters: subpoenasList.length,
      requested_events: requestedEvents,
      replied_events: repliedEvents,
      received_events: receivedEvents,
      identified_entities: entitiesMap.size,
      cross_case_ips: crossCaseIps.length,
    },
    category_breakdown: categoryBreakdown,
    top_isps: Array.from(ispMap.entries())
      .map(([label, v]) => ({ label, count: v.count, unique_ips: v.ips.size }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10),
    top_countries: Array.from(countryMap.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10),
    accounts: accountsList,
    admins: adminsList,
    cross_case_ips: crossCaseIps,
    subpoenas: subpoenasList,
    entities: Array.from(entitiesMap.values()),
    key_events: keyEvents,
    generated_at: new Date(Date.now() + 7 * 3600_000).toISOString().replace("T", " ").slice(0, 19),
  };
}
