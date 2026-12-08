import { NextRequest, NextResponse } from "next/server";
import type mysql from "mysql2/promise";
import { getPool } from "@/db";
import { getSessionUser } from "@/lib/auth";
import { resolveIpCategoryMeta, type IpCategoryCode } from "@/lib/ip-category";
import { normalizeIspName } from "@/lib/isp-normalize";
import { ipToBuffer, normalizeCountry } from "@/lib/ip-utils";
import { lookupOrFetchRdap } from "@/lib/rdap/lookup";

export const maxDuration = 60;

export interface AccessIpInfo {
  ip: string;
  isp: string;
  country: string;
  datetimes: string[];
}

export interface KnownEntityDetail {
  cluster_key: string;
  display_name: string;
  user_ids: string[];
  phones: string[];
  emails: string[];
  addresses: string[];
  access_ips: AccessIpInfo[];
}

export interface SharedIpClusterItem {
  ip: string;
  network: string;
  isp_normalized: string;
  network_category: IpCategoryCode;
  ip_category_short: string;
  account_count: number;
  case_count: number;
  total_events: number;
  requested_events: number;
  known_entity_names: string[];
  known_entities: KnownEntityDetail[];
  letter_numbers: string[];
  case_ids: string[];
  inst_ids: string[];
  first_seen: string;
  last_seen: string;
  accounts: Array<{
    account_id: number;
    account_name: string;
    platform: string;
    tpo_code: string;
    inst_id: string;
    scammer_case: string;
    event_count: number;
    first_seen: string;
    last_seen: string;
  }>;
}

export interface SharedIpv6SubnetItem {
  subnet_prefix: string; // e.g. "2403:6200:88a1:1234::/64"
  sample_ip: string;
  isp_normalized: string;
  network_category: IpCategoryCode;
  ip_category_short: string;
  distinct_ips_in_subnet: number;
  account_count: number;
  case_count: number;
  total_events: number;
  requested_events: number;
  letter_numbers: string[];
  known_entities: KnownEntityDetail[];
  case_ids: string[];
  inst_ids: string[];
  accounts: Array<{
    account_name: string;
    platform: string;
    tpo_code: string;
    inst_id: string;
    event_count: number;
  }>;
}

export interface EntityClusterItem {
  cluster_key: string;
  display_name: string;
  user_ids: string[];
  phones: string[];
  emails: string[];
  addresses: string[];
  access_ips: string[];
  access_ip_details: AccessIpInfo[];
  letter_numbers: string[];
  account_count: number;
  case_count: number;
  event_count: number;
  case_ids: string[];
  inst_ids: string[];
  accounts: Array<{
    account_name: string;
    platform: string;
    tpo_code: string;
    inst_id: string;
    ip: string;
    network: string;
    local_time: string;
    letter_number: string;
  }>;
}

interface CachedCrossCasePayload {
  expiresAt: number;
  kpis: {
    shared_ips_total: number;
    cross_case_ips_total: number;
    shared_ipv6_subnets_total: number;
    identified_entities_total: number;
    repeat_entities_total: number;
  };
  shared_ips: SharedIpClusterItem[];
  shared_ipv6_subnets: SharedIpv6SubnetItem[];
  entities: EntityClusterItem[];
}

const gCrossCache = globalThis as unknown as {
  __crossCaseGraphCache?: CachedCrossCasePayload;
};

function splitTokens(raw?: string | null): string[] {
  if (!raw) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const p of String(raw).split(/\s*[\/,;]\s*/)) {
    const t = p.trim();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

function extractCleanIps(raw?: string | null): string[] {
  if (!raw) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of String(raw).split(/[\s,;|]+/)) {
    let token = part.trim();
    if (!token) continue;
    // Strip [IPv6]:port
    const bracketMatch = token.match(/^\[([^\]]+)\](?::\d+)?$/);
    if (bracketMatch) {
      token = bracketMatch[1];
    } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(token)) {
      // Strip IPv4:port
      token = token.replace(/:\d+$/, "");
    }
    const parsed = ipToBuffer(token);
    if (parsed && !seen.has(token)) {
      seen.add(token);
      out.push(token);
    }
  }
  return out;
}

