import type { GraphEdge, GraphNode, GraphNodeType } from "@/components/LinkChartCanvas";

export interface PositionedGraphNode extends GraphNode {
  x: number;
  y: number;
}

export interface I2AnxExportOptions {
  nodes: PositionedGraphNode[];
  edges: GraphEdge[];
  scope: string;
  scopeTitle: string;
  searchFilter?: string;
}

/**
 * Strip illegal XML 1.0 control chars and escape XML special characters.
 */
function xmlEsc(v: unknown): string {
  return String(v ?? "")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Convert #RRGGBB hex string to Windows OLE_COLOR (BGR decimal integer) used by i2 Analyst's Notebook.
 */
function hexToOleColor(hex: string): number {
  const clean = hex.replace("#", "").trim();
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return r + g * 256 + b * 65536;
}

/**
 * Normalize a timestamp string into i2 ANX ISO DateTime (YYYY-MM-DDTHH:mm:ss) if parseable.
 */
function toAnxIsoDateTime(raw?: string | null): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;
  // Already YYYY-MM-DD HH:mm:ss or YYYY-MM-DDTHH:mm:ss
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[T\s](\d{2}:\d{2}:\d{2})/);
  if (m) return `${m[1]}T${m[2]}`;
  const mDate = s.match(/^(\d{4}-\d{2}-\d{2})$/);
  if (mDate) return `${mDate[1]}T00:00:00`;
  // DD/MM/YYYY HH:mm:ss (Christian or Buddhist era)
  const mDmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (mDmy) {
    let year = Number(mDmy[3]);
    if (year > 2400) year -= 543;
    const mm = mDmy[2].padStart(2, "0");
    const dd = mDmy[1].padStart(2, "0");
    const hh = (mDmy[4] || "00").padStart(2, "0");
    const mi = (mDmy[5] || "00").padStart(2, "0");
    const ss = (mDmy[6] || "00").padStart(2, "0");
    return `${year}-${mm}-${dd}T${hh}:${mi}:${ss}`;
  }
  return null;
}

function isOrganizationName(label: string): boolean {
  return /(บริษัท|บจก\.|บมจ\.|หจก\.|ห้างหุ้นส่วน|จำกัด|องค์กร|มูลนิธิ|สมาคม|ศูนย์|กอง|สำนักงาน|co\.,?\s*ltd|ltd\.?|inc\.?|corp\.?|llc|group|network|hosting|cloud|server|idc|data\s*center|telecom|digital|tech|noc\b)/i.test(
    label
  );
}

interface EntityTypeMeta {
  entityType: string;
  iconFile: string;
  colorHex: string;
  identityPrefix: string;
}

function getEntityTypeMeta(node: GraphNode): EntityTypeMeta {
  switch (node.type) {
    case "case":
      return {
        entityType: "Case",
        iconFile: "Document",
        colorHex: "#e11d48",
        identityPrefix: "CASE",
      };
    case "account":
      return {
        entityType: "Social Account",
        iconFile: "Account",
        colorHex: "#d97706",
        identityPrefix: "ACC",
      };
    case "ip":
      return {
        entityType: "IP Address",
        iconFile: "Computer",
        colorHex: "#0284c7",
        identityPrefix: "IP",
      };
    case "subnet":
      return {
        entityType: "IPv6 Router",
        iconFile: "Router",
        colorHex: "#0891b2",
        identityPrefix: "SUBNET",
      };
    case "entity":
      if (isOrganizationName(node.label)) {
        return {
          entityType: "Organization",
          iconFile: "Organization",
          colorHex: "#059669",
          identityPrefix: "ORG",
        };
      }
      return {
        entityType: "Person",
        iconFile: "Person",
        colorHex: "#059669",
        identityPrefix: "PERSON",
      };
    case "access_ip":
      return {
        entityType: "Access IP (Hop-2)",
        iconFile: "Server",
        colorHex: "#7c3aed",
        identityPrefix: "HOP2",
      };
  }
}

interface LinkTypeMeta {
  name: string;
  colorHex: string;
  strength: "Confirmed" | "Unconfirmed";
  defaultLabel: string;
}

