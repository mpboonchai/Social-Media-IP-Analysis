import JSZip from "jszip";
import { formatThaiDateLong, type SubpoenaEventItem } from "./docx-generator";
import type { IspContactRow, RenderedEmailDraft } from "./matcher";

export function formatOfficialLetterNo(rawLetterNo: string): string {
  const s = String(rawLetterNo || "").trim();
  if (!s) return "ตช. 0026.(12)2/-";
  if (s.includes("ตช")) return s;
  const numMatch = s.match(/^(\d{2,6})/);
  if (numMatch) {
    return `ตช. 0026.(12)2/${numMatch[1]}`;
  }
  return s;
}

export function renderFollowupEmailDraft(opts: {
  contact: IspContactRow | null;
  fallbackIspName: string;
  raw_letter_no: string;
  issue_date: string;
  waiting_days: number;
  followup_seq: number;
  events: SubpoenaEventItem[];
  contact_name?: string;
  contact_position?: string;
  contact_phone?: string;
  contact_email?: string;
}): RenderedEmailDraft {
  const c = opts.contact;
  const lang: "TH" | "EN" = c?.language === "EN" ? "EN" : "TH";
  const officialNo = formatOfficialLetterNo(opts.raw_letter_no);
  const issueThai = formatThaiDateLong(opts.issue_date);
  const cName = opts.contact_name || "ร้อยตำรวจเอก บุญชัย ถิรภัทรไพบูลย์";
  const cPos = opts.contact_position || "รองสารวัตร กก.2 บก.ปอท.";
  const cPhone = opts.contact_phone || "0874427676";
  const cEmail = opts.contact_email || "pct.asc.phone@cib.go.th";

  const sortedEvents = [...opts.events].sort((a, b) =>
    String(a.local_time || "").localeCompare(String(b.local_time || ""))
  );

  if (lang === "EN") {
    const ipLinesEn = sortedEvents
      .map((e, i) => {
        const portStr = e.port ? ` | Source Port: ${e.port}` : "";
        return `${i + 1}. Source IP: ${e.ip} | Date/Time: ${e.local_time} (UTC+07:00)${portStr}`;
      })
      .join("\n");

    return {
      to: c?.email_to || "",
      cc: c?.email_cc || "",
      subject: `[FOLLOW-UP #${opts.followup_seq}] Official Law Enforcement Request – Reference No. ${officialNo}`,
      body:
        `Dear ${c?.provider_name || opts.fallbackIspName} Legal Compliance Team,\n\n` +
        `We are writing to kindly follow up on our official request letter Reference No. ${officialNo}, dated ${opts.issue_date} (${opts.waiting_days} days elapsed), regarding subscriber and connection records needed for an active online fraud investigation by Sub-Division 2, Technology Crime Suppression Division (TCSD), Central Investigation Bureau (CIB), Royal Thai Police.\n\n` +
        `Pending IP Address Records (${sortedEvents.length} item(s)):\n${ipLinesEn}\n\n` +
        `We would greatly appreciate an update on the status of this request or delivery of the requested records to ${cEmail} at your earliest convenience.\n\n` +
        `Sincerely,\n${cName}\n${cPos}\nTel: ${cPhone}\nEmail: ${cEmail}`,
      language: "EN",
    };
  }

  const recipient =
    c?.email_recipient || c?.recipient || `กรรมการผู้จัดการ ${c?.provider_name || opts.fallbackIspName}`;
  const ipLinesTh = sortedEvents
    .map((e, i) => {
      const m = String(e.local_time || "").match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
      const dStr = m ? formatThaiDateLong(m[1]) : e.local_time;
      const tStr = m ? `${m[2]} น.` : "";
      const pStr = e.port ? ` Port: ${e.port}` : "";
      return `${i + 1}. IP ต้นทาง: ${e.ip} วันที่ ${dStr} เวลา ${tStr}${pStr}`;
    })
    .join("\n");

  return {
    to: c?.email_to || "",
    cc: c?.email_cc || "",
    subject: `[ติดตามผลครั้งที่ ${opts.followup_seq}] ขอความอนุเคราะห์ติดตามผลการตรวจสอบข้อมูลผู้ใช้บริการ IP Address ตามหนังสือ ที่ ${officialNo}`,
    body:
      `เรียน ${recipient}\n\n` +
      `อ้างถึง หมายเรียกพยานเอกสาร / หนังสือขอความอนุเคราะห์ตรวจสอบข้อมูล กก.2 บก.ปอท. ที่ ${officialNo} ลงวันที่ ${issueThai}\n\n` +
      `ตามหนังสือที่อ้างถึง ฝ่ายแพลตฟอร์ม ด้านต่อต้านการฉ้อโกงออนไลน์ (ACSC) กองกำกับการ 2 กองบังคับการปราบปรามการกระทำความผิดเกี่ยวกับอาชญากรรมทางเทคโนโลยี (กก.2 บก.ปอท.) ได้ขอความอนุเคราะห์ตรวจสอบข้อมูลผู้ใช้บริการหมายเลข IP Address เพื่อประกอบการสืบสวนสอบสวนคดีฉ้อโกงออนไลน์ ซึ่งปัจจุบันล่วงเลยระยะเวลาแล้ว (${opts.waiting_days} วัน) นั้น\n\n` +
      `ในการนี้ จึงใคร่ขอความอนุเคราะห์ติดตามผลการตรวจสอบข้อมูลตามรายการหมายเลข IP Address (ตามเวลาประเทศไทย UTC+07:00) ดังต่อไปนี้\n${ipLinesTh}\n\n` +
      `ทั้งนี้ ขอความอนุเคราะห์จัดส่งผลการตรวจสอบในรูปแบบไฟล์อิเล็กทรอนิกส์มายังอีเมล ${cEmail} หากดำเนินการจัดส่งแล้วหรือติดขัดประการใด กรุณาแจ้งให้เจ้าหน้าที่ผู้ประสานงานทราบด้วย จักขอบคุณยิ่ง\n\n` +
      `ขอแสดงความนับถือ\n\n` +
      `${cName}\n${cPos}\nโทร. ${cPhone}\nอีเมล: ${cEmail}`,
    language: "TH",
  };
}

