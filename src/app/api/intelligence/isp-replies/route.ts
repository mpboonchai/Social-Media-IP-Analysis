import { NextResponse } from "next/server";
import type mysql from "mysql2/promise";
import { getPool } from "@/db";
import { getSessionUser } from "@/lib/auth";
import { resolveIpCategoryMeta, type IpCategoryCode } from "@/lib/ip-category";
import { normalizeIspName, splitCaseIds } from "@/lib/isp-normalize";

export const dynamic = "force-dynamic";

export interface Hop2AccessItem {
  record_key: string;
  source_isp: string;
  source_is_datacenter: boolean;
  source_ip: string;
  source_port: number | null;
  source_local_time: string;
  letter_number: string;
  account: string;
  platform: string;
  tpo_code: string;
  entity_name: string;
  entity_representatives: string[];
  entity_user_id: string;
  entity_phone: string;
  entity_email: string;
  access_service: string;
  access_datetime_local: string;
  access_ip: string;
  access_remote_port: string;
  access_ip_country: string;
  access_network: string;
  access_isp: string;
  is_thai_hop2: boolean;
  next_action: "SUBPOENA_TH" | "MLAT_FOREIGN" | "REVIEW";
}

export interface SubLessorSummary {
  entity_key: string;
  entity_name: string;
  is_company: boolean;
  entity_representatives: string[];
  entity_user_id: string;
  entity_country: string;
  entity_address: string;
  entity_email: string;
  entity_phone: string;
  entity_payment: string;
  entity_account_no: string;
  raw_variants: string[];
  event_count: number;
  unique_ips: string[];
  letters: string[];
  cases: string[];
  accounts: string[];
  results: string[];
  access_hops: Hop2AccessItem[];
  has_thai_hop2: boolean;
  has_foreign_hop2: boolean;
  first_event_time: string;
  last_event_time: string;
}

export interface IspReplyProviderSummary {
  isp_name: string;
  category_code: IpCategoryCode;
  category_label: string;
  is_datacenter: boolean;
  reply_events: number;
  unique_ips: number;
  letter_count: number;
  case_count: number;
  account_count: number;
  identified_entities_count: number;
  hop2_count: number;
  hop2_thai_count: number;
  hop2_foreign_count: number;
  unidentified_events: number;
  sub_lessors: SubLessorSummary[];
}

function isThaiCountryText(raw: string): boolean {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return false;
  return (
    s === "th" ||
    s === "tha" ||
    s.includes("thailand") ||
    s.includes("ไทย") ||
    s.includes("กรุงเทพ")
  );
}

function isThaiIspHint(net: string, isp: string): boolean {
  const c = `${net} ${isp}`.toLowerCase();
  return /ais|awn|truemove|trueinternet|true\s*internet|truenet|dtac|trinet|3bb|tttbb|triple\s*t|\bnt\b|totnet|cat-bb|cat-idc|csloxinfo|\buih\b|symphony|\binet\b|readyidc|zcom|bangmod|nipa|proen|jastel/.test(
    c
  );
}

function detectIsCompany(name: string): boolean {
  return /(?:บริษัท|บมจ\.|บจก\.|ห้างหุ้นส่วน|หจก\.|\bco\.?,?\s*ltd\b|\bltd\.?\b|\binc\.?\b|\bcorp\.?\b|\bllc\b|\bpte\.?\b|\bplc\b|\bgroup\b|\bdatacenter\b|\bdata\s*center\b|\bnetwork\b|\bhosting\b|\bcloud\b|\btelecom\b|\btechnology\b|\bnoc\b)/i.test(
    name
  );
}

/**
 * Extracts individual representative / caretaker / director names acting on behalf of a company
 * from raw entity_name and result text (e.g. "ผู้ดูแล: คุณธนพัฒน์ ลิ้มอิ่ม, คุณนาวี ดุลยคง",
 * "ดำเนินการแทน: นายสมชาย ใจดี", "(นายสมชาย ใจดี)", "Contact: ...").
 */