function formatIpv6Prefix64(buf8: Buffer): string {
  if (!buf8 || buf8.length < 8) return "::/64";
  const groups: string[] = [];
  for (let i = 0; i < 8; i += 2) {
    groups.push(buf8.readUInt16BE(i).toString(16));
  }
  return `${groups.join(":")}::/64`;
}

async function resolveAccessIpMap(
  pool: mysql.Pool,
  rawIps: Iterable<string>
): Promise<Map<string, AccessIpInfo>> {
  const uniqueIps = Array.from(new Set(rawIps)).filter(Boolean);
  const resultMap = new Map<string, AccessIpInfo>();
  if (uniqueIps.length === 0) return resultMap;

  const ipToRdapId = new Map<string, number>();
  const rdapIds = new Set<number>();

  const [firstIp, ...restIps] = uniqueIps;
  try {
    const firstHit = await lookupOrFetchRdap(pool, firstIp);
    if (firstHit.id) {
      ipToRdapId.set(firstIp, firstHit.id);
      rdapIds.add(firstHit.id);
    }
  } catch {
    // Ignore transient RDAP fetch failure for individual access IP
  }

  await Promise.all(
    restIps.map(async (ip) => {
      try {
        const hit = await lookupOrFetchRdap(pool, ip);
        if (hit.id) {
          ipToRdapId.set(ip, hit.id);
          rdapIds.add(hit.id);
        }
      } catch {
        // Ignore transient RDAP fetch failure for individual access IP
      }
    })
  );

  const rdapMetaMap = new Map<number, { isp: string; country: string }>();
  if (rdapIds.size > 0) {
    const idList = Array.from(rdapIds);
    const [rdapRows] = await pool.query<mysql.RowDataPacket[]>(
      `SELECT id, COALESCE(network_name, '') AS network_name,
              COALESCE(owner_name, '') AS owner_name,
              COALESCE(country, '') AS country
       FROM rdap_networks
       WHERE id IN (${idList.map(() => "?").join(",")})`,
      idList
    );
    for (const rr of rdapRows) {
      const net = String(rr.network_name || "").trim();
      const own = String(rr.owner_name || "").trim();
      const isp = normalizeIspName(net, own) || net || own || "ไม่ทราบผู้ให้บริการ";
      const country = normalizeCountry(String(rr.country || "")) || String(rr.country || "").trim() || "ไม่ทราบประเทศ";
      rdapMetaMap.set(Number(rr.id), { isp, country });
    }
  }

  for (const ip of uniqueIps) {
    const rid = ipToRdapId.get(ip);
    const meta = rid ? rdapMetaMap.get(rid) : undefined;
    resultMap.set(ip, {
      ip,
      isp: meta?.isp || "ไม่ทราบผู้ให้บริการ",
      country: meta?.country || "ไม่ทราบประเทศ",
      datetimes: [],
    });
  }

  return resultMap;
}