const LINK_TYPE_MAP: Record<GraphEdge["kind"], LinkTypeMeta> = {
  case_account: {
    name: "Case - Account",
    colorHex: "#e11d48",
    strength: "Confirmed",
    defaultLabel: "รับแจ้งคดี",
  },
  account_ip: {
    name: "Account - IP",
    colorHex: "#0284c7",
    strength: "Confirmed",
    defaultLabel: "ใช้งาน IP",
  },
  ip_entity: {
    name: "IP - Subscriber",
    colorHex: "#059669",
    strength: "Confirmed",
    defaultLabel: "จดทะเบียนโดย",
  },
  account_entity: {
    name: "Account - Subscriber",
    colorHex: "#10b981",
    strength: "Unconfirmed",
    defaultLabel: "เชื่อมโยงตัวตน",
  },
  entity_access: {
    name: "Subscriber - Access IP",
    colorHex: "#7c3aed",
    strength: "Unconfirmed",
    defaultLabel: "เข้าใช้งานผ่าน (Access IP)",
  },
};

const ENTITY_TYPE_DEFS: Array<{ name: string; iconFile: string; colorHex: string }> = [
  { name: "Case", iconFile: "Document", colorHex: "#e11d48" },
  { name: "Social Account", iconFile: "Account", colorHex: "#d97706" },
  { name: "IP Address", iconFile: "Computer", colorHex: "#0284c7" },
  { name: "IPv6 Router", iconFile: "Router", colorHex: "#0891b2" },
  { name: "Person", iconFile: "Person", colorHex: "#059669" },
  { name: "Organization", iconFile: "Organization", colorHex: "#059669" },
  { name: "Access IP (Hop-2)", iconFile: "Server", colorHex: "#7c3aed" },
];

const ATTRIBUTE_CLASS_DEFS: Array<{ name: string; type: "attText" | "attNumber" }> = [
  { name: "Node Category", type: "attText" },
  { name: "Case ID", type: "attText" },
  { name: "Platform", type: "attText" },
  { name: "IP Address", type: "attText" },
  { name: "ISP / Network", type: "attText" },
  { name: "Country", type: "attText" },
  { name: "Phone Number", type: "attText" },
  { name: "Email", type: "attText" },
  { name: "User ID", type: "attText" },
  { name: "Address", type: "attText" },
  { name: "Subpoena Letter No.", type: "attText" },
  { name: "Event Count", type: "attNumber" },
  { name: "Case Count", type: "attNumber" },
  { name: "Account Count", type: "attNumber" },
  { name: "Link Type", type: "attText" },
];

const NODE_CATEGORY_TH: Record<GraphNodeType, string> = {
  case: "คดี (Case ID)",
  account: "เพจ / บัญชีโซเชียล",
  ip: "หมายเลข IP ชั้นที่ 1",
  subnet: "เราเตอร์ IPv6 /64",
  entity: "ผู้จดทะเบียน / ผู้เช่าช่วง (ISP)",
  access_ip: "Access IP ชั้นที่ 2",
};

function buildNodeAttributes(node: GraphNode): Array<{ name: string; value: string }> {
  const attrs: Array<{ name: string; value: string }> = [
    { name: "Node Category", value: NODE_CATEGORY_TH[node.type] },
  ];
  const m = node.meta || {};
  if (m.caseId) attrs.push({ name: "Case ID", value: m.caseId });
  if (m.platform) attrs.push({ name: "Platform", value: m.platform });
  if (m.ip) attrs.push({ name: "IP Address", value: m.ip });
  if (m.isp) attrs.push({ name: "ISP / Network", value: m.isp });
  if (m.country) attrs.push({ name: "Country", value: m.country });
  if (m.phones && m.phones.length > 0) attrs.push({ name: "Phone Number", value: m.phones.join(", ") });
  if (m.emails && m.emails.length > 0) attrs.push({ name: "Email", value: m.emails.join(", ") });
  if (m.userIds && m.userIds.length > 0) attrs.push({ name: "User ID", value: m.userIds.join(", ") });
  if (m.addresses && m.addresses.length > 0) attrs.push({ name: "Address", value: m.addresses.join(" | ") });
  if (m.letterNumbers && m.letterNumbers.length > 0) {
    attrs.push({ name: "Subpoena Letter No.", value: m.letterNumbers.join(", ") });
  }
  if (typeof m.eventCount === "number" && m.eventCount > 0) {
    attrs.push({ name: "Event Count", value: String(m.eventCount) });
  }
  if (typeof m.caseCount === "number" && m.caseCount > 0) {
    attrs.push({ name: "Case Count", value: String(m.caseCount) });
  }
  if (typeof m.accountCount === "number" && m.accountCount > 0) {
    attrs.push({ name: "Account Count", value: String(m.accountCount) });
  }
  return attrs;
}

