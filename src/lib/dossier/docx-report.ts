import JSZip from "jszip";
import { formatDateDMY, formatDateTimeDMY } from "@/lib/date-format";
import { formatThaiDateLong } from "@/lib/subpoena/docx-generator";
import type { CaseDossierData } from "./build-dossier";

function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function fmtNum(n: number | undefined | null): string {
  return Number(n || 0).toLocaleString("th-TH");
}

interface RunOpts {
  bold?: boolean;
  sizePt?: number; // Word uses half-points (sz = sizePt * 2)
  color?: string; // 6-hex without '#'
  mono?: boolean;
}

function wRun(text: string, opts: RunOpts = {}): string {
  const sz = (opts.sizePt ?? 14) * 2;
  const font = opts.mono ? "Consolas" : "TH SarabunPSK";
  const rPr = [
    `<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="TH SarabunPSK" w:eastAsia="${font}"/>`,
    opts.bold ? `<w:b/><w:bCs/>` : "",
    opts.color ? `<w:color w:val="${opts.color}"/>` : "",
    `<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>`,
  ].join("");
  return `<w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
}

function wPara(
  runsXml: string,
  opts: { align?: "left" | "center" | "right"; before?: number; after?: number; shading?: string } = {}
): string {
  const pPr = [
    opts.align ? `<w:jc w:val="${opts.align}"/>` : "",
    `<w:spacing w:before="${opts.before ?? 40}" w:after="${opts.after ?? 60}" w:line="260" w:lineRule="auto"/>`,
    opts.shading ? `<w:shd w:val="clear" w:color="auto" w:fill="${opts.shading}"/>` : "",
  ].join("");
  return `<w:p><w:pPr>${pPr}</w:pPr>${runsXml}</w:p>`;
}

function wSectionTitle(title: string): string {
  return wPara(wRun(`  ${title}`, { bold: true, sizePt: 16, color: "FFFFFF" }), {
    before: 180,
    after: 80,
    shading: "0A1D45",
  });
}

interface CellSpec {
  text?: string;
  runsXml?: string;
  widthPct?: number; // fiftieths of a percent: 100% = 5000
  bold?: boolean;
  align?: "left" | "center" | "right";
  fill?: string;
  color?: string;
  sizePt?: number;
  mono?: boolean;
}

function wTable(headers: CellSpec[], rows: CellSpec[][]): string {
  const tblPr = `
    <w:tblPr>
      <w:tblW w:w="5000" w:type="pct"/>
      <w:tblBorders>
        <w:top w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>
        <w:left w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>
        <w:bottom w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>
        <w:right w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>
        <w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
        <w:insideV w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
      </w:tblBorders>
      <w:tblCellMar>
        <w:top w:w="60" w:type="dxa"/>
        <w:left w:w="90" w:type="dxa"/>
        <w:bottom w:w="60" w:type="dxa"/>
        <w:right w:w="90" w:type="dxa"/>
      </w:tblCellMar>
    </w:tblPr>`;

  const renderCell = (c: CellSpec, isHeader: boolean): string => {
    const fill = c.fill ?? (isHeader ? "05112B" : "");
    const color = c.color ?? (isHeader ? "FFD000" : "0F172A");
    const bold = c.bold ?? isHeader;
    const sizePt = c.sizePt ?? (isHeader ? 13 : 13);
    const tcPr = [
      c.widthPct ? `<w:tcW w:w="${Math.round(c.widthPct * 50)}" w:type="pct"/>` : "",
      fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : "",
      `<w:vAlign w:val="center"/>`,
    ].join("");
    const content =
      c.runsXml ??
      wRun(c.text !== undefined && c.text !== "" ? c.text : "—", {
        bold,
        color,
        sizePt,
        mono: c.mono,
      });
    return `<w:tc><w:tcPr>${tcPr}</w:tcPr>${wPara(content, {
      align: c.align ?? "left",
      before: 20,
      after: 20,
    })}</w:tc>`;
  };

  const hdrXml = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${headers
    .map((h) => renderCell(h, true))
    .join("")}</w:tr>`;

  const bodyXml = rows
    .map((r) => `<w:tr>${r.map((c) => renderCell(c, false)).join("")}</w:tr>`)
    .join("");

  return `<w:tbl>${tblPr}${hdrXml}${bodyXml}</w:tbl>`;
}

