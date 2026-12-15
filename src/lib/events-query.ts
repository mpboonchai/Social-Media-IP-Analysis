import { ipToBuffer } from "./ip-utils";

export interface EventFilterParams {
  search?: string;
  platform?: string;
  event_type?: string;
  country?: string;
  network?: string;
  ip_category?: string;
  request_status?: string;
  date_from?: string;
  date_to?: string;
  reported_from?: string;
  reported_to?: string;
  scammer_only?: boolean;
  case_window_only?: boolean;
  true_dtac_within_20d?: boolean;
}

export function mapIpCategoryLabelToCode(val: string): string {
  const s = String(val || "").trim();
  const up = s.toUpperCase();
  if (up === "MOBILE_TH" || s.includes("มือถือไทย")) return "MOBILE_TH";
  if (up === "HOME_TH" || s.includes("เน็ตบ้าน")) return "HOME_TH";
  if (up === "IDC_CLOUD_VPN" || up.includes("CLOUD") || up.includes("IDC") || up.includes("VPN")) {
    return "IDC_CLOUD_VPN";
  }
  if (up === "FOREIGN_ISP" || s.includes("ต่างประเทศ")) return "FOREIGN_ISP";
  if (up === "UNKNOWN" || s === "(ว่าง)" || s === "—" || s === "ไม่ระบุ") return "UNKNOWN";
  return up;
}

export function buildIpCategorySqlCondition(
  ipCategory?: string,
  colCategories?: string[]
): { sqls: string[]; params: unknown[]; needsRdap: boolean } {
  const sqls: string[] = [];
  const params: unknown[] = [];
  let needsRdap = false;

  const ic = String(ipCategory || "").trim().toUpperCase();
  if (ic === "THAI_SUBSCRIBER") {
    sqls.push(`e.no_ip_data = 0 AND r.network_category IN ('MOBILE_TH', 'HOME_TH')`);
    needsRdap = true;
  } else if (
    ic === "MOBILE_TH" ||
    ic === "HOME_TH" ||
    ic === "IDC_CLOUD_VPN" ||
    ic === "FOREIGN_ISP"
  ) {
    sqls.push(`e.no_ip_data = 0 AND r.network_category = ?`);
    params.push(ic);
    needsRdap = true;
  } else if (ic === "UNKNOWN") {
    sqls.push(`(e.no_ip_data = 1 OR r.id IS NULL OR r.network_category IN ('', 'UNKNOWN'))`);
    needsRdap = true;
  }

  if (colCategories && colCategories.length > 0) {
    const codes = Array.from(new Set(colCategories.map(mapIpCategoryLabelToCode).filter(Boolean)));
    const knownCodes = codes.filter((c) => c !== "UNKNOWN");
    const includeUnknown = codes.includes("UNKNOWN");
    const orParts: string[] = [];
    if (knownCodes.length > 0) {
      orParts.push(
        `(e.no_ip_data = 0 AND r.network_category IN (${knownCodes.map(() => "?").join(",")}))`
      );
      params.push(...knownCodes);
    }
    if (includeUnknown) {
      orParts.push(`(e.no_ip_data = 1 OR r.id IS NULL OR r.network_category IN ('', 'UNKNOWN'))`);
    }
    if (orParts.length > 0) {
      sqls.push(orParts.length === 1 ? orParts[0] : `(${orParts.join(" OR ")})`);
      needsRdap = true;
    }
  }

  return { sqls, params, needsRdap };
}