function buildNodeSummaryCardText(node: GraphNode, scopeTitle: string): string {
  const m = node.meta || {};
  const lines: string[] = [
    `ประเภท: ${NODE_CATEGORY_TH[node.type]}`,
    `รายการ: ${node.label}`,
  ];
  if (node.sublabel) lines.push(`รายละเอียดย่อ: ${node.sublabel}`);
  if (m.caseId) lines.push(`เลขคดี (Case ID): ${m.caseId}`);
  if (m.platform) lines.push(`แพลตฟอร์ม: ${m.platform}`);
  if (m.ip) lines.push(`หมายเลข IP: ${m.ip}`);
  if (m.isp) lines.push(`ผู้ให้บริการ (ISP / Network): ${m.isp}`);
  if (m.country) lines.push(`ประเทศ: ${m.country}`);
  if (m.phones && m.phones.length > 0) lines.push(`เบอร์โทรศัพท์: ${m.phones.join(", ")}`);
  if (m.emails && m.emails.length > 0) lines.push(`อีเมล: ${m.emails.join(", ")}`);
  if (m.userIds && m.userIds.length > 0) lines.push(`User ID / รหัสสมาชิก: ${m.userIds.join(", ")}`);
  if (m.addresses && m.addresses.length > 0) lines.push(`ที่อยู่: ${m.addresses.join(" | ")}`);
  if (m.letterNumbers && m.letterNumbers.length > 0) {
    lines.push(`เลขหนังสือหมายเรียก: ${m.letterNumbers.join(", ")}`);
  }
  const counts: string[] = [];
  if (m.caseCount) counts.push(`${m.caseCount} คดี`);
  if (m.accountCount) counts.push(`${m.accountCount} บัญชี`);
  if (m.eventCount) counts.push(`${m.eventCount} เหตุการณ์`);
  if (counts.length > 0) lines.push(`สถิติความเชื่อมโยง: ${counts.join(" · ")}`);
  lines.push(`ชุดข้อมูล: ${scopeTitle}`);
  return lines.join("\n");
}

/**
 * Build an IBM i2 Analyst's Notebook Exchange (.anx) XML document
 * with full Entity, Link, Attribute, and Card definitions.
 */