function extractRepresentatives(rawName: string, resultStr: string, canonicalDisplay: string): string[] {
  const sources = [rawName, resultStr].filter((s) => s && s.trim());
  const out: string[] = [];
  const seen = new Set<string>();
  const canonicalLow = canonicalDisplay.toLowerCase();

  const trailingStopRe =
    /\s+(?:ip\s*address|ip\s*:|ip(?=\s+\d)|port\s*:|โทร\.?|โทรศัพท์|เบอร์โทร|เบอร์|มือถือ|tel\.?|e-?mail|อีเมล|tax\s*id|เลขประจำตัว|เลขบัตร|ที่อยู่|address|ตำแหน่ง|หมายเหตุ|วันที่)(?:[\s:.\-]|$).*$/i;

  const addPerson = (rawToken: string) => {
    const cleaned = rawToken
      .replace(trailingStopRe, "")
      .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b.*$/, "")
      .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}.*$/, "")
      .replace(/^[\s:;\-–—•()\[\]]+|[\s:;\-–—•()\[\]]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();

    if (!cleaned || cleaned.length < 3 || cleaned.length > 80) return;
    if (/^\d+$/.test(cleaned)) return;
    if (cleaned.toLowerCase() === canonicalLow) return;
    if (detectIsCompany(cleaned)) return;

    const key = cleaned.toLowerCase().replace(/\s+/g, "");
    if (seen.has(key)) return;
    seen.add(key);
    out.push(cleaned);
  };

  for (const src of sources) {
    const text = src.replace(/\s+/g, " ").trim();

    // Pattern 1: Explicit Thai/English representative labels
    const labelRegex =
      /(?:ชื่อผู้ดูแล|ผู้ดูแลระบบ|ผู้ดูแล|ผู้ดำเนินการแทน|ดำเนินการแทน|ผู้ติดต่อ|ผู้ประสานงาน|ผู้รับมอบอำนาจ|ตัวแทน|กรรมการผู้มีอำนาจ|กรรมการ|ผู้มีอำนาจลงนาม|contact\s*person|representative|coordinator|director|attn)\s*[:\-–]\s*([^;\n|]+)/gi;
    let m: RegExpExecArray | null;
    while ((m = labelRegex.exec(text)) !== null) {
      const chunk = m[1].replace(trailingStopRe, "").trim();
      for (const part of chunk.split(/\s*(?:,|\/|\s+และ\s+|\s+&\s+)\s*/)) {
        addPerson(part);
      }
    }

    // Pattern 2: "โดย นาย/นาง/นางสาว/น.ส./คุณ ..."
    const byPersonRegex =
      /(?:โดย|ผ่าน|แทนโดย)\s+((?:นาย|นางสาว|นาง|น\.ส\.|คุณ|Mr\.|Ms\.|Mrs\.)\s*[^\s,;()|]+(?:\s+[^\s,;()|]+){0,2})/gi;
    while ((m = byPersonRegex.exec(text)) !== null) {
      addPerson(m[1]);
    }

    // Pattern 3: Parenthetical person name e.g. "(นายสมชาย ใจดี)" or "(คุณธนพัฒน์ ลิ้มอิ่ม)"
    const parenPersonRegex =
      /\(\s*((?:นาย|นางสาว|นาง|น\.ส\.|คุณ|Mr\.|Ms\.|Mrs\.)\s*[^()]+)\s*\)/gi;
    while ((m = parenPersonRegex.exec(text)) !== null) {
      for (const part of m[1].split(/\s*(?:,|\/|\s+และ\s+)\s*/)) {
        addPerson(part);
      }
    }
  }

  return out;
}

/**
 * Extracts a clean canonical entity / sub-lessor name so rows with extra labels
 * (e.g. "ชื่อผู้ขอใช้บริการ:", "ผู้ดูแล:", "IP:", "(Office) TaxID: ...", "Email: ...")
 * merge into the same company/person card without losing any raw details.
 */
