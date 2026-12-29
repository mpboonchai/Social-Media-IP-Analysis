"use client";

import React, { useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Presentation,
  LayoutGrid,
  ArrowRight,
  AlertTriangle,
  Globe,
  Copy,
  Check,
  Loader2,
  FileText,
  ChevronDown,
} from "lucide-react";
import type {
  Hop2AccessItem,
  IspReplyProviderSummary,
} from "@/app/api/intelligence/isp-replies/route";
import { formatDateTimeDMY } from "@/lib/date-format";

interface SlideKpis {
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
}

interface Props {
  kpis: SlideKpis;
  providers: IspReplyProviderSummary[];
  hop2List: Hop2AccessItem[];
  executiveBriefText: string;
}

function fmt(n?: number | null): string {
  return Number(n || 0).toLocaleString("th-TH");
}

function DonutChart({
  segments,
  centerValue,
  centerLabel,
}: {
  segments: Array<{ label: string; value: number; color: string }>;
  centerValue: string;
  centerLabel: string;
}) {
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  const r = 54;
  const c = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative w-40 h-40">
        <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90">
          <circle cx="70" cy="70" r={r} fill="none" stroke="#13295c" strokeWidth="18" />
          {total > 0 &&
            segments.map((seg) => {
              const frac = Math.max(0, seg.value) / total;
              const dash = frac * c;
              const el = (
                <circle
                  key={seg.label}
                  cx="70"
                  cy="70"
                  r={r}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth="18"
                  strokeDasharray={`${dash} ${c - dash}`}
                  strokeDashoffset={-offset}
                />
              );
              offset += dash;
              return el;
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
          <span className="text-xl font-extrabold text-white font-mono leading-none">
            {centerValue}
          </span>
          <span className="text-[10px] text-blue-200 mt-1">{centerLabel}</span>
        </div>
      </div>
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-[11px]">
        {segments.map((seg) => {
          const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
          return (
            <div key={seg.label} className="flex items-center gap-1.5 text-slate-200">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: seg.color }}
              />
              <span>
                {seg.label}: <strong className="font-mono text-white">{pct}%</strong> ({fmt(seg.value)})
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const SLIDE_TITLES = [
  "1. ภาพรวมผู้บริหาร",
  "2. สัดส่วนราย ISP / IDC",
  "3. แผนผังผู้เช่าช่วง → Hop-2",
  "4. แผนสั่งการขอข้อมูลต่อ",
];

export default function IspRepliesSlideDeck({
  kpis,
  providers,
  hop2List,
  executiveBriefText,
}: Props) {
  const [slideIdx, setSlideIdx] = useState(0);
  const [showAllSlides, setShowAllSlides] = useState(false);
  const [downloadingPptx, setDownloadingPptx] = useState(false);
  const [pptxError, setPptxError] = useState("");
  const [showRawText, setShowRawText] = useState(false);
  const [copiedText, setCopiedText] = useState(false);

  const nonDcEvents = Math.max(0, kpis.total_reply_events - kpis.total_dc_events);
  const dcPct =
    kpis.total_reply_events > 0
      ? Math.round((kpis.total_dc_events / kpis.total_reply_events) * 100)
      : 0;

  const topProviders = useMemo(() => providers.slice(0, 7), [providers]);
  const maxProvEvents = useMemo(
    () => Math.max(1, ...topProviders.map((p) => p.reply_events)),
    [topProviders]
  );

  const topFlowChains = useMemo(() => hop2List.slice(0, 5), [hop2List]);
  const thaiHops = useMemo(() => hop2List.filter((h) => h.is_thai_hop2), [hop2List]);
  const foreignCountries = useMemo(() => {
    const map = new Map<string, number>();
    for (const h of hop2List) {
      if (h.is_thai_hop2) continue;
      const c = h.access_ip_country || "ไม่ระบุประเทศ";
      map.set(c, (map.get(c) || 0) + 1);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
  }, [hop2List]);

  const thaiTargetIsps = useMemo(() => {
    const map = new Map<string, number>();
    for (const h of thaiHops) {
      const isp = h.access_isp || h.access_network || "ไม่ระบุ ISP ไทย";
      map.set(isp, (map.get(isp) || 0) + 1);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
  }, [thaiHops]);

  async function handleDownloadPptx() {
    setDownloadingPptx(true);
    setPptxError("");
    try {
      const res = await fetch("/api/intelligence/isp-replies/pptx", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kpis,
          providers,
          hop2_followups: hop2List,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setPptxError(`สร้างไฟล์ PowerPoint ไม่สำเร็จ: ${err.error || res.status}`);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ISP_Replies_Executive_Slides_${new Date().toISOString().slice(0, 10)}.pptx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setPptxError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อสร้าง PowerPoint ได้");
    } finally {
      setDownloadingPptx(false);
    }
  }

  function renderSlideFrame(num: number, title: string, subtitle: string, content: React.ReactNode) {
    return (
      <div
        key={num}
        className="rounded-2xl bg-[#05112b] border-2 border-[#1d3a78] overflow-hidden shadow-2xl print:break-after-page"
      >
        {/* Top gold bar */}
        <div className="h-1.5 bg-gradient-to-r from-[#ffd000] via-amber-400 to-[#ffd000]" />
        <div className="p-5 sm:p-6 space-y-5">
          {/* Slide Header */}
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#163066] pb-3">
            <div>
              <div className="text-[10px] font-bold tracking-widest text-[#ffd000] uppercase">
                ANTI CYBER SCAM CENTER · กก.2 บก.ปอท. · รายงานผู้บังคับบัญชา
              </div>
              <h3 className="text-lg sm:text-xl font-extrabold text-white mt-0.5">{title}</h3>
              <p className="text-xs text-blue-200/90 mt-0.5">{subtitle}</p>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-[#0a1d45] border border-[#244894] font-mono text-[11px] text-[#ffd000] font-bold">
              สไลด์ {num} / 4
            </span>
          </div>
          {content}
        </div>
      </div>
    );
  }

  const slides = [
    /* ==================== SLIDE 1: EXECUTIVE SNAPSHOT ==================== */
    renderSlideFrame(
      1,
      "ภาพรวมผลตอบกลับจากผู้ให้บริการอินเทอร์เน็ต (ISP / Data Center)",
      "สัดส่วนภาพรวม 70% กราฟและตัวเลขสำคัญ · 30% ประเด็นสรุปสำหรับผู้บังคับบัญชา",
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Visual 70% (8 cols) */}
        <div className="lg:col-span-8 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl bg-[#0a1d45] border border-sky-400/50 p-3.5 text-center">
              <div className="text-[11px] text-sky-200">ISP / IDC ตอบกลับ</div>
              <div className="text-2xl font-extrabold text-white font-mono mt-1">
                {fmt(kpis.total_providers)}
              </div>
              <div className="text-[10px] text-violet-300 mt-0.5">
                Data Center {fmt(kpis.datacenter_providers)} แห่ง
              </div>
            </div>
            <div className="rounded-xl bg-[#0a1d45] border border-emerald-400/50 p-3.5 text-center">
              <div className="text-[11px] text-emerald-200">ระบุตัวตนได้</div>
              <div className="text-2xl font-extrabold text-emerald-400 font-mono mt-1">
                {fmt(kpis.total_identified_entities)}
              </div>
              <div className="text-[10px] text-blue-200 mt-0.5">ราย / ผู้เช่าช่วง</div>
            </div>
            <div className="rounded-xl bg-[#0a1d45] border border-violet-400/50 p-3.5 text-center">
              <div className="text-[11px] text-violet-200">กลุ่มเช่าช่วง IDC</div>
              <div className="text-2xl font-extrabold text-violet-300 font-mono mt-1">
                {dcPct}%
              </div>
              <div className="text-[10px] text-blue-200 mt-0.5">{fmt(kpis.total_dc_events)} รายการ</div>
            </div>
            <div className="rounded-xl bg-[#0a1d45] border border-[#ffd000]/70 p-3.5 text-center">
              <div className="text-[11px] text-amber-200">ขอหมายไทยต่อ</div>
              <div className="text-2xl font-extrabold text-[#ffd000] font-mono mt-1">
                {fmt(kpis.total_hop2_thai)}
              </div>
              <div className="text-[10px] text-amber-200/90 mt-0.5">จุด (Hop-2 ในไทย)</div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-4">
            <DonutChart
              centerValue={`${dcPct}%`}
              centerLabel="Data Center"
              segments={[
                { label: "Data Center / IDC", value: kpis.total_dc_events, color: "#8b5cf6" },
                { label: "ISP เน็ตบ้าน/มือถือ", value: nonDcEvents, color: "#38bdf8" },
              ]}
            />
            <DonutChart
              centerValue={fmt(kpis.total_hop2_records)}
              centerLabel="Hop-2 ทั้งหมด"
              segments={[
                { label: "ในไทย (ขอต่อได้)", value: kpis.total_hop2_thai, color: "#f59e0b" },
                { label: "ต่างประเทศ/อื่น", value: kpis.total_hop2_foreign, color: "#38bdf8" },
              ]}
            />
          </div>
        </div>

        {/* Concise Text 30% (4 cols) */}
        <div className="lg:col-span-4 rounded-xl bg-[#071638] border border-[#ffd000]/50 p-4 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="text-xs font-extrabold text-[#ffd000] uppercase tracking-wider">
              สรุปประเด็นหลัก (3 ข้อ)
            </div>
            <ul className="space-y-3 text-xs sm:text-sm text-slate-100 leading-relaxed">
              <li className="flex items-start gap-2">
                <span className="w-5 h-5 rounded-full bg-violet-600/40 border border-violet-400 text-violet-200 text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                  1
                </span>
                <span>
                  <strong className="text-violet-200">{dcPct}%</strong> ของผลตอบกลับอยู่ในกลุ่ม{" "}
                  <strong>Data Center</strong> ที่มีการปล่อยเช่าช่วงต่อ
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="w-5 h-5 rounded-full bg-emerald-600/40 border border-emerald-400 text-emerald-200 text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                  2
                </span>
                <span>
                  ระบุตัวตนผู้ใช้/ผู้เช่าช่วงได้แล้ว{" "}
                  <strong className="text-emerald-300">{fmt(kpis.total_identified_entities)} ราย</strong>{" "}
                  ครอบคลุม {fmt(kpis.total_cases)} คดี
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="w-5 h-5 rounded-full bg-amber-500/30 border border-amber-400 text-[#ffd000] text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                  3
                </span>
                <span>
                  พบ <strong className="text-[#ffd000]">Access IP ขั้นที่ 2 ในไทย {fmt(kpis.total_hop2_thai)} จุด</strong>{" "}
                  พร้อมออกหมายเรียกต่อทันที
                </span>
              </li>
            </ul>
          </div>
          <div className="rounded-lg bg-[#05112b] border border-[#1d3a78] px-3 py-2 text-[11px] text-blue-200">
            รวมข้อมูลตอบกลับ {fmt(kpis.total_reply_events)} รายการ · {fmt(kpis.unique_ips)} IP ไม่ซ้ำ
          </div>
        </div>
      </div>
    ),

    /* ==================== SLIDE 2: TOP ISP / DATA CENTER BAR CHART ==================== */
    renderSlideFrame(
      2,
      "สัดส่วนผลตอบกลับแยกตามผู้ให้บริการ (ISP & Data Center)",
      "เปรียบเทียบปริมาณการตอบกลับ สีม่วง = กลุ่ม Data Center (ปล่อยเช่าช่วง) · สีฟ้า = ISP ทั่วไป",
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Visual 70% Horizontal Bar Chart */}
        <div className="lg:col-span-8 rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-4 space-y-3">
          {topProviders.length === 0 ? (
            <div className="py-12 text-center text-blue-300 text-sm">ยังไม่มีข้อมูลผลตอบกลับ</div>
          ) : (
            topProviders.map((p) => {
              const pct = Math.max(4, Math.round((p.reply_events / maxProvEvents) * 100));
              const hopPct =
                p.hop2_count > 0 ? Math.max(3, Math.round((p.hop2_count / maxProvEvents) * 100)) : 0;
              return (
                <div key={p.isp_name} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                          p.is_datacenter ? "bg-violet-400" : "bg-sky-400"
                        }`}
                      />
                      <span className="font-bold text-white truncate">{p.isp_name}</span>
                      {p.is_datacenter && (
                        <span className="px-1.5 py-0.5 rounded bg-violet-600/30 text-violet-200 text-[9px] font-bold shrink-0">
                          IDC
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-[11px] text-slate-200 shrink-0">
                      <strong className="text-white">{fmt(p.reply_events)}</strong> รายการ ·{" "}
                      <span className="text-emerald-300">{fmt(p.identified_entities_count)} ราย</span>
                      {p.hop2_thai_count > 0 && (
                        <span className="ml-1.5 text-[#ffd000] font-bold">
                          (ขอต่อ {fmt(p.hop2_thai_count)})
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="h-4 rounded-full bg-[#05112b] overflow-hidden relative">
                    <div
                      className={`h-full rounded-full transition-all ${
                        p.is_datacenter
                          ? "bg-gradient-to-r from-violet-600 to-fuchsia-500"
                          : "bg-gradient-to-r from-sky-600 to-cyan-400"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                    {hopPct > 0 && (
                      <div
                        className="absolute inset-y-0 left-0 bg-amber-400/80 rounded-full"
                        style={{ width: `${Math.min(pct, hopPct)}%` }}
                        title={`Hop-2: ${p.hop2_count} รายการ`}
                      />
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div className="flex flex-wrap gap-4 pt-2 border-t border-[#163066] text-[10px] text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-2 rounded bg-violet-500 inline-block" /> Data Center / ปล่อยเช่าช่วง
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-2 rounded bg-sky-400 inline-block" /> ISP เน็ตบ้าน / มือถือ
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-2 rounded bg-amber-400 inline-block" /> สัดส่วนที่มี Access IP ขั้นที่ 2
            </span>
          </div>
        </div>

        {/* Concise Text 30% */}
        <div className="lg:col-span-4 rounded-xl bg-[#071638] border border-violet-500/50 p-4 space-y-3">
          <div className="text-xs font-extrabold text-violet-300 uppercase tracking-wider">
            ข้อสังเกตเชิงสืบสวน
          </div>
          <div className="space-y-2.5 text-xs text-slate-100 leading-relaxed">
            <div className="rounded-lg bg-[#05112b] border border-[#1d3a78] p-3">
              <div className="text-[11px] text-violet-300 font-bold">ผู้ให้บริการอันดับ 1</div>
              <div className="text-sm font-extrabold text-white mt-0.5">
                {topProviders[0]?.isp_name || "—"}
              </div>
              <div className="text-[11px] text-blue-200 mt-0.5">
                {topProviders[0]
                  ? `${fmt(topProviders[0].unique_ips)} IP · ${fmt(
                      topProviders[0].identified_entities_count
                    )} ผู้เช่าช่วง/ผู้ใช้`
                  : "—"}
              </div>
            </div>
            <p className="text-slate-200">
              • กลุ่ม <strong className="text-violet-200">Data Center</strong> มักให้เช่า IP ต่อเป็นช่วงๆ
              ทำให้ต้องตรวจสอบ Log การเชื่อมเข้ามาใช้งาน (Access IP) เพื่อตามหาผู้ใช้งานปลายทางจริง
            </p>
            <p className="text-slate-200">
              • กลุ่ม <strong className="text-sky-200">ISP ไทยทั่วไป</strong> สามารถใช้ชื่อและที่อยู่ผู้จดทะเบียนสืบสวนขยายผลต่อได้ทันที
            </p>
          </div>
        </div>
      </div>
    ),

    /* ==================== SLIDE 3: VISUAL FLOW DIAGRAM (DATA CENTER -> SUB-LESSOR -> HOP-2) ==================== */
    renderSlideFrame(
      3,
      "แผนผังเส้นทางผู้เช่าช่วง Data Center → Access IP ขั้นที่ 2",
      "แสดงสายเชื่อมโยง 3 ขั้นตอน เพื่อให้เห็นภาพชัดว่า IP ใดถูกเช่าช่วงและมี IP ใดเชื่อมเข้ามาใช้งานต่อ",
      <div className="space-y-3">
        {/* 3-Column Visual Header */}
        <div className="hidden md:grid grid-cols-[1fr_28px_1.15fr_28px_1.2fr] gap-2 items-center text-center text-[11px] font-bold">
          <div className="rounded-lg bg-violet-700/80 text-white py-1.5 px-2">
            1. IP ต้นทาง (Data Center / ISP)
          </div>
          <div />
          <div className="rounded-lg bg-emerald-700/80 text-white py-1.5 px-2">
            2. ผู้เช่าช่วง / ผู้ใช้บริการ
          </div>
          <div />
          <div className="rounded-lg bg-amber-600/85 text-white py-1.5 px-2">
            3. Access IP ขั้นที่ 2 (เป้าหมายสืบต่อ)
          </div>
        </div>

        {topFlowChains.length === 0 ? (
          <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] py-12 text-center text-blue-300 text-sm">
            ยังไม่มีข้อมูล Access IP ขั้นที่ 2 ในระบบ — เมื่อกรอกช่อง Access IP ในแท็บจัดการแบบ Excel แผนผังจะแสดงอัตโนมัติ
          </div>
        ) : (
          <div className="space-y-2.5">
            {topFlowChains.map((h, i) => (
              <div
                key={`${h.record_key}-${i}`}
                className="grid grid-cols-1 md:grid-cols-[1fr_28px_1.15fr_28px_1.2fr] gap-2 items-center"
              >
                {/* Node 1: Source ISP */}
                <div className="rounded-xl bg-[#0a1d45] border border-violet-400/60 p-3">
                  <div className="text-xs font-bold text-white truncate">{h.source_isp}</div>
                  <div className="font-mono text-[11px] text-violet-300 mt-0.5">
                    {h.source_ip}
                    {h.source_port ? `:${h.source_port}` : ""}
                  </div>
                </div>

                <div className="hidden md:flex justify-center text-[#ffd000]">
                  <ArrowRight className="w-5 h-5" />
                </div>

                {/* Node 2: Sub-lessor */}
                <div className="rounded-xl bg-[#0a1d45] border border-emerald-400/60 p-3">
                  <div className="text-xs font-bold text-emerald-200 truncate" title={h.entity_name}>
                    {h.entity_name}
                  </div>
                  {h.entity_representatives && h.entity_representatives.length > 0 && (
                    <div
                      className="text-[11px] text-cyan-200 font-bold truncate mt-0.5"
                      title={`ดำเนินการแทน: ${h.entity_representatives.join(", ")}`}
                    >
                      ดำเนินการแทน: <span className="text-white">{h.entity_representatives.join(", ")}</span>
                    </div>
                  )}
                  <div className="text-[10px] text-slate-300 font-mono truncate mt-0.5">
                    {[h.entity_phone, h.entity_email].filter(Boolean).join(" · ") || "—"}
                  </div>
                </div>

                <div className="hidden md:flex justify-center text-amber-400">
                  <ArrowRight className="w-5 h-5" />
                </div>

                {/* Node 3: Hop-2 Target */}
                <div
                  className={`rounded-xl p-3 border ${
                    h.is_thai_hop2
                      ? "bg-amber-950/35 border-amber-400/80"
                      : "bg-[#071638] border-sky-400/60"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-extrabold text-[#ffd000]">
                      {h.access_ip}
                      {h.access_remote_port ? `:${h.access_remote_port}` : ""}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold ${
                        h.is_thai_hop2
                          ? "bg-amber-500/30 text-amber-200"
                          : "bg-sky-600/30 text-sky-200"
                      }`}
                    >
                      {h.is_thai_hop2 ? "ขอไทยต่อ" : "ตปท."}
                    </span>
                  </div>
                  <div className="text-[10px] text-sky-200 truncate mt-0.5">
                    {h.access_isp || h.access_network || "ไม่ระบุ ISP"} ·{" "}
                    {h.access_ip_country || "ไม่ระบุประเทศ"}
                    {h.access_datetime_local ? ` · ${formatDateTimeDMY(h.access_datetime_local)}` : ""}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    ),

    /* ==================== SLIDE 4: ACTION PLAN FOR COMMANDER ==================== */
    renderSlideFrame(
      4,
      "แผนดำเนินการขอข้อมูลต่อ (เสนอผู้บังคับบัญชาสั่งการ)",
      "แบ่งงานสืบสวนต่อเป็น 2 สายหลัก ตามเขตอำนาจผู้ให้บริการปลายทาง",
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Track 1: Thai Subpoena */}
        <div className="rounded-2xl bg-gradient-to-b from-amber-950/30 to-[#0a1d45] border-2 border-amber-400/70 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-amber-300 font-extrabold text-sm">
              <AlertTriangle className="w-5 h-5" />
              สายที่ 1: ออกหมายเรียกในไทยต่อ (ด่วน)
            </div>
            <span className="px-3 py-1 rounded-full bg-amber-500/25 border border-amber-400 text-[#ffd000] font-mono text-base font-extrabold">
              {fmt(kpis.total_hop2_thai)} จุด
            </span>
          </div>

          {thaiTargetIsps.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] text-amber-200/90 font-semibold">
                ผู้ให้บริการไทยปลายทางที่ต้องขอต่อ:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {thaiTargetIsps.map(([isp, cnt]) => (
                  <span
                    key={isp}
                    className="px-2.5 py-1 rounded-lg bg-[#05112b] border border-amber-400/40 text-xs text-white"
                  >
                    {isp} <strong className="font-mono text-[#ffd000]">({fmt(cnt)})</strong>
                  </span>
                ))}
              </div>
            </div>
          )}

          <ul className="space-y-2 text-xs text-slate-100 leading-relaxed border-t border-amber-500/25 pt-3">
            <li>• ออกหมายเรียกพยานเอกสารเพิ่มเติมพร้อมระบุ IP + Port + เวลา UTC+7 จาก Log Data Center</li>
            <li>• เร่งรัดก่อนหมดอายุ Log (มือถือ TRUE/DTAC 20 วัน · ISP ทั่วไป 90 วัน)</li>
          </ul>
        </div>

        {/* Track 2: Foreign / MLAT */}
        <div className="rounded-2xl bg-gradient-to-b from-sky-950/30 to-[#0a1d45] border-2 border-sky-400/60 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sky-300 font-extrabold text-sm">
              <Globe className="w-5 h-5" />
              สายที่ 2: ต่างประเทศ / เส้นทางการเงิน
            </div>
            <span className="px-3 py-1 rounded-full bg-sky-500/20 border border-sky-400 text-sky-200 font-mono text-base font-extrabold">
              {fmt(kpis.total_hop2_foreign)} จุด
            </span>
          </div>

          {foreignCountries.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] text-sky-200/90 font-semibold">
                ประเทศปลายทาง Hop-2 ที่พบ:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {foreignCountries.map(([country, cnt]) => (
                  <span
                    key={country}
                    className="px-2.5 py-1 rounded-lg bg-[#05112b] border border-sky-400/40 text-xs text-white"
                  >
                    {country} <strong className="font-mono text-sky-300">({fmt(cnt)})</strong>
                  </span>
                ))}
              </div>
            </div>
          )}

          <ul className="space-y-2 text-xs text-slate-100 leading-relaxed border-t border-sky-500/25 pt-3">
            <li>• ตรวจสอบช่องทางชำระเงิน / เลขบัญชีผู้เช่าช่วงควบคู่กับเส้นทาง IP</li>
            <li>• ประสานความร่วมมือระหว่างประเทศ (MLAT / KODEX Portal) ในคดีมูลค่าความเสียหายสูง</li>
          </ul>
        </div>
      </div>
    ),
  ];

  return (
    <div className="space-y-4">
      {/* Slide Deck Control Toolbar */}
      <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-3 flex flex-wrap items-center justify-between gap-2 text-xs print:hidden">
        <div className="flex flex-wrap items-center gap-1.5">
          {SLIDE_TITLES.map((label, i) => (
            <button
              key={label}
              type="button"
              onClick={() => {
                setShowAllSlides(false);
                setSlideIdx(i);
              }}
              className={`px-2.5 py-1.5 rounded-lg font-bold transition ${
                !showAllSlides && slideIdx === i
                  ? "bg-[#ffd000] text-[#05112b]"
                  : "bg-[#05112b] text-blue-200 hover:bg-[#133273]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAllSlides((v) => !v)}
            className={`px-3 py-1.5 rounded-lg border font-bold flex items-center gap-1.5 ${
              showAllSlides
                ? "bg-sky-600 border-sky-400 text-white"
                : "bg-[#05112b] border-[#244894] text-blue-100 hover:border-[#ffd000]"
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            {showAllSlides ? "ดูทีละสไลด์" : "แสดงครบทุกสไลด์ (พิมพ์ PDF)"}
          </button>

          <button
            type="button"
            onClick={handleDownloadPptx}
            disabled={downloadingPptx}
            className="px-3.5 py-1.5 rounded-lg bg-[#ffd000] hover:bg-[#eab308] text-[#05112b] font-extrabold flex items-center gap-1.5 shadow disabled:opacity-60"
          >
            {downloadingPptx ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Presentation className="w-3.5 h-3.5" />
            )}
            {downloadingPptx ? "กำลังสร้าง PowerPoint..." : "ดาวน์โหลด PowerPoint (.pptx)"}
          </button>
        </div>
      </div>

      {pptxError && (
        <div className="rounded-lg bg-rose-950/60 border border-rose-500/50 px-3 py-2 text-xs text-rose-200">
          {pptxError}
        </div>
      )}

      {/* Active Slide or All Slides */}
      {showAllSlides ? (
        <div className="space-y-5">{slides}</div>
      ) : (
        <div className="space-y-3">
          {slides[slideIdx]}
          <div className="flex items-center justify-between text-xs print:hidden">
            <button
              type="button"
              disabled={slideIdx === 0}
              onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
              className="px-3 py-1.5 rounded-lg bg-[#0a1d45] hover:bg-[#133273] border border-[#244894] text-white font-bold flex items-center gap-1 disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" /> สไลด์ก่อนหน้า
            </button>
            <span className="font-mono text-blue-200">
              สไลด์ {slideIdx + 1} / {slides.length}
            </span>
            <button
              type="button"
              disabled={slideIdx === slides.length - 1}
              onClick={() => setSlideIdx((i) => Math.min(slides.length - 1, i + 1))}
              className="px-3 py-1.5 rounded-lg bg-[#0a1d45] hover:bg-[#133273] border border-[#244894] text-white font-bold flex items-center gap-1 disabled:opacity-40"
            >
              สไลด์ถัดไป <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Collapsible Plain-Text Executive Brief for LINE / Email */}
      <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] overflow-hidden print:hidden">
        <div className="px-4 py-2.5 flex items-center justify-between gap-2 bg-[#071638]">
          <button
            type="button"
            onClick={() => setShowRawText((v) => !v)}
            className="flex items-center gap-2 text-xs font-bold text-blue-200 hover:text-white"
          >
            <ChevronDown className={`w-4 h-4 transition-transform ${showRawText ? "rotate-180" : ""}`} />
            <FileText className="w-3.5 h-3.5 text-emerald-300" />
            ดูข้อความสรุปแบบย่อ (สำหรับส่งทาง LINE / อีเมล)
          </button>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(executiveBriefText).then(() => {
                setCopiedText(true);
                setTimeout(() => setCopiedText(false), 2000);
              });
            }}
            className="px-2.5 py-1 rounded-md bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-bold flex items-center gap-1"
          >
            {copiedText ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
            {copiedText ? "คัดลอกแล้ว!" : "คัดลอกข้อความ"}
          </button>
        </div>
        {showRawText && (
          <pre className="p-4 text-xs text-slate-100 bg-[#05112b] whitespace-pre-wrap font-sans leading-relaxed max-h-72 overflow-y-auto border-t border-[#163066]">
            {executiveBriefText}
          </pre>
        )}
      </div>
    </div>
  );
}