export function buildI2AnxXml(options: I2AnxExportOptions): string {
  const { nodes, edges, scopeTitle, searchFilter } = options;
  const sourceType = "Social Media IP Analysis (กก.2 บก.ปอท.)";
  const exportedAtIso = new Date().toISOString().slice(0, 19);

  // Normalize coordinates so top-left starts near (120, 120) with comfortable i2 spacing
  const minX = nodes.length > 0 ? Math.min(...nodes.map((n) => n.x)) : 0;
  const minY = nodes.length > 0 ? Math.min(...nodes.map((n) => n.y)) : 0;
  const scaleX = 1.25;
  const scaleY = 1.35;

  // Map internal node.id -> clean XML-safe EntityId
  const nodeIdMap = new Map<string, string>();
  nodes.forEach((n, idx) => {
    nodeIdMap.set(n.id, `ENT_${idx + 1}`);
  });

  const parts: string[] = [];
  parts.push(`<?xml version="1.0" encoding="utf-8"?>`);
  parts.push(`<Chart IdReferenceLinking="false" Rigorous="false">`);

  // 1. AttributeClassCollection
  parts.push(`  <AttributeClassCollection>`);
  for (const attr of ATTRIBUTE_CLASS_DEFS) {
    parts.push(
      `    <AttributeClass Name="${xmlEsc(attr.name)}" Type="${attr.type}" Visible="false" ShowName="true" ShowValue="true" />`
    );
  }
  parts.push(`  </AttributeClassCollection>`);

  // 2. EntityTypeCollection
  parts.push(`  <EntityTypeCollection>`);
  for (const et of ENTITY_TYPE_DEFS) {
    parts.push(
      `    <EntityType Name="${xmlEsc(et.name)}" IconFile="${xmlEsc(et.iconFile)}" Colour="${hexToOleColor(et.colorHex)}" />`
    );
  }
  parts.push(`  </EntityTypeCollection>`);

  // 3. LinkTypeCollection
  parts.push(`  <LinkTypeCollection>`);
  for (const lt of Object.values(LINK_TYPE_MAP)) {
    parts.push(
      `    <LinkType Name="${xmlEsc(lt.name)}" Colour="${hexToOleColor(lt.colorHex)}" />`
    );
  }
  parts.push(`  </LinkTypeCollection>`);

  // 4. ChartItemCollection (Entities + Links)
  parts.push(`  <ChartItemCollection>`);

  // 4a. Entities
  for (const node of nodes) {
    const entityId = nodeIdMap.get(node.id)!;
    const typeMeta = getEntityTypeMeta(node);
    const x = Math.round((node.x - minX) * scaleX + 120);
    const y = Math.round((node.y - minY) * scaleY + 120);
    const displayLabel = node.sublabel ? `${node.label}\n${node.sublabel}` : node.label;
    const identity = `${typeMeta.identityPrefix}:${node.label}`;
    const firstDt = toAnxIsoDateTime(node.meta?.datetimes?.[0]);
    const dateAttrs = firstDt
      ? ` DateTime="${xmlEsc(firstDt)}" DateSet="true" TimeSet="true"`
      : "";
    const summaryText = buildNodeSummaryCardText(node, scopeTitle);
    const sourceRef =
      node.meta?.letterNumbers?.join(", ") ||
      node.meta?.caseId ||
      (searchFilter ? `Filter: ${searchFilter}` : scopeTitle);

    parts.push(
      `    <ChartItem Label="${xmlEsc(displayLabel)}" Description="${xmlEsc(
        `${NODE_CATEGORY_TH[node.type]} — ${node.label}`
      )}"${dateAttrs}>`
    );
    parts.push(`      <End X="${x}" Y="${y}">`);
    parts.push(
      `        <Entity EntityId="${xmlEsc(entityId)}" Identity="${xmlEsc(identity)}">`
    );
    parts.push(`          <Icon>`);
    parts.push(
      `            <IconStyle Type="${xmlEsc(typeMeta.entityType)}" FrameColour="${hexToOleColor(
        typeMeta.colorHex
      )}" />`
    );
    parts.push(`          </Icon>`);
    parts.push(`        </Entity>`);
    parts.push(`      </End>`);

    // Attributes
    const attrs = buildNodeAttributes(node);
    if (attrs.length > 0) {
      parts.push(`      <AttributeCollection>`);
      for (const a of attrs) {
        parts.push(
          `        <Attribute AttributeClass="${xmlEsc(a.name)}" Value="${xmlEsc(a.value)}" />`
        );
      }
      parts.push(`      </AttributeCollection>`);
    }

    // Cards
    parts.push(`      <CardCollection>`);
    parts.push(
      `        <Card Summary="${xmlEsc(`ข้อมูลสืบสวน: ${node.label}`)}" SourceType="${xmlEsc(
        sourceType
      )}" SourceReference="${xmlEsc(sourceRef)}" DateTime="${exportedAtIso}" DateSet="true" TimeSet="true">`
    );
    parts.push(`          <Text>${xmlEsc(summaryText)}</Text>`);
    parts.push(`        </Card>`);

    // Card 2: Activity timestamps (UTC+7) if present
    const datetimes = (node.meta?.datetimes || []).filter(Boolean);
    if (datetimes.length > 0) {
      const cardDt = toAnxIsoDateTime(datetimes[0]) || exportedAtIso;
      const dtText = [
        `บันทึกวันเวลาการใช้งาน (UTC+7) — ทั้งหมด ${datetimes.length} รายการ:`,
        ...datetimes.map((d, i) => `${i + 1}. ${d}`),
      ].join("\n");
      parts.push(
        `        <Card Summary="${xmlEsc(
          `บันทึกวันเวลาใช้งาน (${datetimes.length} รายการ)`
        )}" SourceType="${xmlEsc(sourceType)}" SourceReference="${xmlEsc(
          sourceRef
        )}" DateTime="${xmlEsc(cardDt)}" DateSet="true" TimeSet="true">`
      );
      parts.push(`          <Text>${xmlEsc(dtText)}</Text>`);
      parts.push(`        </Card>`);
    }

    parts.push(`      </CardCollection>`);
    parts.push(`    </ChartItem>`);
  }

  // 4b. Links
  const nodeLookup = new Map(nodes.map((n) => [n.id, n]));
  for (const edge of edges) {
    const end1 = nodeIdMap.get(edge.source);
    const end2 = nodeIdMap.get(edge.target);
    if (!end1 || !end2) continue;

    const lt = LINK_TYPE_MAP[edge.kind] || LINK_TYPE_MAP.account_ip;
    const linkLabel = edge.label || lt.defaultLabel;
    const lineWidth = edge.weight && edge.weight >= 10 ? 3 : 2;
    const srcNode = nodeLookup.get(edge.source);
    const tgtNode = nodeLookup.get(edge.target);
    const linkCardText = [
      `ความเชื่อมโยง: ${lt.name} (${linkLabel})`,
      `ต้นทาง: ${srcNode ? `${srcNode.label} (${NODE_CATEGORY_TH[srcNode.type]})` : edge.source}`,
      `ปลายทาง: ${tgtNode ? `${tgtNode.label} (${NODE_CATEGORY_TH[tgtNode.type]})` : edge.target}`,
      edge.weight ? `จำนวนเหตุการณ์ที่เชื่อมโยง: ${edge.weight} ครั้ง` : "",
    ]
      .filter(Boolean)
      .join("\n");

    parts.push(
      `    <ChartItem Label="${xmlEsc(linkLabel)}" Description="${xmlEsc(
        `${lt.name}: ${srcNode?.label || ""} -> ${tgtNode?.label || ""}`
      )}">`
    );
    parts.push(`      <Link End1Id="${xmlEsc(end1)}" End2Id="${xmlEsc(end2)}">`);
    parts.push(
      `        <LinkStyle Type="${xmlEsc(lt.name)}" ArrowStyle="ArrowOnHead" Strength="${
        lt.strength
      }" LineWidth="${lineWidth}" Colour="${hexToOleColor(lt.colorHex)}" />`
    );
    parts.push(`      </Link>`);
    parts.push(`      <AttributeCollection>`);
    parts.push(`        <Attribute AttributeClass="Link Type" Value="${xmlEsc(lt.name)}" />`);
    if (edge.weight && edge.weight > 0) {
      parts.push(
        `        <Attribute AttributeClass="Event Count" Value="${xmlEsc(String(edge.weight))}" />`
      );
    }
    parts.push(`      </AttributeCollection>`);
    parts.push(`      <CardCollection>`);
    parts.push(
      `        <Card Summary="${xmlEsc(`ความเชื่อมโยง: ${linkLabel}`)}" SourceType="${xmlEsc(
        sourceType
      )}" SourceReference="${xmlEsc(scopeTitle)}" DateTime="${exportedAtIso}" DateSet="true" TimeSet="true">`
    );
    parts.push(`          <Text>${xmlEsc(linkCardText)}</Text>`);
    parts.push(`        </Card>`);
    parts.push(`      </CardCollection>`);
    parts.push(`    </ChartItem>`);
  }

  parts.push(`  </ChartItemCollection>`);
  parts.push(`</Chart>`);
  return parts.join("\n");
}

/**
 * Trigger browser download of an IBM i2 Analyst's Notebook Exchange (.anx) file.
 */
export function downloadI2AnxFile(options: I2AnxExportOptions): void {
  const xml = buildI2AnxXml(options);
  const blob = new Blob([xml], { type: "application/xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const safeScope = options.scope.replace(/[^a-zA-Z0-9_-]/g, "_");
  const dateStr = new Date().toISOString().slice(0, 10);
  const a = document.createElement("a");
  a.href = url;
  a.download = `i2_Link_Chart_${safeScope}_${dateStr}.anx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
