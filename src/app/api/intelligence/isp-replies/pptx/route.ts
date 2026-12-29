import { NextRequest, NextResponse } from "next/server";
import PptxGenJS from "pptxgenjs";
import { getSessionUser } from "@/lib/auth";
import type {
  Hop2AccessItem,
  IspReplyProviderSummary,
} from "../route";

const fmt = (v: unknown) => Number(v || 0).toLocaleString("th-TH");
const TOTAL_SLIDES = 5;

interface BriefingPayload {
  kpis: {
    total_providers: number;
    datacenter_providers: number;
    total_reply_events: number;
    total_dc_events: number;
    unique_ips: number;
    total_identified_entities: number;
    total_cases: number;
    total_accounts: number;
    total_hop2_records: number;
    total_hop2_thai: number;
    total_hop2_foreign: number;
  };
  providers: IspReplyProviderSummary[];
  hop2_followups: Hop2AccessItem[];
}

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const body = (await req.json()) as BriefingPayload;
  if (!body?.kpis || !Array.isArray(body.providers)) {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }

  const { kpis, providers, hop2_followups: hop2 } = body;
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.author = "Social Media IP Analysis V2 · กก.2 บก.ปอท.";
  pptx.title = "รายงานสรุปผลตอบกลับ ISP & Data Center (สำหรับผู้บังคับบัญชา)";

  const todayStr = new Date().toLocaleDateString("th-TH", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  const addFrame = (slide: PptxGenJS.Slide, num: number, title: string, subtitle?: string) => {
    slide.background = { color: "05112B" };
    // Top gold accent strip
    slide.addShape(pptx.ShapeType.rect, {
      x: 0,
      y: 0,
      w: 13.33,
      h: 0.08,
      fill: { color: "FFD000" },
      line: { color: "FFD000", pt: 0 },
    });
    slide.addText("ANTI CYBER SCAM CENTER · กก.2 บก.ปอท. · รายงานผู้บังคับบัญชา", {
      x: 0.5,
      y: 0.22,
      w: 9.0,
      h: 0.22,
      fontFace: "Sarabun",
      fontSize: 9,
      bold: true,
      color: "FFD000",
      margin: 0,
    });
    slide.addText(title, {
      x: 0.5,
      y: 0.48,
      w: 11.8,
      h: 0.48,
      fontFace: "Sarabun",
      fontSize: 22,
      bold: true,
      color: "FFFFFF",
      margin: 0,
    });
    if (subtitle) {
      slide.addText(subtitle, {
        x: 0.5,
        y: 0.96,
        w: 11.8,
        h: 0.28,
        fontFace: "Sarabun",
        fontSize: 11,
        color: "93C5FD",
        margin: 0,
      });
    }
    slide.addText(`ข้อมูล ณ ${todayStr}  ·  หน้า ${num}/${TOTAL_SLIDES}`, {
      x: 8.5,
      y: 7.12,
      w: 4.35,
      h: 0.24,
      fontFace: "Sarabun",
      fontSize: 8.5,
      color: "64748B",
      align: "right",
      margin: 0,
    });
  };

  // ==================== SLIDE 1: EXECUTIVE SNAPSHOT (70% VISUAL / 30% TEXT) ====================
  const sl1 = pptx.addSlide();
  addFrame(
    sl1,
    1,
    "ภาพรวมผลตอบกลับจากผู้ให้บริการอินเทอร์เน็ต (ISP / Data Center)",
    "สรุปสถานะการระบุตัวตนผู้ใช้บริการ ผู้เช่าช่วง และเส้นทางเชื่อมต่อขั้นที่ 2 (Hop-2)"
  );

  // 4 Big KPI Tiles (top row)
  const topKpis = [
    { label: "ISP / IDC ที่ตอบกลับ", val: `${fmt(kpis.total_providers)} แห่ง`, sub: `Data Center ${fmt(kpis.datacenter_providers)} แห่ง`, accent: "38BDF8" },
    { label: "ผู้ใช้ / ผู้เช่าช่วงที่ระบุได้", val: `${fmt(kpis.total_identified_entities)} ราย`, sub: `${fmt(kpis.unique_ips)} IP ไม่ซ้ำ · ${fmt(kpis.total_cases)} คดี`, accent: "34D399" },
    { label: "กลุ่ม Data Center / เช่าช่วง", val: `${fmt(kpis.total_dc_events)} รายการ`, sub: "มีการปล่อยเช่าช่วงต่อ", accent: "A78BFA" },
    { label: "ต้องออกหมายต่อ (Hop-2 ไทย)", val: `${fmt(kpis.total_hop2_thai)} จุด`, sub: `ต่างประเทศ/อื่น ${fmt(kpis.total_hop2_foreign)} จุด`, accent: "FFD000" },
  ];
  topKpis.forEach((k, i) => {
    const x = 0.5 + i * 3.12;
    sl1.addShape(pptx.ShapeType.roundRect, {
      x,
      y: 1.4,
      w: 2.95,
      h: 1.38,
      fill: { color: "0A1D45" },
      line: { color: k.accent, pt: 1.5 },
    });
    sl1.addText(k.label, {
      x: x + 0.14,
      y: 1.52,
      w: 2.68,
      h: 0.28,
      fontFace: "Sarabun",
      fontSize: 10.5,
      bold: true,
      color: "CBD5E1",
      margin: 0,
    });
    sl1.addText(k.val, {
      x: x + 0.14,
      y: 1.82,
      w: 2.68,
      h: 0.5,
      fontFace: "Sarabun",
      fontSize: 22,
      bold: true,
      color: k.accent,
      margin: 0,
    });
    sl1.addText(k.sub, {
      x: x + 0.14,
      y: 2.38,
      w: 2.68,
      h: 0.28,
      fontFace: "Sarabun",
      fontSize: 9.5,
      color: "93C5FD",
      margin: 0,
    });
  });

  // Left Visual: Doughnut Chart (Data Center vs Regular ISP)
  const nonDcEvents = Math.max(0, kpis.total_reply_events - kpis.total_dc_events);
  sl1.addShape(pptx.ShapeType.roundRect, {
    x: 0.5,
    y: 3.02,
    w: 7.75,
    h: 3.88,
    fill: { color: "0A1D45" },
    line: { color: "1D3A78", pt: 1 },
  });
  sl1.addText("สัดส่วนข้อมูลตอบกลับ: Data Center vs ISP ทั่วไป", {
    x: 0.72,
    y: 3.16,
    w: 7.2,
    h: 0.34,
    fontFace: "Sarabun",
    fontSize: 13,
    bold: true,
    color: "FFD000",
    margin: 0,
  });
  if (kpis.total_reply_events > 0) {
    sl1.addChart(
      pptx.ChartType.doughnut,
      [
        {
          name: "สัดส่วน",
          labels: ["Data Center / ปล่อยเช่าช่วง", "ISP เน็ตบ้าน / มือถือ"],
          values: [kpis.total_dc_events, nonDcEvents],
        },
      ],
      {
        x: 0.75,
        y: 3.55,
        w: 3.6,
        h: 3.15,
        chartColors: ["8B5CF6", "0EA5E9"],
        showLegend: true,
        legendPos: "b",
        legendColor: "E2E8F0",
        legendFontSize: 9.5,
        showPercent: true,
        dataLabelColor: "FFFFFF",
        dataLabelFontSize: 10,
      }
    );
  }
  if (kpis.total_hop2_records > 0) {
    sl1.addChart(
      pptx.ChartType.doughnut,
      [
        {
          name: "Hop-2",
          labels: ["Hop-2 ในไทย (ขอหมายต่อได้)", "Hop-2 ต่างประเทศ / อื่น"],
          values: [kpis.total_hop2_thai, kpis.total_hop2_foreign],
        },
      ],
      {
        x: 4.45,
        y: 3.55,
        w: 3.6,
        h: 3.15,
        chartColors: ["F59E0B", "38BDF8"],
        showLegend: true,
        legendPos: "b",
        legendColor: "E2E8F0",
        legendFontSize: 9.5,
        showPercent: true,
        dataLabelColor: "FFFFFF",
        dataLabelFontSize: 10,
      }
    );
  } else {
    sl1.addText("ยังไม่มีรายการ Hop-2", {
      x: 4.55,
      y: 4.85,
      w: 3.4,
      h: 0.5,
      fontFace: "Sarabun",
      fontSize: 12,
      color: "94A3B8",
      align: "center",
    });
  }

  // Right 30% Concise Executive Summary Box
  sl1.addShape(pptx.ShapeType.roundRect, {
    x: 8.5,
    y: 3.02,
    w: 4.33,
    h: 3.88,
    fill: { color: "071638" },
    line: { color: "FFD000", pt: 1.2 },
  });
  sl1.addText("ประเด็นสำคัญ (Key Takeaways)", {
    x: 8.72,
    y: 3.18,
    w: 3.9,
    h: 0.36,
    fontFace: "Sarabun",
    fontSize: 13.5,
    bold: true,
    color: "FFD000",
    margin: 0,
  });
  const dcPct =
    kpis.total_reply_events > 0
      ? Math.round((kpis.total_dc_events / kpis.total_reply_events) * 100)
      : 0;
  sl1.addText(
    [
      {
        text: `1. ร้อยละ ${dcPct}% ของผลตอบกลับมาจากกลุ่ม Data Center (${fmt(kpis.datacenter_providers)} แห่ง) ซึ่งมักมีการปล่อยเช่าช่วงต่อ\n\n`,
        options: { fontSize: 11.5, color: "F8FAFC" },
      },
      {
        text: `2. ระบุตัวตนผู้เช่าช่วง/ผู้ใช้ได้แล้ว ${fmt(kpis.total_identified_entities)} ราย เชื่อมโยง ${fmt(kpis.total_cases)} คดี\n\n`,
        options: { fontSize: 11.5, color: "F8FAFC" },
      },
      {
        text: `3. พบ Access IP ขั้นที่ 2 ในไทย ${fmt(kpis.total_hop2_thai)} จุด พร้อมออกหมายเรียกต่อทันที`,
        options: { fontSize: 11.5, bold: true, color: "FDE047" },
      },
    ],
    {
      x: 8.72,
      y: 3.68,
      w: 3.9,
      h: 3.05,
      fontFace: "Sarabun",
      valign: "top",
      margin: 0,
    }
  );

  // ==================== SLIDE 2: TOP ISP / DATA CENTER BAR CHART ====================
  const sl2 = pptx.addSlide();
  addFrame(
    sl2,
    2,
    "เปรียบเทียบปริมาณผลตอบกลับแยกตาม ISP / Data Center",
    "จัดลำดับผู้ให้บริการที่มีการตอบกลับสูงสุด พร้อมจำนวนผู้เช่าช่วงและจุดเชื่อมโยง Hop-2"
  );

  const topProvs = providers.slice(0, 8);
  sl2.addShape(pptx.ShapeType.roundRect, {
    x: 0.5,
    y: 1.4,
    w: 8.45,
    h: 5.45,
    fill: { color: "0A1D45" },
    line: { color: "1D3A78", pt: 1 },
  });
  if (topProvs.length > 0) {
    sl2.addChart(
      pptx.ChartType.bar,
      [
        {
          name: "จำนวนรายการตอบกลับ",
          labels: topProvs.map((p) => p.isp_name.slice(0, 26)),
          values: topProvs.map((p) => p.reply_events),
        },
        {
          name: "Access IP ขั้นที่ 2 (Hop-2)",
          labels: topProvs.map((p) => p.isp_name.slice(0, 26)),
          values: topProvs.map((p) => p.hop2_count),
        },
      ],
      {
        x: 0.7,
        y: 1.55,
        w: 8.05,
        h: 5.15,
        barDir: "bar",
        chartColors: ["38BDF8", "F59E0B"],
        showLegend: true,
        legendPos: "t",
        legendColor: "E2E8F0",
        legendFontSize: 10,
        catAxisLabelColor: "E2E8F0",
        catAxisLabelFontSize: 10,
        valAxisLabelColor: "94A3B8",
        valAxisLabelFontSize: 9,
        showValue: true,
        dataLabelColor: "FFFFFF",
        dataLabelFontSize: 9,
      }
    );
  }

  // Right summary callouts (30%)
  sl2.addShape(pptx.ShapeType.roundRect, {
    x: 9.15,
    y: 1.4,
    w: 3.68,
    h: 5.45,
    fill: { color: "071638" },
    line: { color: "8B5CF6", pt: 1.2 },
  });
  sl2.addText("สรุปรายเจ้าเด่น", {
    x: 9.35,
    y: 1.58,
    w: 3.3,
    h: 0.35,
    fontFace: "Sarabun",
    fontSize: 13.5,
    bold: true,
    color: "FFD000",
    margin: 0,
  });
  const topLines = topProvs.slice(0, 6).map((p) => ({
    text: `• ${p.isp_name}\n   ${fmt(p.unique_ips)} IP · ผู้เช่าช่วง ${fmt(p.identified_entities_count)} ราย${
      p.hop2_thai_count > 0 ? ` · ขอไทยต่อ ${fmt(p.hop2_thai_count)}` : ""
    }\n`,
    options: { fontSize: 10.5, color: p.is_datacenter ? "DDD6FE" : "E2E8F0" },
  }));
  sl2.addText(topLines.length ? topLines : [{ text: "ไม่มีข้อมูล", options: { color: "94A3B8" } }], {
    x: 9.35,
    y: 2.02,
    w: 3.3,
    h: 4.65,
    fontFace: "Sarabun",
    valign: "top",
    margin: 0,
  });

  // ==================== SLIDE 3: VISUAL FLOW DIAGRAM (DATA CENTER -> SUB-LESSOR -> HOP-2) ====================
  const sl3 = pptx.addSlide();
  addFrame(
    sl3,
    3,
    "แผนผังเส้นทางผู้เช่าช่วง Data Center → Access IP ขั้นที่ 2",
    "แสดงการไล่สายจาก IP ต้นทาง → ผู้เช่าช่วงที่ได้รับตอบกลับ → IP ที่เชื่อมเข้ามาใช้งานจริง (Hop-2)"
  );

  // Column headers
  const flowCols = [
    { x: 0.5, w: 3.55, label: "1. IP ต้นทาง (Data Center / ISP)", color: "7C3AED" },
    { x: 4.55, w: 3.85, label: "2. ผู้เช่าช่วง / ผู้ใช้บริการ", color: "059669" },
    { x: 8.9, w: 3.93, label: "3. Access IP ขั้นที่ 2 (ปลายทางสืบต่อ)", color: "D97706" },
  ];
  flowCols.forEach((c) => {
    sl3.addShape(pptx.ShapeType.roundRect, {
      x: c.x,
      y: 1.38,
      w: c.w,
      h: 0.42,
      fill: { color: c.color },
      line: { color: c.color, pt: 0 },
    });
    sl3.addText(c.label, {
      x: c.x + 0.1,
      y: 1.43,
      w: c.w - 0.2,
      h: 0.32,
      fontFace: "Sarabun",
      fontSize: 11,
      bold: true,
      color: "FFFFFF",
      align: "center",
      margin: 0,
    });
  });

  const flowItems = hop2.slice(0, 5);
  if (flowItems.length === 0) {
    sl3.addText("ยังไม่มีข้อมูล Access IP ขั้นที่ 2 ในระบบ", {
      x: 1.5,
      y: 3.6,
      w: 10.3,
      h: 0.6,
      fontFace: "Sarabun",
      fontSize: 16,
      color: "94A3B8",
      align: "center",
    });
  } else {
    flowItems.forEach((h, i) => {
      const y = 1.98 + i * 0.98;
      // Box 1: Source ISP + IP
      sl3.addShape(pptx.ShapeType.roundRect, {
        x: 0.5,
        y,
        w: 3.55,
        h: 0.84,
        fill: { color: "0A1D45" },
        line: { color: "8B5CF6", pt: 1.2 },
      });
      sl3.addText(`${h.source_isp}\n${h.source_ip}${h.source_port ? `:${h.source_port}` : ""}`, {
        x: 0.62,
        y: y + 0.08,
        w: 3.3,
        h: 0.68,
        fontFace: "Sarabun",
        fontSize: 10.5,
        bold: true,
        color: "E2E8F0",
        valign: "middle",
        margin: 0,
      });

      // Arrow 1 -> 2
      sl3.addText("➔", {
        x: 4.08,
        y: y + 0.2,
        w: 0.44,
        h: 0.44,
        fontSize: 18,
        bold: true,
        color: "FFD000",
        align: "center",
        margin: 0,
      });

      // Box 2: Sub-lessor
      sl3.addShape(pptx.ShapeType.roundRect, {
        x: 4.55,
        y,
        w: 3.85,
        h: 0.84,
        fill: { color: "0A1D45" },
        line: { color: "10B981", pt: 1.2 },
      });
      const subContact = [h.entity_phone, h.entity_email].filter(Boolean).join(" · ");
      const repStr =
        h.entity_representatives && h.entity_representatives.length > 0
          ? `ดำเนินการแทน: ${h.entity_representatives.join(", ")}`
          : "";
      sl3.addText(
        [
          { text: `${h.entity_name.slice(0, 42)}\n`, options: { fontSize: 10, bold: true, color: "A7F3D0" } },
          ...(repStr
            ? [{ text: `${repStr.slice(0, 46)}\n`, options: { fontSize: 9.5, bold: true, color: "67E8F9" } }]
            : []),
          ...(subContact
            ? [{ text: subContact.slice(0, 46), options: { fontSize: 8.5, color: "CBD5E1" } }]
            : []),
        ],
        {
          x: 4.67,
          y: y + 0.05,
          w: 3.6,
          h: 0.74,
          fontFace: "Sarabun",
          valign: "middle",
          margin: 0,
        }
      );

      // Arrow 2 -> 3
      sl3.addText("➔", {
        x: 8.43,
        y: y + 0.2,
        w: 0.44,
        h: 0.44,
        fontSize: 18,
        bold: true,
        color: h.is_thai_hop2 ? "FFD000" : "38BDF8",
        align: "center",
        margin: 0,
      });

      // Box 3: Hop-2 Access IP
      sl3.addShape(pptx.ShapeType.roundRect, {
        x: 8.9,
        y,
        w: 3.93,
        h: 0.84,
        fill: { color: h.is_thai_hop2 ? "2B1F06" : "071638" },
        line: { color: h.is_thai_hop2 ? "F59E0B" : "38BDF8", pt: 1.5 },
      });
      const hop2Meta = `${h.access_isp || h.access_network || "ไม่ระบุ ISP"} · ${
        h.access_ip_country || "ไม่ระบุประเทศ"
      }`;
      sl3.addText(
        `${h.access_ip}${h.access_remote_port ? `:${h.access_remote_port}` : ""}${
          h.is_thai_hop2 ? "  [ขอไทยต่อ]" : "  [ตปท.]"
        }\n${hop2Meta.slice(0, 48)}`,
        {
          x: 9.02,
          y: y + 0.08,
          w: 3.7,
          h: 0.68,
          fontFace: "Sarabun",
          fontSize: 10,
          bold: true,
          color: h.is_thai_hop2 ? "FDE047" : "BAE6FD",
          valign: "middle",
          margin: 0,
        }
      );
    });
  }

  // ==================== SLIDE 4: THAI HOP-2 FOLLOW-UP TARGETS ====================
  const sl4 = pptx.addSlide();
  addFrame(
    sl4,
    4,
    "รายการ Access IP ขั้นที่ 2 ในประเทศไทย (เป้าหมายขอข้อมูลต่อ)",
    `พบทั้งหมด ${fmt(kpis.total_hop2_thai)} จุดในไทย — แสดงรายการสำคัญที่พร้อมออกหมายเรียกพยานเอกสารเพิ่มเติม`
  );

  const thaiHops = hop2.filter((h) => h.is_thai_hop2).slice(0, 8);
  const tableRows: PptxGenJS.TableRow[] = [
    [
      { text: "#", options: { bold: true, color: "05112B", fill: { color: "FFD000" }, align: "center" } },
      { text: "ISP ต้นทาง / ผู้เช่าช่วง (ผู้ดำเนินการแทน)", options: { bold: true, color: "05112B", fill: { color: "FFD000" } } },
      { text: "Access IP : Port (Hop-2)", options: { bold: true, color: "05112B", fill: { color: "FFD000" } } },
      { text: "วันเวลา (UTC+7)", options: { bold: true, color: "05112B", fill: { color: "FFD000" } } },
      { text: "ISP ปลายทาง (ไทย)", options: { bold: true, color: "05112B", fill: { color: "FFD000" } } },
      { text: "Case ID", options: { bold: true, color: "05112B", fill: { color: "FFD000" } } },
    ],
    ...(thaiHops.length
      ? thaiHops.map((h, i) => {
          const repLine =
            h.entity_representatives && h.entity_representatives.length > 0
              ? `\nดำเนินการแทน: ${h.entity_representatives.join(", ").slice(0, 34)}`
              : "";
          return [
            { text: String(i + 1), options: { align: "center" as const, color: "CBD5E1" } },
            { text: `${h.source_isp} / ${h.entity_name.slice(0, 26)}${repLine}`, options: { color: "FFFFFF" } },
            { text: `${h.access_ip}${h.access_remote_port ? `:${h.access_remote_port}` : ""}`, options: { bold: true, color: "FDE047" } },
            { text: h.access_datetime_local || "-", options: { color: "6EE7B7" } },
            { text: h.access_isp || h.access_network || "-", options: { color: "BAE6FD" } },
            { text: h.tpo_code || "-", options: { color: "F8FAFC" } },
          ];
        })
      : [
          [
            {
              text: "ยังไม่มีรายการ Access IP ขั้นที่ 2 ในประเทศไทย",
              options: { colspan: 6, align: "center" as const, color: "94A3B8" },
            },
          ],
        ]),
  ];

  sl4.addTable(tableRows, {
    x: 0.5,
    y: 1.45,
    w: 12.33,
    colW: [0.55, 3.2, 2.35, 2.05, 2.58, 1.6],
    fontFace: "Sarabun",
    fontSize: 10,
    fill: { color: "0A1D45" },
    border: { type: "solid", pt: 0.5, color: "1D3A78" },
    rowH: 0.56,
    valign: "middle",
  });

  // ==================== SLIDE 5: COMMANDER ACTION PLAN ====================
  const sl5 = pptx.addSlide();
  addFrame(
    sl5,
    5,
    "ข้อเสนอแนะและแนวทางดำเนินการขั้นต่อไป",
    "แบ่งสายปฏิบัติการเป็น 2 ช่องทางชัดเจน เพื่อเสนอผู้บังคับบัญชาพิจารณาอนุมัติ"
  );

  // Track 1: Thai Subpoena
  sl5.addShape(pptx.ShapeType.roundRect, {
    x: 0.5,
    y: 1.5,
    w: 5.95,
    h: 4.9,
    fill: { color: "0A1D45" },
    line: { color: "F59E0B", pt: 2 },
  });
  sl5.addText("สายที่ 1: เร่งออกหมายเรียกในประเทศไทย (Priority สูง)", {
    x: 0.75,
    y: 1.72,
    w: 5.45,
    h: 0.42,
    fontFace: "Sarabun",
    fontSize: 15,
    bold: true,
    color: "FFD000",
    margin: 0,
  });
  sl5.addText(`${fmt(kpis.total_hop2_thai)} จุด`, {
    x: 0.75,
    y: 2.28,
    w: 5.45,
    h: 0.85,
    fontFace: "Sarabun",
    fontSize: 40,
    bold: true,
    color: "FFFFFF",
    margin: 0,
  });
  sl5.addText(
    "• ออกหมายเรียกพยานเอกสารเพิ่มเติมไปยัง ISP ไทยปลายทางทันที (AIS / TRUE / DTAC / NT / 3BB)\n\n" +
      "• แนบ Log จาก Data Center และช่วงเวลา UTC+7 เพื่อระบุตัวผู้ใช้จริงหลังผู้เช่าช่วง\n\n" +
      "• ดำเนินการก่อนครบกำหนดอายุ Log (20 วันสำหรับมือถือ TRUE/DTAC, 90 วันสำหรับ ISP ทั่วไป)",
    {
      x: 0.75,
      y: 3.3,
      w: 5.45,
      h: 2.85,
      fontFace: "Sarabun",
      fontSize: 12,
      color: "E2E8F0",
      valign: "top",
      margin: 0,
    }
  );

  // Track 2: Foreign / MLAT
  sl5.addShape(pptx.ShapeType.roundRect, {
    x: 6.88,
    y: 1.5,
    w: 5.95,
    h: 4.9,
    fill: { color: "0A1D45" },
    line: { color: "38BDF8", pt: 2 },
  });
  sl5.addText("สายที่ 2: ประสานต่างประเทศ / ตรวจสอบช่องทางชำระเงิน", {
    x: 7.13,
    y: 1.72,
    w: 5.45,
    h: 0.42,
    fontFace: "Sarabun",
    fontSize: 15,
    bold: true,
    color: "38BDF8",
    margin: 0,
  });
  sl5.addText(`${fmt(kpis.total_hop2_foreign)} จุด`, {
    x: 7.13,
    y: 2.28,
    w: 5.45,
    h: 0.85,
    fontFace: "Sarabun",
    fontSize: 40,
    bold: true,
    color: "FFFFFF",
    margin: 0,
  });
  sl5.addText(
    "• ตรวจสอบข้อมูลการชำระเงิน (Payment / เลขที่บัญชี) ของผู้เช่าช่วงควบคู่กัน\n\n" +
      "• พิจารณาประสานความร่วมมือระหว่างประเทศ (MLAT / KODEX / Law Enforcement Portal)\n\n" +
      "• เชื่อมโยงข้อมูลอีเมล เบอร์โทร และเลขบัญชีกับคดีอื่นในระบบสืบโยงข้ามเคส",
    {
      x: 7.13,
      y: 3.3,
      w: 5.45,
      h: 2.85,
      fontFace: "Sarabun",
      fontSize: 12,
      color: "E2E8F0",
      valign: "top",
      margin: 0,
    }
  );

  const buf = (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
  const filename = `ISP_Replies_Executive_Slides_${new Date().toISOString().slice(0, 10)}.pptx`;
  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      "content-type":
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
}