function extractCanonicalEntityInfo(rawName: string): {
  display: string;
  key: string;
  inlineEmail: string;
  inlineTaxId: string;
} {
  const original = String(rawName || "").replace(/\s+/g, " ").trim();
  if (!original) return { display: "", key: "", inlineEmail: "", inlineTaxId: "" };

  const emailMatch = original.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const inlineEmail = emailMatch ? emailMatch[0] : "";
  const taxMatch = original.match(/(?:tax\s*id|เลขประจำตัวผู้เสียภาษี)\s*[:#]?\s*([0-9A-Za-z-]+)/i);
  const inlineTaxId = taxMatch ? taxMatch[1] : "";

  // 1. Strip common leading Thai/English field labels
  let s = original.replace(
    /^(?:ชื่อผู้ขอใช้บริการ|ชื่อผู้จดทะเบียน|ชื่อผู้ใช้บริการ|ผู้ขอใช้บริการ|ผู้จดทะเบียน|ผู้เช่าช่วง|ชื่อ-สกุล|ชื่อ|ลูกค้า|customer|subscriber|entity|name)\s*[:\-–]\s*/i,
    ""
  );

  // 2. If it contains a Thai legal entity name ("บริษัท ... จำกัด (มหาชน)?" / "บจก." / "หจก." / "ห้างหุ้นส่วนจำกัด ..."),
  // keep strictly the core legal entity name (strips trailing business descriptions, ผู้ดูแล, IP, etc.)
  const thaiCoMatch = s.match(
    /(?:บริษัท\s+.+?\s+จำกัด(?:\s*\(มหาชน\))?|บมจ\.\s*.+?(?=\s+(?:ผู้ดูแล|ชื่อผู้ดูแล|ผู้ดำเนินการแทน|ดำเนินการแทน|ที่อยู่|โทร|email|อีเมล|tax|ip\s*:)|$)|บจก\.\s*.+?(?=\s+(?:ผู้ดูแล|ชื่อผู้ดูแล|ผู้ดำเนินการแทน|ดำเนินการแทน|ที่อยู่|โทร|email|อีเมล|tax|ip\s*:)|$)|ห้างหุ้นส่วนจำกัด\s+.+?(?=\s+(?:ผู้ดูแล|ชื่อผู้ดูแล|ผู้ดำเนินการแทน|ดำเนินการแทน|ที่อยู่|โทร|email|อีเมล|tax|ip\s*:)|$)|หจก\.\s*.+?(?=\s+(?:ผู้ดูแล|ชื่อผู้ดูแล|ผู้ดำเนินการแทน|ดำเนินการแทน|ที่อยู่|โทร|email|อีเมล|tax|ip\s*:)|$))/i
  );
  if (thaiCoMatch) {
    s = thaiCoMatch[0].trim();
  } else {
    // 3. Otherwise cut off trailing inline metadata annotations
    s = s
      .replace(
        /\s+(?:ชื่อผู้ดูแล|ผู้ดูแล|ผู้ดำเนินการแทน|ดำเนินการแทน|ติดต่อ|ผู้ติดต่อ|โทร\.?|โทรศัพท์|เบอร์โทร|เบอร์|มือถือ|e-?mail|อีเมล|tax\s*id|เลขประจำตัวผู้เสียภาษี|เลขบัตร|ที่อยู่|address|ตำแหน่ง|ip\s*address|ip\s*:)\b.*$/i,
        ""
      )
      .replace(/\s*\(\s*(?:office|head\s*office|branch|hq|สำนักงานใหญ่|สาขา[^)]*)\s*\)\s*/gi, " ")
      .replace(/[\s,;:|\-\/]+$/, "")
      .trim();
  }

  const display = s || original;
  const key = display
    .toLowerCase()
    .replace(/[\s.,;:'"()\[\]{}\/\\\-_]+/g, "")
    .trim();

  return { display, key: key || original.toLowerCase(), inlineEmail, inlineTaxId };
}

function mergeDistinctField(current: string, incoming: string): string {
  const inc = String(incoming || "").trim();
  if (!inc) return current;
  if (!current) return inc;
  const parts = current.split(/\s+\/\s+/).map((p) => p.trim());
  if (parts.some((p) => p.toLowerCase() === inc.toLowerCase())) return current;
  return [...parts, inc].slice(0, 5).join(" / ");
}

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const pool = getPool();

  const [rows] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT
       LOWER(HEX(e.record_key)) AS record_key,
       e.platform,
       e.event_type,
       DATE_FORMAT(e.event_local, '%Y-%m-%d %H:%i:%s') AS local_time,
       INET6_NTOA(e.ip_bin) AS ip,
       e.port,
       e.ip_type,
       e.tpo_code,
       e.inst_id,
       e.scammer_case,
       e.no_ip_data,
       sa.account_name AS account,
       COALESCE(r.country, '') AS country,
       COALESCE(r.network_name, '') AS network,
       COALESCE(r.owner_name, '') AS owner,
       COALESCE(r.network_category, '') AS network_category,
       COALESCE(t.replied, 0) AS replied,
       COALESCE(t.received, 0) AS received,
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
       COALESCE(t.access_isp, '') AS access_isp
     FROM ip_request_tracking t
     JOIN ip_events e ON e.id = t.ip_event_id
     JOIN social_accounts sa ON sa.id = e.account_id
     LEFT JOIN rdap_networks r ON r.id = e.rdap_network_id
     WHERE t.replied = 1
        OR t.received = 1
        OR TRIM(COALESCE(t.entity_name, '')) <> ''
        OR TRIM(COALESCE(t.entity_user_id, '')) <> ''
        OR TRIM(COALESCE(t.entity_phone, '')) <> ''
        OR TRIM(COALESCE(t.entity_email, '')) <> ''
        OR TRIM(COALESCE(t.entity_address, '')) <> ''
        OR TRIM(COALESCE(t.entity_payment, '')) <> ''
        OR TRIM(COALESCE(t.entity_account_no, '')) <> ''
        OR TRIM(COALESCE(t.access_ip, '')) <> ''
     ORDER BY e.event_local DESC`
  );

  type ProviderAcc = {
    isp_name: string;
    category_code: IpCategoryCode;
    category_label: string;
    is_datacenter: boolean;
    reply_events: number;
    ips: Set<string>;
    letters: Set<string>;
    cases: Set<string>;
    accounts: Set<string>;
    hop2_count: number;
    hop2_thai_count: number;
    hop2_foreign_count: number;
    unidentified_events: number;
    entities: Map<
      string,
      {
        entity_key: string;
        entity_name: string;
        is_company: boolean;
        representatives: Set<string>;
        entity_user_id: string;
        entity_country: string;
        entity_address: string;
        entity_email: string;
        entity_phone: string;
        entity_payment: string;
        entity_account_no: string;
        raw_variants: Set<string>;
        event_count: number;
        ips: Set<string>;
        letters: Set<string>;
        cases: Set<string>;
        accounts: Set<string>;
        results: Set<string>;
        access_hops: Hop2AccessItem[];
        hop_dedup: Set<string>;
        has_thai_hop2: boolean;
        has_foreign_hop2: boolean;
        first_event_time: string;
        last_event_time: string;
      }
    >;
  };

  const providerMap = new Map<string, ProviderAcc>();
  const globalIps = new Set<string>();
  const globalCases = new Set<string>();
  const globalAccounts = new Set<string>();
  const globalEntities = new Set<string>();
  const hop2Followups: Hop2AccessItem[] = [];
  let totalDcEvents = 0;
  let totalHop2Thai = 0;
  let totalHop2Foreign = 0;

  for (const r of rows) {
    const ispName = normalizeIspName(r.network, r.owner) || "ไม่ระบุผู้ให้บริการ";
    const catMeta = resolveIpCategoryMeta({
      network_category: r.network_category,
      no_ip_data: r.no_ip_data,
      country: r.country,
      network: r.network,
      owner: r.owner,
      ip_type: r.ip_type,
    });
    const isDc = catMeta.code === "IDC_CLOUD_VPN";
    if (isDc) totalDcEvents += 1;

    let prov = providerMap.get(ispName);
    if (!prov) {
      prov = {
        isp_name: ispName,
        category_code: catMeta.code,
        category_label: catMeta.shortLabel,
        is_datacenter: isDc,
        reply_events: 0,
        ips: new Set(),
        letters: new Set(),
        cases: new Set(),
        accounts: new Set(),
        hop2_count: 0,
        hop2_thai_count: 0,
        hop2_foreign_count: 0,
        unidentified_events: 0,
        entities: new Map(),
      };
      providerMap.set(ispName, prov);
    } else if (isDc) {
      prov.is_datacenter = true;
      prov.category_code = catMeta.code;
      prov.category_label = catMeta.shortLabel;
    }

    prov.reply_events += 1;
    const ipStr = String(r.ip || "").trim();
    if (ipStr) {
      prov.ips.add(ipStr);
      globalIps.add(ipStr);
    }
    const letterNo = String(r.letter_number || "").trim();
    if (letterNo) prov.letters.add(letterNo);
    const accStr = String(r.account || "").trim();
    if (accStr) {
      prov.accounts.add(accStr);
      globalAccounts.add(accStr);
    }
    const caseIds = splitCaseIds(r.tpo_code || r.inst_id);
    for (const cid of caseIds) {
      prov.cases.add(cid);
      globalCases.add(cid);
    }

    const entityName = String(r.entity_name || "").trim();
    const entityUserId = String(r.entity_user_id || "").trim();
    const entityPhone = String(r.entity_phone || "").trim();
    const entityEmail = String(r.entity_email || "").trim();
    const entityAddress = String(r.entity_address || "").trim();
    const entityCountry = String(r.entity_country || "").trim();
    const entityPayment = String(r.entity_payment || "").trim();
    const entityAccountNo = String(r.entity_account_no || "").trim();
    const accessIp = String(r.access_ip || "").trim();
    const resultStr = String(r.result || "").trim();
    const localTime = String(r.local_time || "");

    const hasIdentity = Boolean(
      entityName ||
        entityUserId ||
        entityPhone ||
        entityEmail ||
        entityAddress ||
        entityPayment ||
        entityAccountNo
    );

    if (!hasIdentity && !accessIp) {
      prov.unidentified_events += 1;
    }

    const canonical = extractCanonicalEntityInfo(entityName);
    const effectiveEmail = entityEmail || canonical.inlineEmail;
    const effectiveUserId = entityUserId || canonical.inlineTaxId;
    const displayName = canonical.display || entityName || "(ยังไม่ได้ระบุชื่อผู้ใช้/ผู้เช่าช่วง)";
    const repsFound = extractRepresentatives(entityName, resultStr, displayName);
    const entityKey =
      canonical.key ||
      (effectiveUserId || entityPhone || effectiveEmail || entityAccountNo || "(ยังไม่ได้ระบุชื่อผู้ใช้)")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();

    if (hasIdentity) {
      globalEntities.add(`${ispName}::${entityKey}`);
    }

    let ent = prov.entities.get(entityKey);
    if (!ent) {
      ent = {
        entity_key: entityKey,
        entity_name: displayName,
        is_company: detectIsCompany(displayName),
        representatives: new Set(repsFound),
        entity_user_id: effectiveUserId,
        entity_country: entityCountry,
        entity_address: entityAddress,
        entity_email: effectiveEmail,
        entity_phone: entityPhone,
        entity_payment: entityPayment,
        entity_account_no: entityAccountNo,
        raw_variants: new Set(entityName && entityName !== canonical.display ? [entityName] : []),
        event_count: 0,
        ips: new Set(),
        letters: new Set(),
        cases: new Set(),
        accounts: new Set(),
        results: new Set(),
        access_hops: [],
        hop_dedup: new Set(),
        has_thai_hop2: false,
        has_foreign_hop2: false,
        first_event_time: "",
        last_event_time: "",
      };
      prov.entities.set(entityKey, ent);
    } else {
      ent.entity_user_id = mergeDistinctField(ent.entity_user_id, effectiveUserId);
      ent.entity_country = mergeDistinctField(ent.entity_country, entityCountry);
      ent.entity_address = mergeDistinctField(ent.entity_address, entityAddress);
      ent.entity_email = mergeDistinctField(ent.entity_email, effectiveEmail);
      ent.entity_phone = mergeDistinctField(ent.entity_phone, entityPhone);
      ent.entity_payment = mergeDistinctField(ent.entity_payment, entityPayment);
      ent.entity_account_no = mergeDistinctField(ent.entity_account_no, entityAccountNo);
      for (const rep of repsFound) ent.representatives.add(rep);
      if (entityName && entityName !== ent.entity_name) {
        ent.raw_variants.add(entityName);
      }
    }

    ent.event_count += 1;
    if (ipStr) ent.ips.add(ipStr);
    if (letterNo) ent.letters.add(letterNo);
    if (accStr) ent.accounts.add(accStr);
    if (resultStr) ent.results.add(resultStr);
    for (const cid of caseIds) ent.cases.add(cid);
    if (localTime) {
      if (!ent.first_event_time || localTime < ent.first_event_time) ent.first_event_time = localTime;
      if (!ent.last_event_time || localTime > ent.last_event_time) ent.last_event_time = localTime;
    }

    if (accessIp) {
      const accCountry = String(r.access_ip_country || "").trim();
      const accNet = String(r.access_network || "").trim();
      const accIsp = String(r.access_isp || "").trim();
      const accPort = String(r.access_remote_port || "").trim();
      const accDt = String(r.access_datetime_local || "").trim();
      const accService = String(r.access_service || "").trim();

      const isThaiHop = isThaiCountryText(accCountry) || isThaiIspHint(accNet, accIsp);
      const nextAction: Hop2AccessItem["next_action"] = isThaiHop
        ? "SUBPOENA_TH"
        : accCountry
        ? "MLAT_FOREIGN"
        : "REVIEW";

      const hopItem: Hop2AccessItem = {
        record_key: String(r.record_key || ""),
        source_isp: ispName,
        source_is_datacenter: isDc,
        source_ip: ipStr,
        source_port: r.port !== null && r.port !== undefined ? Number(r.port) : null,
        source_local_time: localTime,
        letter_number: letterNo,
        account: accStr,
        platform: String(r.platform || ""),
        tpo_code: String(r.tpo_code || r.inst_id || ""),
        entity_name: ent.entity_name || "(ไม่ระบุชื่อผู้เช่าช่วง)",
        entity_representatives: Array.from(ent.representatives),
        entity_user_id: ent.entity_user_id,
        entity_phone: ent.entity_phone,
        entity_email: ent.entity_email,
        access_service: accService,
        access_datetime_local: accDt,
        access_ip: accessIp,
        access_remote_port: accPort,
        access_ip_country: accCountry,
        access_network: accNet,
        access_isp: accIsp,
        is_thai_hop2: isThaiHop,
        next_action: nextAction,
      };

      prov.hop2_count += 1;
      if (isThaiHop) {
        prov.hop2_thai_count += 1;
        totalHop2Thai += 1;
        ent.has_thai_hop2 = true;
      } else {
        prov.hop2_foreign_count += 1;
        totalHop2Foreign += 1;
        ent.has_foreign_hop2 = true;
      }

      const hopKey = `${accessIp}|${accPort}|${accDt}|${ipStr}`;
      if (!ent.hop_dedup.has(hopKey)) {
        ent.hop_dedup.add(hopKey);
        ent.access_hops.push(hopItem);
        hop2Followups.push(hopItem);
      }
    }
  }

  const providers: IspReplyProviderSummary[] = Array.from(providerMap.values())
    .map((p) => {
      const subLessors: SubLessorSummary[] = Array.from(p.entities.values())
        .map((e) => {
          const repsArr = Array.from(e.representatives);
          // Backfill full merged representatives onto each hop item of this entity
          for (const h of e.access_hops) {
            if (repsArr.length > h.entity_representatives.length) {
              h.entity_representatives = repsArr;
            }
          }
          return {
            entity_key: e.entity_key,
            entity_name: e.entity_name,
            is_company: e.is_company,
            entity_representatives: repsArr,
            entity_user_id: e.entity_user_id,
            entity_country: e.entity_country,
            entity_address: e.entity_address,
            entity_email: e.entity_email,
            entity_phone: e.entity_phone,
            entity_payment: e.entity_payment,
            entity_account_no: e.entity_account_no,
            raw_variants: Array.from(e.raw_variants),
            event_count: e.event_count,
            unique_ips: Array.from(e.ips),
            letters: Array.from(e.letters),
            cases: Array.from(e.cases),
            accounts: Array.from(e.accounts),
            results: Array.from(e.results),
            access_hops: e.access_hops.sort((a, b) =>
              (b.access_datetime_local || b.source_local_time).localeCompare(
                a.access_datetime_local || a.source_local_time
              )
            ),
            has_thai_hop2: e.has_thai_hop2,
            has_foreign_hop2: e.has_foreign_hop2,
            first_event_time: e.first_event_time,
            last_event_time: e.last_event_time,
          };
        })
        .sort(
          (a, b) =>
            (b.has_thai_hop2 ? 1 : 0) - (a.has_thai_hop2 ? 1 : 0) ||
            b.access_hops.length - a.access_hops.length ||
            b.event_count - a.event_count
        );

      return {
        isp_name: p.isp_name,
        category_code: p.category_code,
        category_label: p.category_label,
        is_datacenter: p.is_datacenter,
        reply_events: p.reply_events,
        unique_ips: p.ips.size,
        letter_count: p.letters.size,
        case_count: p.cases.size,
        account_count: p.accounts.size,
        identified_entities_count: subLessors.filter(
          (s) => s.entity_key !== "(ยังไม่ได้ระบุชื่อผู้ใช้)"
        ).length,
        hop2_count: p.hop2_count,
        hop2_thai_count: p.hop2_thai_count,
        hop2_foreign_count: p.hop2_foreign_count,
        unidentified_events: p.unidentified_events,
        sub_lessors: subLessors,
      };
    })
    .sort(
      (a, b) =>
        (b.is_datacenter ? 1 : 0) - (a.is_datacenter ? 1 : 0) ||
        b.hop2_count - a.hop2_count ||
        b.reply_events - a.reply_events
    );

  hop2Followups.sort(
    (a, b) =>
      (b.is_thai_hop2 ? 1 : 0) - (a.is_thai_hop2 ? 1 : 0) ||
      (b.access_datetime_local || b.source_local_time).localeCompare(
        a.access_datetime_local || a.source_local_time
      )
  );

  return NextResponse.json({
    kpis: {
      total_providers: providers.length,
      datacenter_providers: providers.filter((p) => p.is_datacenter).length,
      total_reply_events: rows.length,
      total_dc_events: totalDcEvents,
      unique_ips: globalIps.size,
      total_identified_entities: globalEntities.size,
      total_cases: globalCases.size,
      total_accounts: globalAccounts.size,
      total_hop2_records: hop2Followups.length,
      total_hop2_thai: totalHop2Thai,
      total_hop2_foreign: totalHop2Foreign,
    },
    providers,
    hop2_followups: hop2Followups,
  });
}
