import ExcelJS from "exceljs";

export interface RegisterLetterRow {
  seq_no: number;
  letter_no: string;
  provider_name: string;
  request_type: string; // e.g. "ภายใน"
  request_unit: string; // e.g. "ปอท"
  case_name: string; // e.g. "TPO" or "TPO (L69101413101)"
  account: string;
  issue_date: string; // YYYY-MM-DD
  responsible_person: string; // e.g. "ชัย"
  events: Array<{
    ip: string;
    port: string;
    local_time: string; // YYYY-MM-DD HH:mm:ss
  }>;
}

function formatDateDMYBE(isoDate: string): string {
  const m = String(isoDate || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return isoDate;
  const beYear = Number(m[1]) + 543;
  return `${m[3]}/${m[2]}/${beYear}`;
}

function formatEventTimeDMY(localTime: string): string {
  const m = String(localTime || "")
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}:\d{2}:\d{2})/);
  if (!m) return localTime;
  return `${m[3]}/${m[2]}/${m[1]} ${m[4]}`;
}

/**
 * Formats IP list in the exact format used in [ปอท.]สมุดคุมออกหมาย_.xlsx (rows 1692-1697):
 * "IP 119.10.140.139 วันที่ 06/10/2026 08:15:36 Port 32944 ; IP ..."
 */
export function formatRegisterRequestData(
  events: Array<{ ip: string; port: string; local_time: string }>
): string {
  return events
    .map((ev) => {
      const dt = formatEventTimeDMY(ev.local_time);
      const portPart = ev.port ? ` Port ${ev.port}` : "";
      return `IP ${ev.ip} วันที่ ${dt}${portPart}`;
    })
    .join(" ; ");
}

/**
 * Generates an Excel (.xlsx) workbook whose columns (A-J) match
 * "[ปอท.]สมุดคุมออกหมาย_.xlsx" 1-for-1 so rows can be copied and pasted directly.
 */
/**
 * Shortens verbose RDAP/contact provider labels for the subpoena register book (สมุดคุมออกหมาย).
 */
export function formatRegisterProviderName(name: string): string {
  const s = String(name || "").trim();
  if (/advanced\s+wireless\s+network\s+company\s+limited\s+and\s+ais\s+group/i.test(s)) {
    return "AIS Fibre";
  }
  return s;
}

export async function generateSubpoenaRegisterWorkbook(
  rows: RegisterLetterRow[],
  issueDateIso: string
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Social Media IP Analysis V2";
  wb.created = new Date();

  const yearMatch = String(issueDateIso || "").match(/^(\d{4})-/);
  const beYear = (yearMatch ? Number(yearMatch[1]) : new Date().getFullYear()) + 543;
  const ws = wb.addWorksheet(`${beYear} ปอท.`);

  // Exact 10 columns matching [ปอท.]สมุดคุมออกหมาย_.xlsx
  ws.columns = [
    { header: "เลขหนังสือ", key: "seq_no", width: 14 },
    { header: "หน่วยงาน", key: "provider_name", width: 32 },
    { header: "ประเภท", key: "request_type", width: 12 },
    { header: "หน่วยที่ขอ", key: "request_unit", width: 12 },
    { header: "ชื่อเคสที่ขอ", key: "case_name", width: 24 },
    { header: "ข้อมูลที่ขอ", key: "request_data", width: 70 },
    { header: "วันเดือนปื", key: "issue_date_th", width: 15 },
    { header: "ผู้รับผิดชอบ(ส่งหมาย)", key: "responsible_person", width: 18 },
    { header: "หมายเหตุ/ช่องทาง", key: "remark", width: 44 },
    { header: "ได้รับ", key: "received", width: 10 },
  ];

  // Style header row cleanly
  const headerRow = ws.getRow(1);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { name: "TH SarabunPSK", size: 14, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0A1D45" } };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = {
      top: { style: "thin", color: { argb: "FFCBD5E1" } },
      bottom: { style: "medium", color: { argb: "FFFFD000" } },
      left: { style: "thin", color: { argb: "FFCBD5E1" } },
      right: { style: "thin", color: { argb: "FFCBD5E1" } },
    };
  });

  for (const r of rows) {
    const added = ws.addRow({
      seq_no: r.seq_no,
      provider_name: formatRegisterProviderName(r.provider_name),
      request_type: r.request_type || "ภายใน",
      request_unit: r.request_unit || "ปอท",
      case_name: r.case_name || "TPO",
      request_data: formatRegisterRequestData(r.events),
      issue_date_th: formatDateDMYBE(r.issue_date),
      responsible_person: r.responsible_person || "ชัย",
      remark: r.account || "",
      received: false,
    });
    added.eachCell((cell, colNumber) => {
      cell.font = { name: "Arial", size: 10 };
      cell.alignment = {
        vertical: "top",
        horizontal: colNumber === 1 || colNumber === 3 || colNumber === 4 || colNumber === 7 || colNumber === 10 ? "center" : "left",
        wrapText: colNumber === 6 || colNumber === 9,
      };
      cell.border = {
        top: { style: "thin", color: { argb: "FFE2E8F0" } },
        bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
        left: { style: "thin", color: { argb: "FFE2E8F0" } },
        right: { style: "thin", color: { argb: "FFE2E8F0" } },
      };
    });
  }

  ws.views = [{ state: "frozen", ySplit: 1 }];

  const arrBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}