function formatAccessDatetime(raw?: string | null): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}:\d{2}:\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]} ${m[4]}`;
  return s;
}

interface AccessIpExtra {
  isp?: string;
  country?: string;
  datetimes: Set<string>;
}

interface EntityBuilder {
  cluster_key: string;
  display_name: string;
  user_ids: Set<string>;
  phones: Set<string>;
  emails: Set<string>;
  addresses: Set<string>;
  access_ips: Map<string, AccessIpExtra>;
}

function addEntityRowToMap(
  map: Map<string, Map<string, EntityBuilder>>,
  indexKey: string,
  row: {
    cKey: string;
    displayName: string;
    uid: string;
    phoneRaw: string;
    emailRaw: string;
    addressRaw: string;
    accessIps: string[];
    accessDatetime: string;
    accessIsp: string;
    accessCountry: string;
  }
) {
  if (!indexKey) return;
  let subMap = map.get(indexKey);
  if (!subMap) {
    subMap = new Map();
    map.set(indexKey, subMap);
  }
  let b = subMap.get(row.cKey);
  if (!b) {
    b = {
      cluster_key: row.cKey,
      display_name: row.displayName,
      user_ids: new Set(),
      phones: new Set(),
      emails: new Set(),
      addresses: new Set(),
      access_ips: new Map(),
    };
    subMap.set(row.cKey, b);
  }
  if (row.displayName && row.displayName.length > b.display_name.length) {
    b.display_name = row.displayName;
  }
  if (row.uid) b.user_ids.add(row.uid);
  if (row.phoneRaw) b.phones.add(row.phoneRaw);
  if (row.emailRaw) b.emails.add(row.emailRaw);
  if (row.addressRaw) b.addresses.add(row.addressRaw);
  for (const ip of row.accessIps) {
    let extra = b.access_ips.get(ip);
    if (!extra) {
      extra = { datetimes: new Set() };
      b.access_ips.set(ip, extra);
    }
    if (row.accessIsp && !extra.isp) extra.isp = row.accessIsp;
    if (row.accessCountry && !extra.country) extra.country = row.accessCountry;
    if (row.accessDatetime) extra.datetimes.add(row.accessDatetime);
  }
}

function buildAccessIpDetails(
  accessMap: Map<string, AccessIpExtra>,
  rdapMap: Map<string, AccessIpInfo>
): AccessIpInfo[] {
  return Array.from(accessMap.entries()).map(([ip, extra]) => {
    const fallback = rdapMap.get(ip);
    return {
      ip,
      isp: extra.isp || fallback?.isp || "ไม่ทราบผู้ให้บริการ",
      country: extra.country || fallback?.country || "ไม่ทราบประเทศ",
      datetimes: Array.from(extra.datetimes),
    };
  });
}

function finalizeEntityList(
  subMap: Map<string, EntityBuilder> | undefined,
  accessIpMap: Map<string, AccessIpInfo>
): KnownEntityDetail[] {
  if (!subMap) return [];
  return Array.from(subMap.values()).map((b) => ({
    cluster_key: b.cluster_key,
    display_name: b.display_name,
    user_ids: Array.from(b.user_ids),
    phones: Array.from(b.phones),
    emails: Array.from(b.emails),
    addresses: Array.from(b.addresses),
    access_ips: buildAccessIpDetails(b.access_ips, accessIpMap),
  }));
}

async function buildCrossCasePayload(force = false): Promise<CachedCrossCasePayload> {
  const now = Date.now();
  if (!force && gCrossCache.__crossCaseGraphCache && now < gCrossCache.__crossCaseGraphCache.expiresAt) {
    return gCrossCache.__crossCaseGraphCache;
  }

  const pool = getPool();

  // Run all 3 intelligence queries in parallel!
  const [sharedIpDetailRes, ipv6SubnetRes, entityRowsRes] = await Promise.all([
    // 1. Top 350 Thai Mobile & Home Subscriber IPs shared across >= 2 distinct social accounts
    pool.query<mysql.RowDataPacket[]>(
      `SELECT
         INET6_NTOA(e.ip_bin) AS ip,
         e.account_id,
         sa.account_name,
         e.platform,
         GROUP_CONCAT(DISTINCT NULLIF(TRIM(e.tpo_code), '') SEPARATOR ' / ') AS tpo_code,
         GROUP_CONCAT(DISTINCT NULLIF(TRIM(e.inst_id), '') SEPARATOR ' / ') AS inst_id,
         MAX(e.scammer_case) AS scammer_case,
         COALESCE(r.network_name, '') AS network,
         COALESCE(r.owner_name, '') AS owner,
         COALESCE(r.network_category, '') AS network_category,
         COUNT(*) AS ev_cnt,
         SUM(CASE WHEN COALESCE(t.requested, 0) = 1 THEN 1 ELSE 0 END) AS req_cnt,
         GROUP_CONCAT(DISTINCT NULLIF(TRIM(t.entity_name), '') SEPARATOR ' || ') AS entity_names,
         GROUP_CONCAT(DISTINCT NULLIF(TRIM(t.letter_number), '') SEPARATOR ' / ') AS letters,
         DATE_FORMAT(MIN(e.event_local), '%Y-%m-%d %H:%i:%s') AS first_seen,
         DATE_FORMAT(MAX(e.event_local), '%Y-%m-%d %H:%i:%s') AS last_seen
       FROM (
         SELECT e2.ip_bin
         FROM ip_events e2
         JOIN rdap_networks r2 ON r2.id = e2.rdap_network_id
         WHERE e2.no_ip_data = 0
           AND r2.network_category IN ('MOBILE_TH', 'HOME_TH')
         GROUP BY e2.ip_bin
         HAVING COUNT(DISTINCT e2.account_id) >= 2
         ORDER BY
           COUNT(DISTINCT NULLIF(e2.tpo_code, '')) DESC,
           COUNT(DISTINCT e2.account_id) DESC,
           COUNT(*) DESC
         LIMIT 350
       ) top_ips
       JOIN ip_events e ON e.ip_bin = top_ips.ip_bin AND e.no_ip_data = 0
       JOIN social_accounts sa ON sa.id = e.account_id
       LEFT JOIN rdap_networks r ON r.id = e.rdap_network_id
       LEFT JOIN ip_request_tracking t ON t.ip_event_id = e.id
       GROUP BY e.ip_bin, e.account_id, sa.account_name, e.platform, r.network_name, r.owner_name, r.network_category`
    ),

    // 2. Top 200 Thai Mobile & Home IPv6 /64 Subnets shared across >= 2 accounts AND >= 2 rotated IPv6 addresses
    pool.query<mysql.RowDataPacket[]>(
      `SELECT
         top_sub.pfx8,
         INET6_NTOA(MIN(e.ip_bin)) AS sample_ip,
         top_sub.distinct_ips,
         e.account_id,
         sa.account_name,
         e.platform,
         GROUP_CONCAT(DISTINCT NULLIF(TRIM(e.tpo_code), '') SEPARATOR ' / ') AS tpo_code,
         GROUP_CONCAT(DISTINCT NULLIF(TRIM(e.inst_id), '') SEPARATOR ' / ') AS inst_id,
         COALESCE(r.network_name, '') AS network,
         COALESCE(r.owner_name, '') AS owner,
         COALESCE(r.network_category, '') AS network_category,
         COUNT(*) AS ev_cnt,
         SUM(CASE WHEN COALESCE(t.requested, 0) = 1 THEN 1 ELSE 0 END) AS req_cnt,
         GROUP_CONCAT(DISTINCT NULLIF(TRIM(t.letter_number), '') SEPARATOR ' / ') AS letters
       FROM (
         SELECT LEFT(e2.ip_bin, 8) AS pfx8, COUNT(DISTINCT e2.ip_bin) AS distinct_ips
         FROM ip_events e2
         JOIN rdap_networks r2 ON r2.id = e2.rdap_network_id
         WHERE e2.no_ip_data = 0
           AND e2.ip_version = 6
           AND r2.network_category IN ('MOBILE_TH', 'HOME_TH')
         GROUP BY LEFT(e2.ip_bin, 8)
         HAVING COUNT(DISTINCT e2.account_id) >= 2 AND COUNT(DISTINCT e2.ip_bin) >= 2
         ORDER BY
           COUNT(DISTINCT NULLIF(e2.tpo_code, '')) DESC,
           COUNT(DISTINCT e2.account_id) DESC,
           COUNT(*) DESC
         LIMIT 200
       ) top_sub
       JOIN ip_events e ON e.ip_version = 6 AND LEFT(e.ip_bin, 8) = top_sub.pfx8 AND e.no_ip_data = 0
       JOIN social_accounts sa ON sa.id = e.account_id
       LEFT JOIN rdap_networks r ON r.id = e.rdap_network_id
       LEFT JOIN ip_request_tracking t ON t.ip_event_id = e.id
       GROUP BY top_sub.pfx8, top_sub.distinct_ips, e.account_id, sa.account_name, e.platform, r.network_name, r.owner_name, r.network_category`
    ),

    // 3. All Subscriber / Entity records returned by ISPs in ip_request_tracking
    pool.query<mysql.RowDataPacket[]>(
      `SELECT
         COALESCE(TRIM(t.entity_name), '') AS entity_name,
         COALESCE(TRIM(t.entity_user_id), '') AS entity_user_id,
         COALESCE(TRIM(t.entity_phone), '') AS entity_phone,
         COALESCE(TRIM(t.entity_email), '') AS entity_email,
         COALESCE(TRIM(t.entity_address), '') AS entity_address,
         COALESCE(TRIM(t.access_ip), '') AS access_ip,
         COALESCE(TRIM(t.access_datetime_local), '') AS access_datetime_local,
         COALESCE(TRIM(t.access_ip_country), '') AS access_ip_country,
         COALESCE(TRIM(t.access_network), '') AS access_network,
         COALESCE(TRIM(t.access_isp), '') AS access_isp,
         COALESCE(TRIM(t.letter_number), '') AS letter_number,
         INET6_NTOA(e.ip_bin) AS ip,
         e.ip_version,
         LEFT(e.ip_bin, 8) AS pfx8,
         DATE_FORMAT(e.event_local, '%Y-%m-%d %H:%i:%s') AS local_time,
         e.platform,
         COALESCE(e.tpo_code, '') AS tpo_code,
         COALESCE(e.inst_id, '') AS inst_id,
         sa.account_name,
         COALESCE(r.network_name, '') AS network
       FROM ip_request_tracking t
       JOIN ip_events e ON e.id = t.ip_event_id
       JOIN social_accounts sa ON sa.id = e.account_id
       LEFT JOIN rdap_networks r ON r.id = e.rdap_network_id
       WHERE TRIM(COALESCE(t.entity_name, '')) <> ''
          OR TRIM(COALESCE(t.entity_phone, '')) <> ''
          OR TRIM(COALESCE(t.entity_user_id, '')) <> ''
          OR TRIM(COALESCE(t.access_ip, '')) <> ''
       ORDER BY e.event_local DESC`
    ),
  ]);

  // --- First Pass on Entity Rows: collect all Access IPs & index by IP / IPv6 /64 ---
  const allAccessIps = new Set<string>();
  const entitiesByIp = new Map<string, Map<string, EntityBuilder>>();
  const entitiesByPfx64 = new Map<string, Map<string, EntityBuilder>>();

  const entMap = new Map<
    string,
    {
      cluster_key: string;
      display_name: string;
      user_ids: Set<string>;
      phones: Set<string>;
      emails: Set<string>;
      addresses: Set<string>;
      access_ips: Map<string, AccessIpExtra>;
      letters: Set<string>;
      cases: Set<string>;
      insts: Set<string>;
      accountNames: Set<string>;
      event_count: number;
      accounts: EntityClusterItem["accounts"];
    }
  >();

  for (const r of entityRowsRes[0]) {
    const name = String(r.entity_name || "").trim();
    const uid = String(r.entity_user_id || "").trim();
    const phoneRaw = String(r.entity_phone || "").trim();
    const phoneNorm = phoneRaw.replace(/[\s-]+/g, "");
    const emailRaw = String(r.entity_email || "").trim();
    const addressRaw = String(r.entity_address || "").trim();
    const accessIpRaw = String(r.access_ip || "").trim();
    const parsedAccessIps = extractCleanIps(accessIpRaw);
    parsedAccessIps.forEach((ip) => allAccessIps.add(ip));

    const accessDt = formatAccessDatetime(r.access_datetime_local);
    const accNet = String(r.access_network || "").trim();
    const accIspRaw = String(r.access_isp || "").trim();
    const accessIsp = normalizeIspName(accNet, accIspRaw) || accIspRaw || accNet;
    const accCountryRaw = String(r.access_ip_country || "").trim();
    const accessCountry = normalizeCountry(accCountryRaw) || accCountryRaw;

    const cKey = uid
      ? `uid:${uid.toLowerCase()}`
      : phoneNorm && phoneNorm.length >= 8
      ? `tel:${phoneNorm}`
      : name
      ? `name:${name.toLowerCase().replace(/\s+/g, " ")}`
      : `aip:${accessIpRaw}`;

    const displayName =
      name || (phoneRaw ? `เบอร์โทร ${phoneRaw}` : uid || `Access IP ${accessIpRaw}`);

    const evIp = String(r.ip || "").trim();
    if (evIp) {
      addEntityRowToMap(entitiesByIp, evIp, {
        cKey,
        displayName,
        uid,
        phoneRaw,
        emailRaw,
        addressRaw,
        accessIps: parsedAccessIps,
        accessDatetime: accessDt,
        accessIsp,
        accessCountry,
      });
    }
    if (Number(r.ip_version) === 6 && r.pfx8) {
      const pfxBuf = Buffer.isBuffer(r.pfx8)
        ? r.pfx8
        : Buffer.from(String(r.pfx8), "binary");
      const pfxHex = pfxBuf.toString("hex");
      if (pfxHex) {
        addEntityRowToMap(entitiesByPfx64, pfxHex, {
          cKey,
          displayName,
          uid,
          phoneRaw,
          emailRaw,
          addressRaw,
          accessIps: parsedAccessIps,
          accessDatetime: accessDt,
          accessIsp,
          accessCountry,
        });
      }
    }

    let g = entMap.get(cKey);
    if (!g) {
      g = {
        cluster_key: cKey,
        display_name: displayName,
        user_ids: new Set(),
        phones: new Set(),
        emails: new Set(),
        addresses: new Set(),
        access_ips: new Map(),
        letters: new Set(),
        cases: new Set(),
        insts: new Set(),
        accountNames: new Set(),
        event_count: 0,
        accounts: [],
      };
      entMap.set(cKey, g);
    }
    if (name && name.length > g.display_name.length) g.display_name = name;
    if (uid) g.user_ids.add(uid);
    if (phoneRaw) g.phones.add(phoneRaw);
    if (emailRaw) g.emails.add(emailRaw);
    if (addressRaw) g.addresses.add(addressRaw);
    const accessTargets = parsedAccessIps.length > 0 ? parsedAccessIps : accessIpRaw ? [accessIpRaw] : [];
    for (const aip of accessTargets) {
      let extra = g.access_ips.get(aip);
      if (!extra) {
        extra = { datetimes: new Set() };
        g.access_ips.set(aip, extra);
      }
      if (accessIsp && !extra.isp) extra.isp = accessIsp;
      if (accessCountry && !extra.country) extra.country = accessCountry;
      if (accessDt) extra.datetimes.add(accessDt);
    }
    if (r.letter_number) g.letters.add(String(r.letter_number));

    const tpos = splitTokens(r.tpo_code);
    const insts = splitTokens(r.inst_id);
    tpos.forEach((t) => g!.cases.add(t));
    insts.forEach((ins) => g!.insts.add(ins));
    if (r.account_name) g.accountNames.add(String(r.account_name));
    g.event_count += 1;

    if (g.accounts.length < 25) {
      g.accounts.push({
        account_name: String(r.account_name || ""),
        platform: String(r.platform || ""),
        tpo_code: tpos.join(" / "),
        inst_id: insts.join(" / "),
        ip: evIp,
        network: String(r.network || ""),
        local_time: String(r.local_time || ""),
        letter_number: String(r.letter_number || ""),
      });
    }
  }

  // Resolve ISP & Country for all Access IPs (2nd-tier IPs) in parallel
  const accessIpMap = await resolveAccessIpMap(pool, allAccessIps);

  // --- Assemble 1: Shared Exact Thai Subscriber IPs ---
  const ipGroupMap = new Map<
    string,
    {
      ip: string;
      network: string;
      owner: string;
      network_category: string;
      total_events: number;
      requested_events: number;
      entity_names: Set<string>;
      letters: Set<string>;
      cases: Set<string>;
      insts: Set<string>;
      first_seen: string;
      last_seen: string;
      accounts: SharedIpClusterItem["accounts"];
    }
  >();

  for (const r of sharedIpDetailRes[0]) {
    const ipStr = String(r.ip || "");
    if (!ipStr) continue;
    let g = ipGroupMap.get(ipStr);
    if (!g) {
      g = {
        ip: ipStr,
        network: String(r.network || ""),
        owner: String(r.owner || ""),
        network_category: String(r.network_category || ""),
        total_events: 0,
        requested_events: 0,
        entity_names: new Set(),
        letters: new Set(),
        cases: new Set(),
        insts: new Set(),
        first_seen: "",
        last_seen: "",
        accounts: [],
      };
      ipGroupMap.set(ipStr, g);
    }
    const evCnt = Number(r.ev_cnt || 0);
    g.total_events += evCnt;
    g.requested_events += Number(r.req_cnt || 0);

    String(r.entity_names || "")
      .split(" || ")
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((n) => g!.entity_names.add(n));
    splitTokens(r.letters).forEach((l) => g!.letters.add(l));

    const tpos = splitTokens(r.tpo_code);
    const insts = splitTokens(r.inst_id);
    tpos.forEach((t) => g!.cases.add(t));
    insts.forEach((ins) => g!.insts.add(ins));

    const fs = String(r.first_seen || "");
    const ls = String(r.last_seen || "");
    if (fs && (!g.first_seen || fs < g.first_seen)) g.first_seen = fs;
    if (ls && (!g.last_seen || ls > g.last_seen)) g.last_seen = ls;

    g.accounts.push({
      account_id: Number(r.account_id),
      account_name: String(r.account_name || ""),
      platform: String(r.platform || ""),
      tpo_code: tpos.join(" / "),
      inst_id: insts.join(" / "),
      scammer_case: String(r.scammer_case || ""),
      event_count: evCnt,
      first_seen: fs,
      last_seen: ls,
    });
  }

  const sharedIps: SharedIpClusterItem[] = Array.from(ipGroupMap.values())
    .map((g) => {
      const catMeta = resolveIpCategoryMeta({
        network_category: g.network_category,
        network: g.network,
        owner: g.owner,
        country: "Thailand",
      });
      g.accounts.sort((a, b) => b.event_count - a.event_count);
      const effectiveCases = g.cases.size > 0 ? g.cases.size : g.insts.size;
      const knownEntities = finalizeEntityList(entitiesByIp.get(g.ip), accessIpMap);
      return {
        ip: g.ip,
        network: g.network,
        isp_normalized: normalizeIspName(g.network, g.owner),
        network_category: catMeta.code,
        ip_category_short: catMeta.shortLabel,
        account_count: g.accounts.length,
        case_count: effectiveCases,
        total_events: g.total_events,
        requested_events: g.requested_events,
        known_entity_names: Array.from(g.entity_names),
        known_entities: knownEntities,
        letter_numbers: Array.from(g.letters),
        case_ids: Array.from(g.cases),
        inst_ids: Array.from(g.insts),
        first_seen: g.first_seen,
        last_seen: g.last_seen,
        accounts: g.accounts,
      };
    })
    .sort(
      (a, b) =>
        b.known_entities.length - a.known_entities.length ||
        b.known_entity_names.length - a.known_entity_names.length ||
        b.case_count - a.case_count ||
        b.account_count - a.account_count ||
        b.total_events - a.total_events
    );

  // --- Assemble 2: Shared IPv6 /64 Subnets ---
  const subMap = new Map<
    string,
    {
      pfxHex: string;
      subnet_prefix: string;
      sample_ip: string;
      distinct_ips: number;
      network: string;
      owner: string;
      network_category: string;
      total_events: number;
      requested_events: number;
      letters: Set<string>;
      cases: Set<string>;
      insts: Set<string>;
      accounts: SharedIpv6SubnetItem["accounts"];
    }
  >();

  for (const r of ipv6SubnetRes[0]) {
    const pfxBuf = Buffer.isBuffer(r.pfx8) ? r.pfx8 : Buffer.from(String(r.pfx8 || ""), "binary");
    const pfxHex = pfxBuf.toString("hex");
    if (!pfxHex) continue;
    let g = subMap.get(pfxHex);
    if (!g) {
      g = {
        pfxHex,
        subnet_prefix: formatIpv6Prefix64(pfxBuf),
        sample_ip: String(r.sample_ip || ""),
        distinct_ips: Number(r.distinct_ips || 0),
        network: String(r.network || ""),
        owner: String(r.owner || ""),
        network_category: String(r.network_category || ""),
        total_events: 0,
        requested_events: 0,
        letters: new Set(),
        cases: new Set(),
        insts: new Set(),
        accounts: [],
      };
      subMap.set(pfxHex, g);
    }
    const evCnt = Number(r.ev_cnt || 0);
    g.total_events += evCnt;
    g.requested_events += Number(r.req_cnt || 0);
    splitTokens(r.letters).forEach((l) => g!.letters.add(l));
    const tpos = splitTokens(r.tpo_code);
    const insts = splitTokens(r.inst_id);
    tpos.forEach((t) => g!.cases.add(t));
    insts.forEach((ins) => g!.insts.add(ins));

    g.accounts.push({
      account_name: String(r.account_name || ""),
      platform: String(r.platform || ""),
      tpo_code: tpos.join(" / "),
      inst_id: insts.join(" / "),
      event_count: evCnt,
    });
  }

  const sharedSubnets: SharedIpv6SubnetItem[] = Array.from(subMap.values())
    .map((g) => {
      const catMeta = resolveIpCategoryMeta({
        network_category: g.network_category,
        network: g.network,
        owner: g.owner,
        country: "Thailand",
      });
      g.accounts.sort((a, b) => b.event_count - a.event_count);
      const knownEntities = finalizeEntityList(entitiesByPfx64.get(g.pfxHex), accessIpMap);
      return {
        subnet_prefix: g.subnet_prefix,
        sample_ip: g.sample_ip,
        isp_normalized: normalizeIspName(g.network, g.owner),
        network_category: catMeta.code,
        ip_category_short: catMeta.shortLabel,
        distinct_ips_in_subnet: g.distinct_ips,
        account_count: g.accounts.length,
        case_count: g.cases.size > 0 ? g.cases.size : g.insts.size,
        total_events: g.total_events,
        requested_events: g.requested_events,
        letter_numbers: Array.from(g.letters),
        known_entities: knownEntities,
        case_ids: Array.from(g.cases),
        inst_ids: Array.from(g.insts),
        accounts: g.accounts,
      };
    })
    .sort(
      (a, b) =>
        b.known_entities.length - a.known_entities.length ||
        b.case_count - a.case_count ||
        b.account_count - a.account_count ||
        b.total_events - a.total_events
    );

  // --- Assemble 3: Subscriber / Entity Clusters ---
  const entities: EntityClusterItem[] = Array.from(entMap.values())
    .map((g) => {
      const accessDetails = buildAccessIpDetails(g.access_ips, accessIpMap);
      return {
        cluster_key: g.cluster_key,
        display_name: g.display_name,
        user_ids: Array.from(g.user_ids),
        phones: Array.from(g.phones),
        emails: Array.from(g.emails),
        addresses: Array.from(g.addresses),
        access_ips: accessDetails.map((a) => a.ip),
        access_ip_details: accessDetails,
        letter_numbers: Array.from(g.letters),
        account_count: g.accountNames.size,
        case_count: g.cases.size > 0 ? g.cases.size : g.insts.size,
        event_count: g.event_count,
        case_ids: Array.from(g.cases),
        inst_ids: Array.from(g.insts),
        accounts: g.accounts,
      };
    })
    .sort(
      (a, b) =>
        b.case_count - a.case_count ||
        b.account_count - a.account_count ||
        b.event_count - a.event_count
    );

  const payload: CachedCrossCasePayload = {
    expiresAt: now + 120_000,
    kpis: {
      shared_ips_total: sharedIps.length,
      cross_case_ips_total: sharedIps.filter((i) => i.case_count >= 2).length,
      shared_ipv6_subnets_total: sharedSubnets.length,
      identified_entities_total: entities.length,
      repeat_entities_total: entities.filter((e) => e.case_count >= 2 || e.account_count >= 2).length,
    },
    shared_ips: sharedIps,
    shared_ipv6_subnets: sharedSubnets,
    entities,
  };

  gCrossCache.__crossCaseGraphCache = payload;
  return payload;
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

    const refresh = req.nextUrl.searchParams.get("refresh") === "1";
    const data = await buildCrossCasePayload(refresh);

    return NextResponse.json({
      kpis: data.kpis,
      shared_ips: data.shared_ips,
      shared_ipv6_subnets: data.shared_ipv6_subnets,
      entities: data.entities,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ประมวลผลความเชื่อมโยงข้ามเคสไม่สำเร็จ" },
      { status: 500 }
    );
  }
}