export function buildEventWhereClause(filters: EventFilterParams): { whereSql: string; params: unknown[] } {
  const where: string[] = [];
  const params: unknown[] = [];

  if (filters.platform === "META") {
    where.push(`e.platform IN ('Facebook', 'Instagram')`);
  } else if (filters.platform) {
    where.push(`e.platform = ?`);
    params.push(filters.platform);
  }
  if (filters.event_type) {
    where.push(`e.event_type = ?`);
    params.push(filters.event_type);
  }
  if (filters.country) {
    where.push(`r.country = ?`);
    params.push(filters.country);
  }
  if (filters.network) {
    where.push(`(r.isp_group = ? OR r.network_name = ?)`);
    params.push(filters.network, filters.network);
  }
  if (filters.ip_category) {
    const catCond = buildIpCategorySqlCondition(filters.ip_category);
    where.push(...catCond.sqls);
    params.push(...catCond.params);
  }
  if (filters.date_from) {
    where.push(`e.event_local >= ?`);
    params.push(`${filters.date_from} 00:00:00`);
  }
  if (filters.date_to) {
    where.push(`e.event_local <= ?`);
    params.push(`${filters.date_to} 23:59:59`);
  }
  if (filters.reported_from) {
    where.push(`e.reported_date <> '' AND LEFT(e.reported_date, 10) >= ?`);
    params.push(filters.reported_from);
  }
  if (filters.reported_to) {
    where.push(`e.reported_date <> '' AND LEFT(e.reported_date, 10) <= ?`);
    params.push(filters.reported_to);
  }
  if (filters.scammer_only) {
    where.push(`e.scammer_case = 'Scammer'`);
  }
  if (filters.case_window_only) {
    where.push(`e.case_window_match = 1`);
  }
  if (filters.true_dtac_within_20d) {
    where.push(
      `(e.no_ip_data = 0 AND e.event_local IS NOT NULL AND DATEDIFF(DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+07:00')), DATE(e.event_local)) <= 20 AND UPPER(CONCAT_WS(' ', COALESCE(r.network_name, ''), COALESCE(r.owner_name, ''))) REGEXP 'TRUEMOVE|TRUE MOVE|REALMOVE|DTAC|TRINET')`
    );
  }

  const rs = filters.request_status;
  if (rs === "no_ip_data") where.push(`e.no_ip_data = 1`);
  else if (rs === "unavailable") where.push(`t.unavailable = 1`);
  else if (rs === "requested") where.push(`t.requested = 1`);
  else if (rs === "replied") where.push(`t.replied = 1`);
  else if (rs === "received") where.push(`t.received = 1`);
  else if (rs === "complete") where.push(`t.no_ip_request_needed = 1`);
  else if (rs === "pending") {
    where.push(
      `e.no_ip_data = 0 AND COALESCE(t.unavailable,0)=0 AND COALESCE(t.requested,0)=0 AND COALESCE(t.no_ip_request_needed,0)=0`
    );
  }

  if (filters.search) {
    const ipParsed = ipToBuffer(filters.search);
    if (ipParsed) {
      where.push(`e.ip_bin = ?`);
      params.push(ipParsed.buf);
    } else {
      const like = `%${filters.search}%`;
      where.push(
        `(sa.account_name LIKE ? OR sa.account_identifier LIKE ? OR e.inst_id LIKE ? OR e.tpo_code LIKE ? OR r.network_name LIKE ? OR t.letter_number LIKE ?)`
      );
      params.push(like, like, like, like, like, like);
    }
  }

  return {
    whereSql: where.length ? `WHERE ${where.join(" AND ")}` : "",
    params,
  };
}

export function parseListParam(sp: URLSearchParams, key: string): string[] {
  const raw = (sp.get(key) || "").trim();
  if (!raw) return [];
  return raw
    .split("||")
    .map((v) => v.trim())
    .filter(Boolean);
}

/**
 * Builds the complete SQL WHERE clause from URLSearchParams including BOTH
 * top-bar filters AND all 16 Excel-style column popover filters (`col_*`).
 */