function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wRun(text: string, opts: { bold?: boolean; sizePt?: number; color?: string } = {}): string {
  const sz = (opts.sizePt ?? 16) * 2;
  const rPr = [
    `<w:rFonts w:ascii="TH SarabunPSK" w:hAnsi="TH SarabunPSK" w:cs="TH SarabunPSK" w:eastAsia="TH SarabunPSK"/>`,
    opts.bold ? `<w:b/><w:bCs/>` : "",
    opts.color ? `<w:color w:val="${opts.color}"/>` : "",
    `<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>`,
  ].join("");
  return `<w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
}

function wPara(
  runsXml: string,
  opts: { align?: "left" | "center" | "right" | "both"; before?: number; after?: number; firstLine?: number } = {}
): string {
  const pPr = [
    opts.align ? `<w:jc w:val="${opts.align}"/>` : "",
    opts.firstLine ? `<w:ind w:firstLine="${opts.firstLine}"/>` : "",
    `<w:spacing w:before="${opts.before ?? 40}" w:after="${opts.after ?? 60}" w:line="276" w:lineRule="auto"/>`,
  ].join("");
  return `<w:p><w:pPr>${pPr}</w:pPr>${runsXml}</w:p>`;
}

export async function generateFollowupDocx(opts: {
  raw_letter_no: string;
  issue_date: string;
  followup_date: string;
  followup_seq: number;
  waiting_days: number;
  recipient: string;
  address: string;
  isp_name: string;
  events: SubpoenaEventItem[];
  contact_name?: string;
  contact_position?: string;
  contact_phone?: string;
  contact_email?: string;
}): Promise<Buffer> {
  const officialNo = formatOfficialLetterNo(opts.raw_letter_no);
  const issueThai = formatThaiDateLong(opts.issue_date);
  const followupThai = formatThaiDateLong(opts.followup_date);
  const cName = opts.contact_name || "ร้อยตำรวจเอก บุญชัย ถิรภัทรไพบูลย์";
  const cPos = opts.contact_position || "รองสารวัตร กก.2 บก.ปอท.";
  const cPhone = opts.contact_phone || "0874427676";
  const cEmail = opts.contact_email || "pct.asc.phone@cib.go.th";

  const sortedEvents = [...opts.events].sort((a, b) =>
    String(a.local_time || "").localeCompare(String(b.local_time || ""))
  );

  const paras: string[] = [];

  paras.push(
    wPara(
      wRun("บันทึกข้อความ / หนังสือติดตามผลการตรวจสอบข้อมูลผู้ใช้บริการ", {
        bold: true,
        sizePt: 20,
        color: "05112B",
      }),
      { align: "center", before: 0, after: 40 }
    )
  );
  paras.push(
    wPara(
      wRun(
        "กองกำกับการ 2 กองบังคับการปราบปรามการกระทำความผิดเกี่ยวกับอาชญากรรมทางเทคโนโลยี (กก.2 บก.ปอท.)",
        { bold: true, sizePt: 16, color: "1E3A8A" }
      ),
      { align: "center", before: 0, after: 140 }
    )
  );

  paras.push(
    wPara(
      wRun(`วันที่ติดตามผล: `, { bold: true }) + wRun(followupThai),
      { align: "right", after: 80 }
    )
  );
  paras.push(
    wPara(
      wRun(`เรื่อง  `, { bold: true }) +
        wRun(
          `ขอความอนุเคราะห์ติดตามผลการตรวจสอบข้อมูลผู้ใช้บริการหมายเลข IP Address (ติดตามครั้งที่ ${opts.followup_seq})`
        )
    )
  );
  paras.push(
    wPara(wRun(`เรียน  `, { bold: true }) + wRun(opts.recipient || `กรรมการผู้จัดการ ${opts.isp_name}`))
  );
  if (opts.address && opts.address !== "-") {
    paras.push(wPara(wRun(`ที่อยู่  `, { bold: true }) + wRun(opts.address, { sizePt: 15 })));
  }
  paras.push(
    wPara(
      wRun(`อ้างถึง  `, { bold: true }) +
        wRun(`หมายเรียกพยานเอกสาร / หนังสือ กก.2 บก.ปอท. ที่ ${officialNo} ลงวันที่ ${issueThai}`),
      { after: 120 }
    )
  );

  paras.push(
    wPara(
      wRun(
        `ตามหนังสือที่อ้างถึง กองกำกับการ 2 กองบังคับการปราบปรามการกระทำความผิดเกี่ยวกับอาชญากรรมทางเทคโนโลยี (กก.2 บก.ปอท.) ได้ขอความอนุเคราะห์จากท่านตรวจสอบข้อมูลผู้ใช้บริการหมายเลข IP Address เพื่อใช้ประกอบการสืบสวนสอบสวนคดีอาชญากรรมทางเทคโนโลยีและการฉ้อโกงประชาชนทางออนไลน์ ซึ่งปัจจุบันล่วงเลยระยะเวลามาแล้ว ${opts.waiting_days} วัน แต่ยังไม่ได้รับผลการตรวจสอบข้อมูลดังกล่าวนั้น`,
        { sizePt: 16 }
      ),
      { align: "both", firstLine: 720, after: 100 }
    )
  );

  paras.push(
    wPara(
      wRun(
        `ในการนี้ เพื่อประโยชน์แห่งความยุติธรรมและการปราบปรามอาชญากรรมทางเทคโนโลยี จึงใคร่ขอความอนุเคราะห์จากท่านโปรดเร่งรัดตรวจสอบและจัดส่งข้อมูลตามรายการหมายเลข IP Address จำนวน ${sortedEvents.length} รายการ ดังรายละเอียดตารางด้านล่าง มายังอีเมล ${cEmail} โดยได้มอบหมายให้ ${cName} ${cPos} โทร. ${cPhone} เป็นผู้ประสานงาน หากท่านได้จัดส่งข้อมูลแล้วหรือมีเหตุขัดข้องประการใด กรุณาแจ้งให้ทราบด้วย จักขอบคุณยิ่ง`,
        { sizePt: 16 }
      ),
      { align: "both", firstLine: 720, after: 140 }
    )
  );

  // Table of Pending IP Events
  const renderCell = (
    txt: string,
    wPct: number,
    isHdr: boolean,
    align: "left" | "center" = "left"
  ) => {
    const fill = isHdr ? `<w:shd w:val="clear" w:color="auto" w:fill="05112B"/>` : "";
    const color = isHdr ? "FFD000" : "0F172A";
    return `<w:tc>
      <w:tcPr><w:tcW w:w="${wPct * 50}" w:type="pct"/>${fill}<w:vAlign w:val="center"/></w:tcPr>
      ${wPara(wRun(txt || "-", { bold: isHdr, sizePt: 15, color }), { align, before: 20, after: 20 })}
    </w:tc>`;
  };

  const hdrRow = `<w:tr><w:trPr><w:tblHeader/></w:trPr>
    ${renderCell("ลำดับ", 10, true, "center")}
    ${renderCell("หมายเลข IP Address", 32, true, "center")}
    ${renderCell("Port", 14, true, "center")}
    ${renderCell("วันและเวลาที่เชื่อมต่อ (UTC+07:00)", 44, true, "center")}
  </w:tr>`;

  const bodyRows = sortedEvents
    .map((ev, i) => {
      const m = String(ev.local_time || "").match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
      const dtLabel = m ? `${formatThaiDateLong(m[1])} เวลา ${m[2]} น.` : ev.local_time || "-";
      return `<w:tr>
        ${renderCell(String(i + 1), 10, false, "center")}
        ${renderCell(ev.ip || "-", 32, false, "center")}
        ${renderCell(ev.port || "-", 14, false, "center")}
        ${renderCell(dtLabel, 44, false, "center")}
      </w:tr>`;
    })
    .join("");

  paras.push(`<w:tbl>
    <w:tblPr>
      <w:tblW w:w="5000" w:type="pct"/>
      <w:tblBorders>
        <w:top w:val="single" w:sz="6" w:space="0" w:color="94A3B8"/>
        <w:left w:val="single" w:sz="6" w:space="0" w:color="94A3B8"/>
        <w:bottom w:val="single" w:sz="6" w:space="0" w:color="94A3B8"/>
        <w:right w:val="single" w:sz="6" w:space="0" w:color="94A3B8"/>
        <w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
        <w:insideV w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
      </w:tblBorders>
    </w:tblPr>
    ${hdrRow}
    ${bodyRows}
  </w:tbl>`);

  paras.push(wPara(wRun("ขอแสดงความนับถือ", { bold: true, sizePt: 16 }), { align: "center", before: 220, after: 180 }));
  paras.push(
    wPara(wRun(`(${cName})`, { bold: true, sizePt: 16 }), { align: "center", before: 40, after: 20 })
  );
  paras.push(
    wPara(wRun(`${cPos} / เจ้าหน้าที่ผู้ประสานงาน`, { sizePt: 15 }), { align: "center", before: 0, after: 20 })
  );
  paras.push(
    wPara(wRun(`โทร. ${cPhone} · อีเมล ${cEmail}`, { sizePt: 14, color: "334155" }), {
      align: "center",
      before: 0,
      after: 40,
    })
  );

  // Portrait A4
  const sectPr = `
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1417" w:header="720" w:footer="720" w:gutter="0"/>
    </w:sectPr>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
            xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    ${paras.join("\n")}
    ${sectPr}
  </w:body>
</w:document>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="TH SarabunPSK" w:hAnsi="TH SarabunPSK" w:cs="TH SarabunPSK" w:eastAsia="TH SarabunPSK"/>
        <w:sz w:val="32"/>
        <w:szCs w:val="32"/>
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