export async function generateCaseDossierDocx(
  dossier: CaseDossierData,
  generatedBy = "ระบบวิเคราะห์ข้อมูล IP สื่อสังคมออนไลน์ (ACSC - กก.2 บก.ปอท.)"
): Promise<Buffer> {
  const todayIso = dossier.generated_at.slice(0, 10);
  const thaiPrintDate = formatThaiDateLong(todayIso);

  const parts: string[] = [];

  // Banner Header
  parts.push(
    wPara(
      wRun("รายงานสรุปผลการวิเคราะห์ข้อมูลจราจรทางคอมพิวเตอร์ (IP Address) ประจำคดี", {
        bold: true,
        sizePt: 20,
        color: "05112B",
      }),
      { align: "center", before: 0, after: 30 }
    )
  );
  parts.push(
    wPara(
      wRun(
        "ฝ่ายแพลตฟอร์ม ด้านต่อต้านการฉ้อโกงออนไลน์ (ACSC) · กองกำกับการ 2 กองบังคับการปราบปรามการกระทำความผิดเกี่ยวกับอาชญากรรมทางเทคโนโลยี (กก.2 บก.ปอท.)",
        { bold: true, sizePt: 14, color: "1E3A8A" }
      ),
      { align: "center", before: 0, after: 40 }
    )
  );
  parts.push(
    wPara(
      wRun(
        `แฟ้มคดีเลขที่: ${dossier.primary_case_id}   |   วันที่จัดทำรายงาน: ${thaiPrintDate} (${dossier.generated_at} น.)   |   ผู้จัดทำ: ${generatedBy}`,
        { sizePt: 13, color: "475569" }
      ),
      { align: "center", before: 0, after: 120 }
    )
  );

  // ==================== SECTION 1: CASE OVERVIEW ====================
  parts.push(wSectionTitle("1. ข้อมูลพื้นฐานคดีและภาพรวมสถิติการสืบสวน (Case Overview)"));

  const urlsText =
    dossier.cases_table_rows
      .map((c) => c.platform_url)
      .filter(Boolean)
      .slice(0, 5)
      .join(" , ") || "—";
  const notesText =
    dossier.cases_table_rows
      .map((c) => c.note)
      .filter(Boolean)
      .join(" | ") || "—";

  parts.push(
    wTable(
      [
        { text: "หัวข้อข้อมูลคดี", widthPct: 20 },
        { text: "รายละเอียด", widthPct: 30 },
        { text: "ตัวชี้วัดการสืบสวน", widthPct: 24 },
        { text: "สรุปผล", widthPct: 26 },
      ],
      [
        [
          { text: "เลข Case ID (TPO Code)", bold: true, fill: "F1F5F9" },
          { text: dossier.tpo_codes.join(" / ") || "—", bold: true, color: "B45309" },
          { text: "จำนวนบัญชีโซเชียล / แอดมินที่พบ", bold: true, fill: "F1F5F9" },
          {
            text: `${fmtNum(dossier.kpis.total_accounts)} บัญชี / แอดมิน ${fmtNum(
              dossier.kpis.total_admins
            )} คน (เชื่อมคดีอื่น ${fmtNum(dossier.kpis.cross_case_admins)} คน)`,
          },
        ],
        [
          { text: "เลข INST ID / Tracking", bold: true, fill: "F1F5F9" },
          {
            text:
              [dossier.inst_ids.join(" / "), dossier.tracking_codes.join(" / ")]
                .filter(Boolean)
                .join(" · ") || "—",
          },
          { text: "เหตุการณ์ IP ทั้งหมด / IP ไม่ซ้ำ", bold: true, fill: "F1F5F9" },
          {
            text: `${fmtNum(dossier.kpis.total_events)} รายการ (${fmtNum(
              dossier.kpis.unique_ips
            )} IP ไม่ซ้ำ)`,
          },
        ],
        [
          { text: "วันที่รับแจ้งเหตุ", bold: true, fill: "F1F5F9" },
          {
            text:
              dossier.reported_dates.map((d) => formatDateDMY(d)).join(" , ") || "—",
            bold: true,
            color: "BE123C",
          },
          { text: "IP ช่วงวันเกิดเหตุ 7 วัน (±3 วัน)", bold: true, fill: "F1F5F9" },
          {
            text: `${fmtNum(dossier.kpis.window_7d_events)} รายการ (ตรงวันรับแจ้ง ${fmtNum(
              dossier.kpis.exact_day_events
            )} รายการ)`,
            bold: true,
          },
        ],
        [
          { text: "ทีมสืบสวน / ประเภทเคส", bold: true, fill: "F1F5F9" },
          {
            text: `${dossier.teams.join(", ") || "—"}${
              dossier.scammer_case ? ` [${dossier.scammer_case}]` : ""
            }`,
          },
          { text: "การออกหมายเรียก / ผลตอบกลับตัวตน", bold: true, fill: "F1F5F9" },
          {
            text: `ออกหมาย ${fmtNum(dossier.kpis.subpoena_letters)} ฉบับ (${fmtNum(
              dossier.kpis.requested_events
            )} รายการ) · พบข้อมูลผู้จดทะเบียน ${fmtNum(dossier.kpis.identified_entities)} รายการ`,
            bold: dossier.kpis.identified_entities > 0,
            color: dossier.kpis.identified_entities > 0 ? "047857" : "0F172A",
          },
        ],
        [
          { text: "URL / หมายเหตุจากฐานคดี", bold: true, fill: "F1F5F9" },
          { text: urlsText },
          { text: "สัดส่วนกลุ่มประเภท IP ในคดี", bold: true, fill: "F1F5F9" },
          {
            text: `มือถือไทย ${fmtNum(dossier.category_breakdown.MOBILE_TH)} · เน็ตบ้านไทย ${fmtNum(
              dossier.category_breakdown.HOME_TH
            )} · Cloud/VPN ${fmtNum(dossier.category_breakdown.IDC_CLOUD_VPN)} · ตปท. ${fmtNum(
              dossier.category_breakdown.FOREIGN_ISP
            )}`,
          },
        ],
      ]
    )
  );

  if (notesText !== "—") {
    parts.push(
      wPara(wRun(`หมายเหตุฐานคดี: ${notesText}`, { sizePt: 13, color: "334155" }), {
        before: 40,
        after: 60,
      })
    );
  }

  // ==================== SECTION 2: ACCOUNTS & ADMINS ====================
  parts.push(
    wSectionTitle("2. บัญชีสื่อสังคมออนไลน์เป้าหมายและเครือข่ายผู้ดูแลเพจ (Target Accounts & Page Admins)")
  );

  if (dossier.accounts.length > 0) {
    parts.push(
      wTable(
        [
          { text: "#", widthPct: 4, align: "center" },
          { text: "แพลตฟอร์ม / ประเภท", widthPct: 12 },
          { text: "ชื่อเพจ / บัญชีโซเชียล", widthPct: 22 },
          { text: "Target ID / URL Identifier", widthPct: 18 },
          { text: "ไฟล์ข้อมูลต้นทาง", widthPct: 16 },
          { text: "รวม IP (ช่วง 7 วัน)", widthPct: 12, align: "center" },
          { text: "ช่วงเวลาที่พบ (UTC+7)", widthPct: 16 },
        ],
        dossier.accounts.map((a, idx) => [
          { text: String(idx + 1), align: "center" },
          { text: `${a.platform}${a.meta_account_type ? ` (${a.meta_account_type})` : ""}`, bold: true },
          { text: a.account_name, bold: true },
          { text: a.target_id || a.account_identifier || "—" },
          { text: a.source_files || "—" },
          {
            text: `${fmtNum(a.total_events)} (${fmtNum(a.window_7d_events)})`,
            align: "center",
          },
          {
            text: a.first_seen
              ? `${formatDateDMY(a.first_seen.slice(0, 10))} – ${formatDateDMY(
                  a.last_seen.slice(0, 10)
                )}`
              : "—",
          },
        ])
      )
    );
  }

  if (dossier.admins.length > 0) {
    parts.push(
      wPara(
        wRun(
          `รายชื่อผู้ดูแลเพจ (Page Admins) ทั้งหมดในคดี (${fmtNum(
            dossier.admins.length
          )} คน — เชื่อมโยงเพจ/คดีอื่น ${fmtNum(dossier.kpis.cross_case_admins)} คน):`,
          { bold: true, sizePt: 14, color: "0A1D45" }
        ),
        { before: 100, after: 40 }
      )
    );
    parts.push(
      wTable(
        [
          { text: "#", widthPct: 4, align: "center" },
          { text: "ชื่อแอดมิน / Facebook UID", widthPct: 22 },
          { text: "ช่วงวันใช้งาน (รวมวัน)", widthPct: 16 },
          { text: "สถานะช่วงก่อเหตุ 7 วัน", widthPct: 16, align: "center" },
          { text: "IP รวม / 7 วัน", widthPct: 10, align: "center" },
          { text: "ความเชื่อมโยงกับเพจอื่น / เลข Case ID อื่นในฐานข้อมูล", widthPct: 32 },
        ],
        dossier.admins.slice(0, 50).map((ad, idx) => {
          const hasCross = ad.other_pages.length > 0;
          const inExact = ad.exact_day_events > 0;
          const in7d = ad.window_7d_events > 0;
          const fill = inExact ? "FEE2E2" : in7d ? "FEF3C7" : hasCross ? "FEF2F2" : "";
          const windowStatus = inExact
            ? `ตรงวันรับแจ้ง (${fmtNum(ad.exact_day_events)} IP)`
            : in7d
            ? `ช่วง ±3 วัน (${fmtNum(ad.window_7d_events)} IP)`
            : "ไม่พบช่วง 7 วัน";
          const dateRange = ad.first_seen
            ? `${formatDateDMY(ad.first_seen.slice(0, 10))} – ${formatDateDMY(
                ad.last_seen.slice(0, 10)
              )} (${fmtNum(ad.active_days_count)} วัน)`
            : "-";
          const crossText = hasCross
            ? ad.other_pages
                .slice(0, 8)
                .map(
                  (p) =>
                    `${p.account_name}${p.tpo_code ? ` [Case ID: ${p.tpo_code}]` : ""}${
                      p.inst_id ? ` [INST: ${p.inst_id}]` : ""
                    } (${fmtNum(p.event_count)} IP)`
                )
                .join(" ; ")
            : "ไม่พบความเชื่อมโยงเพจอื่น";
          return [
            { text: String(idx + 1), align: "center", fill },
            { text: ad.display_name, bold: true, fill },
            { text: dateRange, fill },
            {
              text: windowStatus,
              align: "center",
              bold: inExact || in7d,
              color: inExact ? "B91C1C" : in7d ? "B45309" : "64748B",
              fill,
            },
            { text: `${fmtNum(ad.event_count)} / ${fmtNum(ad.window_7d_events)}`, align: "center", fill },
            {
              text: crossText,
              bold: hasCross,
              color: hasCross ? "B91C1C" : "64748B",
              fill,
            },
          ];
        })
      )
    );
  }

  // ==================== SECTION 3: CROSS-CASE SHARED SUBSCRIBER IPS ====================
  if (dossier.cross_case_ips.length > 0) {
    parts.push(
      wSectionTitle(
        `3. ความเชื่อมโยงข้ามคดีผ่านหมายเลข IP มือถือ/เน็ตบ้านไทยเดียวกัน (${fmtNum(
          dossier.cross_case_ips.length
        )} ความเชื่อมโยง)`
      )
    );
    parts.push(
      wTable(
        [
          { text: "#", widthPct: 4, align: "center" },
          { text: "หมายเลข IP ร่วม", widthPct: 16 },
          { text: "กลุ่ม / เครือข่าย ISP", widthPct: 18 },
          { text: "บัญชีในคดีนี้", widthPct: 18 },
          { text: "บัญชีโซเชียลอื่นที่พบใช้ IP เดียวกัน", widthPct: 20 },
          { text: "เลข Case ID / INST คดีอื่น", widthPct: 14 },
          { text: "จำนวน IP", widthPct: 10, align: "center" },
        ],
        dossier.cross_case_ips.slice(0, 25).map((item, idx) => [
          { text: String(idx + 1), align: "center", fill: "FFFBEB" },
          { text: item.ip, bold: true, fill: "FFFBEB" },
          { text: `${item.ip_category_label} · ${item.network}`, fill: "FFFBEB" },
          { text: item.in_case_accounts.join(" / "), fill: "FFFBEB" },
          { text: `${item.other_account_name} (${item.other_platform})`, bold: true, fill: "FFFBEB" },
          {
            text:
              [item.other_tpo_code, item.other_inst_id ? `INST:${item.other_inst_id}` : ""]
                .filter(Boolean)
                .join(" / ") || "—",
            bold: true,
            color: "B45309",
            fill: "FFFBEB",
          },
          { text: fmtNum(item.other_event_count), align: "center", fill: "FFFBEB" },
        ])
      )
    );
  }

  // ==================== SECTION 4: SUBPOENAS & IDENTIFIED SUBSCRIBERS ====================
  parts.push(
    wSectionTitle(
      "4. สรุปหมายเรียกพยานเอกสารและข้อมูลผู้จดทะเบียนที่ได้รับตอบกลับจาก ISP (Subpoenas & Subscriber Results)"
    )
  );

  if (dossier.subpoenas.length > 0) {
    parts.push(
      wTable(
        [
          { text: "#", widthPct: 5, align: "center" },
          { text: "เลขหนังสือหมายเรียก", widthPct: 24 },
          { text: "ผู้ให้บริการ (ISP)", widthPct: 25 },
          { text: "จำนวน IP (เหตุการณ์)", widthPct: 16, align: "center" },
          { text: "สถานะการติดตามผล", widthPct: 30 },
        ],
        dossier.subpoenas.map((s, idx) => [
          { text: String(idx + 1), align: "center" },
          { text: s.letter_number, bold: true },
          { text: s.isp_names },
          {
            text: `${fmtNum(s.unique_ip_count)} IP (${fmtNum(s.event_count)} รายการ)`,
            align: "center",
          },
          {
            text: s.status_summary,
            bold: s.received_count > 0,
            color: s.received_count > 0 ? "047857" : "1E3A8A",
          },
        ])
      )
    );
  } else {
    parts.push(
      wPara(wRun("ยังไม่มีประวัติการบันทึกเลขหนังสือหมายเรียกในคดีนี้", { sizePt: 14, color: "64748B" }))
    );
  }

  if (dossier.entities.length > 0) {
    parts.push(
      wPara(
        wRun(
          `รายละเอียดข้อมูลผู้จดทะเบียน / ผู้ใช้บริการที่ได้รับจาก ISP (${fmtNum(
            dossier.entities.length
          )} รายการ):`,
          { bold: true, sizePt: 14, color: "047857" }
        ),
        { before: 100, after: 40 }
      )
    );
    parts.push(
      wTable(
        [
          { text: "#", widthPct: 4, align: "center" },
          { text: "ชื่อผู้จดทะเบียน / นิติบุคคล", widthPct: 18 },
          { text: "เลขบัตร / User ID", widthPct: 13 },
          { text: "เบอร์โทร / อีเมล", widthPct: 15 },
          { text: "ที่อยู่ผู้จดทะเบียน / จัดส่งเอกสาร", widthPct: 22 },
          { text: "IP / วันเวลาใช้งาน (UTC+7)", widthPct: 16 },
          { text: "เลขหนังสือ / Access IP", widthPct: 12 },
        ],
        dossier.entities.map((en, idx) => [
          { text: String(idx + 1), align: "center", fill: "ECFDF5" },
          { text: en.entity_name || "—", bold: true, color: "065F46", fill: "ECFDF5" },
          { text: en.entity_user_id || "—", fill: "ECFDF5" },
          {
            text: [en.entity_phone, en.entity_email].filter(Boolean).join(" / ") || "—",
            bold: Boolean(en.entity_phone),
            fill: "ECFDF5",
          },
          { text: en.entity_address || "—", fill: "ECFDF5" },
          {
            text: `${en.ip}${en.port ? `:${en.port}` : ""} (${formatDateTimeDMY(en.local_time)})`,
            fill: "ECFDF5",
          },
          {
            text:
              [en.letter_number, en.access_ip ? `AccessIP: ${en.access_ip}` : ""]
                .filter(Boolean)
                .join(" | ") || "—",
            fill: "ECFDF5",
          },
        ])
      )
    );
  }

  // ==================== SECTION 5: KEY IP EVENTS TABLE ====================
  const reportEvents = dossier.key_events.slice(0, 80);
  parts.push(
    wSectionTitle(
      `5. รายการเชื่อมต่อ IP Address สำคัญประจำคดี (แสดง ${fmtNum(
        reportEvents.length
      )} จากทั้งหมด ${fmtNum(
        dossier.kpis.total_events
      )} รายการ — เรียงตามช่วงวันเกิดเหตุและสถานะหมายเรียก)`
    )
  );
  parts.push(
    wPara(
      wRun(
        "หมายเหตุสีพื้นหลัง: สีชมพูอ่อน = ตรงวันรับแจ้งเหตุ | สีเหลืองอ่อน = อยู่ในช่วงวันเกิดเหตุ 7 วัน (±3 วัน)",
        { sizePt: 12, color: "475569" }
      ),
      { before: 0, after: 40 }
    )
  );

  if (reportEvents.length > 0) {
    parts.push(
      wTable(
        [
          { text: "#", widthPct: 4, align: "center" },
          { text: "วัน-เวลา (UTC+7)", widthPct: 13 },
          { text: "บัญชี / เหตุการณ์", widthPct: 16 },
          { text: "IP Address", widthPct: 15 },
          { text: "Port", widthPct: 6, align: "center" },
          { text: "กลุ่มประเภท IP", widthPct: 13 },
          { text: "เครือข่าย (ISP) / ประเทศ", widthPct: 16 },
          { text: "สถานะ / เลขหนังสือ / ผลลัพธ์", widthPct: 17 },
        ],
        reportEvents.map((ev, idx) => {
          const rowFill =
            ev.highlight === "reported_day"
              ? "FDE2E2"
              : ev.highlight === "window_7d"
              ? "FFF3BF"
              : "";
          return [
            { text: String(idx + 1), align: "center", fill: rowFill },
            { text: formatDateTimeDMY(ev.local_time), fill: rowFill },
            { text: `${ev.account} (${ev.event_type || ev.platform})`, fill: rowFill },
            { text: ev.ip || "—", bold: true, fill: rowFill },
            { text: ev.port ? String(ev.port) : "—", align: "center", fill: rowFill },
            { text: ev.ip_category_label, fill: rowFill },
            {
              text: `${ev.isp_normalized || ev.network || "—"}${
                ev.country ? ` (${ev.country})` : ""
              }`,
              fill: rowFill,
            },
            {
              text:
                [
                  ev.status_label,
                  ev.letter_number,
                  ev.entity_name ? `ผู้จดทะเบียน: ${ev.entity_name}` : ev.result,
                ]
                  .filter(Boolean)
                  .join(" · ") || "—",
              fill: rowFill,
            },
          ];
        })
      )
    );
  }

  // ==================== SECTION 6: INVESTIGATOR NOTES & SIGNATURE ====================
  parts.push(wSectionTitle("6. บันทึกความเห็นเจ้าหน้าที่สืบสวน / แนวทางดำเนินการต่อ"));
  parts.push(
    wPara(
      wRun(
        "..................................................................................................................................................................................................................",
        { sizePt: 14, color: "94A3B8" }
      ),
      { before: 80, after: 60 }
    )
  );
  parts.push(
    wPara(
      wRun(
        "..................................................................................................................................................................................................................",
        { sizePt: 14, color: "94A3B8" }
      ),
      { before: 20, after: 140 }
    )
  );
  parts.push(
    wPara(
      wRun(
        "ลงชื่อ ............................................................ ผู้จัดทำรายงาน          วันที่ .......... / .................... / ..............",
        { bold: true, sizePt: 14, color: "0F172A" }
      ),
      { align: "right", before: 60, after: 40 }
    )
  );

  // Landscape A4 Section Properties
  const sectPr = `
    <w:sectPr>
      <w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>
      <w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720" w:header="360" w:footer="360" w:gutter="0"/>
    </w:sectPr>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
            xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    ${parts.join("\n")}
    ${sectPr}
  </w:body>
</w:document>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="TH SarabunPSK" w:hAnsi="TH SarabunPSK" w:cs="TH SarabunPSK" w:eastAsia="TH SarabunPSK"/>
        <w:sz w:val="28"/>
        <w:szCs w:val="28"/>
      </w:rPr>
    </w:rPrDefault>
  </w:docDefaults>
</w:styles>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const zip = new JSZip();
  zip.file("[Content_Types].xml", contentTypesXml);
  zip.file("_rels/.rels", rootRelsXml);
  zip.file("word/document.xml", documentXml);
  zip.file("word/styles.xml", stylesXml);
  zip.file("word/_rels/document.xml.rels", docRelsXml);

  return zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
}