export function buildFullEventWhereFromSearchParams(sp: URLSearchParams): {
  conds: string[];
  whereSql: string;
  params: unknown[];
  needsSa: boolean;
  needsRdap: boolean;
  needsTracking: boolean;
} {
  const search = (sp.get("search") || "").trim() || undefined;
  const country = (sp.get("country") || "").trim() || undefined;
  const network = (sp.get("network") || "").trim() || undefined;
  const ipCategory = (sp.get("ip_category") || "").trim() || undefined;
  const requestStatus = (sp.get("request_status") || "").trim() || undefined;
  const trueDtacWithin20d = sp.get("true_dtac_within_20d") === "true";

  const base = buildEventWhereClause({
    search,
    platform: (sp.get("platform") || "").trim() || undefined,
    event_type: (sp.get("event_type") || "").trim() || undefined,
    country,
    network,
    ip_category: ipCategory,
    request_status: requestStatus,
    date_from: (sp.get("date_from") || "").trim() || undefined,
    date_to: (sp.get("date_to") || "").trim() || undefined,
    reported_from: (sp.get("reported_from") || "").trim() || undefined,
    reported_to: (sp.get("reported_to") || "").trim() || undefined,
    scammer_only: sp.get("scammer_only") === "true",
    case_window_only: sp.get("case_window_only") === "true",
    true_dtac_within_20d: trueDtacWithin20d,
  });

  let needsSa = Boolean(search && !ipToBuffer(search));
  let needsRdap = Boolean(country || network || ipCategory || trueDtacWithin20d || (search && !ipToBuffer(search)));
  let needsTracking = Boolean(
    (requestStatus && requestStatus !== "no_ip_data") || (search && !ipToBuffer(search))
  );

  const extraWhere: string[] = [];
  const params: unknown[] = [...base.params];

  const addColIn = (expr: string, values: string[]) => {
    if (!values.length) return;
    const normalized = values.map((v) => (v === "(ว่าง)" ? "" : v));
    extraWhere.push(`COALESCE(${expr}, '') IN (${normalized.map(() => "?").join(",")})`);
    params.push(...normalized);
  };

  const colLocalDate = parseListParam(sp, "col_local_date");
  if (colLocalDate.length) {
    const normalized = colLocalDate.map((v) => (v === "(ว่าง)" ? "" : v));
    extraWhere.push(
      `COALESCE(DATE_FORMAT(e.event_local, '%Y-%m-%d'), '') IN (${normalized.map(() => "?").join(",")})`
    );
    params.push(...normalized);
  }
  const colPlatform = parseListParam(sp, "col_platform");
  if (colPlatform.length) {
    extraWhere.push(`e.platform IN (${colPlatform.map(() => "?").join(",")})`);
    params.push(...colPlatform);
  }
  addColIn("e.it_no", parseListParam(sp, "col_it_no"));
  const colTargetId = parseListParam(sp, "col_target_id");
  if (colTargetId.length) {
    addColIn("sa.target_id", colTargetId);
    needsSa = true;
  }
  addColIn("e.inst_id", parseListParam(sp, "col_inst_id"));
  addColIn("e.tpo_code", parseListParam(sp, "col_tpo_code"));
  addColIn("e.scammer_case", parseListParam(sp, "col_scammer_case"));
  addColIn("e.reported_date", parseListParam(sp, "col_reported_date"));
  addColIn("e.team", parseListParam(sp, "col_team"));
  const colAccount = parseListParam(sp, "col_account");
  if (colAccount.length) {
    addColIn("sa.account_name", colAccount);
    needsSa = true;
  }
  const colMetaType = parseListParam(sp, "col_meta_type");
  if (colMetaType.length) {
    addColIn("sa.meta_account_type", colMetaType);
    needsSa = true;
  }
  const colIp = parseListParam(sp, "col_ip");
  if (colIp.length) {
    const ipBufs = colIp.map((ip) => ipToBuffer(ip)?.buf).filter((b): b is Buffer => Boolean(b));
    if (ipBufs.length) {
      extraWhere.push(`e.ip_bin IN (${ipBufs.map(() => "?").join(",")})`);
      params.push(...ipBufs);
    }
  }
  const colIpCategory = parseListParam(sp, "col_ip_category");
  if (colIpCategory.length) {
    const catCond = buildIpCategorySqlCondition(undefined, colIpCategory);
    extraWhere.push(...catCond.sqls);
    params.push(...catCond.params);
    if (catCond.needsRdap) needsRdap = true;
  }
  const colNetwork = parseListParam(sp, "col_network");
  if (colNetwork.length) {
    addColIn("r.network_name", colNetwork);
    needsRdap = true;
  }
  const colCountry = parseListParam(sp, "col_country");
  if (colCountry.length) {
    addColIn("r.country", colCountry);
    needsRdap = true;
  }
  const colLetter = parseListParam(sp, "col_letter");
  if (colLetter.length) {
    addColIn("t.letter_number", colLetter);
    needsTracking = true;
  }

  const conds: string[] = [];
  if (base.whereSql) conds.push(base.whereSql.replace(/^WHERE\s+/i, ""));
  if (extraWhere.length) conds.push(...extraWhere);

  return {
    conds,
    whereSql: conds.length ? `WHERE ${conds.join(" AND ")}` : "",
    params,
    needsSa,
    needsRdap,
    needsTracking,
  };
}

export function csvCell(value: unknown): string {
  let text = String(value ?? "");
  if (/^[\t\r ]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function csvRow(row: unknown[]): string {
  return row.map(csvCell).join(",") + "\r\n";
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  return "\ufeff" + [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
}
