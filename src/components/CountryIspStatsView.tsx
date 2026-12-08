"use client";

import React, { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";

interface BarItem {
  label: string;
  value: number;
}

interface DateRangeInfo {
  filter_date_from: string;
  filter_date_to: string;
  filter_reported_from: string;
  filter_reported_to: string;
  min_event_date: string;
  max_event_date: string;
  min_reported_date: string;
  max_reported_date: string;
}

interface AnalyticsSummary {
  total_events: number;
  raw_total_events?: number;
  unique_ips?: number;
  unique_accounts?: number;
  shared_ips?: number;
  th_events: number;
  foreign_events: number;
  th_events_pct: number;
  foreign_events_pct: number;
  unique_case_ids: number;
  th_cases: number;
  foreign_cases: number;
  country_cases_sum: number;
  th_cases_pct: number;
  foreign_cases_pct: number;
}

interface AnalyticsPayload {
  summary: AnalyticsSummary;
  date_range?: DateRangeInfo;
  country_by_events: BarItem[];
  country_by_cases: BarItem[];
  isp_by_events: BarItem[];
  isp_by_cases: BarItem[];
}

const fmt = (n: number | undefined) => Number(n || 0).toLocaleString("th-TH");

const THAI_MONTHS_FULL = [
  "มกราคม",
  "กุมภาพันธ์",
  "มีนาคม",
  "เมษายน",
  "พฤษภาคม",
  "มิถุนายน",
  "กรกฎาคม",
  "สิงหาคม",
  "กันยายน",
  "ตุลาคม",
  "พฤศจิกายน",
  "ธันวาคม",
];

function formatThaiFullDate(iso?: string): string {
  const m = String(iso || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "";
  const yearBe = Number(m[1]) + 543;
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  const monthStr = THAI_MONTHS_FULL[monthIdx] || m[2];
  return `${day} ${monthStr} ${yearBe}`;
}

function buildFullThaiReportedRange(dr?: DateRangeInfo): string {
  if (!dr) return "";
  const repFrom = dr.filter_reported_from || dr.min_reported_date;
  const repTo = dr.filter_reported_to || dr.max_reported_date;
  if (repFrom && repTo) {
    const s = formatThaiFullDate(repFrom);
    const e = formatThaiFullDate(repTo);
    if (!s && !e) return "";
    return s === e ? s : `${s} – ${e}`;
  }
  if (repFrom) {
    const s = formatThaiFullDate(repFrom);
    return s ? `ตั้งแต่ ${s}` : "";
  }
  if (repTo) {
    const e = formatThaiFullDate(repTo);
    return e ? `ถึง ${e}` : "";
  }
  return "";
}

const BAR_COLORS = [
  "#2563eb", // Blue
  "#8b5cf6", // Purple
  "#d97706", // Gold/Orange
  "#eab308", // Yellow
  "#dc2626", // Red
  "#16a34a", // Green
  "#65a30d", // Olive
  "#9333ea", // Deep Purple
  "#0284c7", // Sky
  "#0d9488", // Teal
];

function PresentationBarChart({
  items,
  unit,
}: {
  items: BarItem[];
  unit: string;
}) {
  const rawMax = Math.max(1, ...items.map((i) => i.value));
  // Nice rounded top tick for clean Y-axis
  const step = Math.max(1, Math.ceil(rawMax / 5));
  const yMax = step * 5;
  const ticks = [yMax, step * 4, step * 3, step * 2, step, 0];

  return (
    <div className="w-full overflow-x-auto">
      <div className="min-w-[540px] pt-5 pb-2 px-2">
        <div className="flex gap-2">
          {/* Y-axis ticks */}
          <div className="flex flex-col justify-between items-end pr-2 h-56 text-[10px] font-mono font-semibold text-slate-600 select-none shrink-0">
            {ticks.map((t, i) => (
              <span key={i} className="leading-none">
                {fmt(t)}
              </span>
            ))}
          </div>

          {/* Plot area with horizontal grid lines + bars */}
          <div className="relative flex-1 h-56 border-b-2 border-slate-300">
            {/* Horizontal grid lines */}
            <div className="absolute inset-0 flex flex-col justify-between pointer-events-none">
              {ticks.map((_, i) => (
                <div
                  key={i}
                  className={`w-full ${
                    i === ticks.length - 1 ? "" : "border-t border-slate-200"
                  }`}
                />
              ))}
            </div>

            {/* Bars */}
            <div className="relative z-10 h-full flex items-end gap-2 sm:gap-3 px-2">
              {items.length === 0 ? (
                <div className="w-full text-center text-slate-500 text-xs self-center">
                  ไม่มีข้อมูล
                </div>
              ) : (
                items.map((item, idx) => {
                  const pct = Math.max(2, Math.min(100, (item.value / yMax) * 100));
                  return (
                    <div
                      key={item.label}
                      className="flex-1 flex flex-col items-center h-full justify-end min-w-0"
                    >
                      <span className="text-[11px] font-mono font-extrabold text-slate-900 mb-1 leading-none">
                        {fmt(item.value)}
                      </span>
                      <div
                        className="w-full max-w-[44px] rounded-t-md transition-all shadow-sm"
                        style={{
                          height: `${pct}%`,
                          backgroundColor: BAR_COLORS[idx % BAR_COLORS.length],
                        }}
                        title={`${item.label}: ${fmt(item.value)} ${unit}`}
                      />
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Angled X-axis Labels (matching i2/Excel presentation chart style) */}
        <div className="flex gap-2 mt-1.5">
          <div className="pr-2 w-10 shrink-0" />
          <div className="flex-1 flex gap-2 sm:gap-3 px-2 h-24">
            {items.map((item) => (
              <div
                key={item.label}
                className="flex-1 relative min-w-0"
                title={item.label}
              >
                <div
                  className="origin-top-right -rotate-[38deg] text-right text-[10px] font-bold text-slate-700 leading-tight whitespace-nowrap overflow-hidden text-ellipsis max-w-[115px] absolute right-1/2 top-1"
                >
                  {item.label}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function ThForeignDonutLight({
  total,
  subtitle,
  thVal,
  thPct,
  foreignVal,
  foreignPct,
  unit,
}: {
  total: number;
  subtitle: string;
  thVal: number;
  thPct: number;
  foreignVal: number;
  foreignPct: number;
  unit: string;
}) {
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const thDash = (Math.min(100, Math.max(0, thPct)) / 100) * circumference;

  return (
    <div className="flex flex-col items-center justify-center gap-2.5 shrink-0 w-full sm:w-48 border-t sm:border-t-0 sm:border-l border-slate-200 pt-3 sm:pt-0 sm:pl-3">
      <div className="relative w-32 h-32">
        <svg viewBox="0 0 108 108" className="w-full h-full -rotate-90">
          <circle cx="54" cy="54" r={radius} fill="none" stroke="#f59e0b" strokeWidth="15" />
          <circle
            cx="54"
            cy="54"
            r={radius}
            fill="none"
            stroke="#1d4ed8"
            strokeWidth="15"
            strokeDasharray={`${thDash} ${circumference - thDash}`}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
          <span className="text-base font-extrabold text-slate-900 leading-tight">
            {fmt(total)}
          </span>
          <span className="text-[10px] text-slate-500 font-semibold">{subtitle}</span>
        </div>
      </div>
      <div className="space-y-1 text-[11px] w-full bg-white border border-slate-200 rounded-lg p-2">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-slate-700 font-semibold">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#1d4ed8] inline-block" /> Thailand
          </span>
          <span className="font-mono font-bold text-slate-900">
            {thPct}% ({fmt(thVal)} {unit})
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-slate-700 font-semibold">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#f59e0b] inline-block" /> Foreign
          </span>
          <span className="font-mono font-bold text-amber-700">
            {foreignPct}% ({fmt(foreignVal)} {unit})
          </span>
        </div>
      </div>
    </div>
  );
}

function PresentationChartCard({
  title,
  dateRangeLabel,
  summary,
  footnote,
  children,
}: {
  title: string;
  dateRangeLabel: string;
  summary?: AnalyticsSummary;
  footnote: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl bg-gradient-to-b from-[#17329c] to-[#0f226d] border border-[#2b4ec4] p-4 sm:p-5 shadow-xl flex flex-col gap-3">
      {/* Centered Black Title Banner + Full Thai Date + 5 Summary Stats */}
      <div className="text-center space-y-1.5">
        <div className="inline-block bg-[#050b1f] px-4 py-1 rounded-md shadow">
          <h3 className="text-sm sm:text-base font-extrabold text-white tracking-wide">
            {title}
          </h3>
        </div>

        {dateRangeLabel && (
          <div className="text-sm sm:text-base font-extrabold text-white">
            {dateRangeLabel}
          </div>
        )}

        {summary && (
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs sm:text-[13px] text-blue-100 font-semibold pt-0.5">
            <span>
              IP event <strong className="font-mono text-white">{fmt(summary.raw_total_events ?? summary.total_events)}</strong>
            </span>
            <span>
              IP ไม่ซ้ำ <strong className="font-mono text-[#ffd000]">{fmt(summary.unique_ips)}</strong>
            </span>
            <span>
              บัญชี <strong className="font-mono text-white">{fmt(summary.unique_accounts)}</strong>
            </span>
            <span>
              เคส TPO <strong className="font-mono text-[#ffd000]">{fmt(summary.unique_case_ids)}</strong>
            </span>
            <span>
              IP ที่หลายบัญชีใช้ร่วมกัน <strong className="font-mono text-white">{fmt(summary.shared_ips)}</strong>
            </span>
          </div>
        )}
      </div>

      {/* Light Rounded Chart Canvas */}
      <div className="rounded-2xl bg-[#f4f6fb] p-3 sm:p-4 shadow-inner">
        {children}
      </div>

      {/* Footer Note */}
      <p className="text-[11px] text-blue-100/90 leading-relaxed px-1">
        {footnote}
      </p>
    </div>
  );
}

export default function CountryIspStatsView({ filterQuery }: { filterQuery: string }) {
  const [stats, setStats] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [uniqueIpOnly, setUniqueIpOnly] = useState(false);

  async function loadStats() {
    setLoading(true);
    try {
      const qs = new URLSearchParams(filterQuery);
      if (uniqueIpOnly) qs.set("unique_ip_only", "true");
      const res = await fetch(`/api/analytics?${qs.toString()}`, { cache: "no-store" });
      if (res.ok) {
        setStats(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadStats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterQuery, uniqueIpOnly]);

  const s = stats?.summary;
  const dateRangeLabel = buildFullThaiReportedRange(stats?.date_range);
  const ipMetricBadge = uniqueIpOnly ? "Unique IP" : "IP Event";
  const ipMetricUnit = uniqueIpOnly ? "IP" : "events";

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[10px] tracking-widest text-[#ffd000] font-bold">
            COUNTRY & ISP INTELLIGENCE (TOP 10)
          </p>
          <h2 className="text-sm sm:text-base font-bold text-white">
            สถิติประเทศและเครือข่าย ISP 10 อันดับแรก — แยกตามจำนวน {ipMetricBadge} และ Case ID
          </h2>
          <p className="text-[11px] text-blue-200/80">
            * ระบบแยกรหัส Case ID ที่คั่นด้วย / (เช่น L69081110077 / L69081110063 นับเป็น 2 เคส) · รวมชื่อเครือข่ายเดียวกัน (เช่น ReadyIDC) และแยก AIS Mobile vs AIS Fibre ออกจากกันชัดเจน
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition ${
              uniqueIpOnly
                ? "bg-sky-900/70 border-sky-400 text-sky-200 ring-1 ring-sky-400/60"
                : "bg-[#05112b] border-[#244894] text-blue-200 hover:border-sky-400/60"
            }`}
            title="ติ๊กเพื่อคำนวณสถิติโดยนับเฉพาะ IP Address ที่ไม่ซ้ำกัน (ตัด IP ที่ใช้งานซ้ำออก)"
          >
            <input
              type="checkbox"
              checked={uniqueIpOnly}
              onChange={(e) => setUniqueIpOnly(e.target.checked)}
              className="accent-sky-400 cursor-pointer"
            />
            <span>เฉพาะ IP Address ไม่ซ้ำ (Unique IP)</span>
          </label>
          <button
            type="button"
            onClick={loadStats}
            className="px-3 py-1.5 rounded-lg bg-[#0f2454] hover:bg-[#163475] border border-[#244894] text-xs text-[#ffd000] flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> คำนวณใหม่
          </button>
        </div>
      </div>

      {loading && !stats ? (
        <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-12 text-center text-sm text-[#ffd000]">
          กำลังประมวลผลสถิติ 10 อันดับประเทศและ ISP จากฐานข้อมูล TiDB Cloud...
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {/* Panel 1: Country by IP Event / Unique IP */}
          <PresentationChartCard
            title={`ประเทศที่พบมากที่สุด (${ipMetricBadge})`}
            dateRangeLabel={dateRangeLabel}
            summary={s}
            footnote={`${ipMetricBadge} = ${
              uniqueIpOnly
                ? "จำนวน IP Address สาธารณะที่ไม่ซ้ำกัน"
                : "จำนวนครั้งที่ใช้งาน IP สาธารณะ"
            } · ไม่นับประเทศที่ไม่ทราบ · กราฟแท่งแสดง 10 ประเทศที่มี ${ipMetricBadge} มากที่สุด`}
          >
            <div className="flex flex-col sm:flex-row items-center gap-3">
              <div className="flex-1 w-full min-w-0">
                <PresentationBarChart
                  items={stats?.country_by_events || []}
                  unit={ipMetricUnit}
                />
              </div>
              <ThForeignDonutLight
                total={s?.total_events || 0}
                subtitle={ipMetricBadge}
                thVal={s?.th_events || 0}
                thPct={s?.th_events_pct || 0}
                foreignVal={s?.foreign_events || 0}
                foreignPct={s?.foreign_events_pct || 0}
                unit={ipMetricUnit}
              />
            </div>
          </PresentationChartCard>

          {/* Panel 2: Country by Case ID */}
          <PresentationChartCard
            title="ประเทศที่พบมากที่สุด (Case ID / เคส TPO)"
            dateRangeLabel={dateRangeLabel}
            summary={s}
            footnote="Case ID = จำนวนเคส TPO ที่ไม่ซ้ำกันในแต่ละประเทศ (แยกรหัสเคสที่คั่นด้วย /) · กราฟแท่งแสดง 10 ประเทศที่มีจำนวนเคสมากที่สุด"
          >
            <div className="flex flex-col sm:flex-row items-center gap-3">
              <div className="flex-1 w-full min-w-0">
                <PresentationBarChart
                  items={stats?.country_by_cases || []}
                  unit="เคส"
                />
              </div>
              <ThForeignDonutLight
                total={s?.country_cases_sum || 0}
                subtitle="เคส (นับตามประเทศ)"
                thVal={s?.th_cases || 0}
                thPct={s?.th_cases_pct || 0}
                foreignVal={s?.foreign_cases || 0}
                foreignPct={s?.foreign_cases_pct || 0}
                unit="เคส"
              />
            </div>
          </PresentationChartCard>

          {/* Panel 3: Top 10 Normalized ISP by IP Event / Unique IP */}
          <PresentationChartCard
            title={`ผู้ให้บริการที่พบมากที่สุด (${ipMetricBadge})`}
            dateRangeLabel={dateRangeLabel}
            summary={s}
            footnote={`${ipMetricBadge} = ${
              uniqueIpOnly
                ? "จำนวน IP Address สาธารณะที่ไม่ซ้ำกัน"
                : "จำนวนครั้งที่ใช้งาน IP สาธารณะ"
            } · รวมเครือข่ายผู้ให้บริการเดียวกัน (เช่น ReadyIDC) และแยก AIS Mobile vs AIS Fibre · กราฟแท่งแสดง 10 ผู้ให้บริการที่มี ${ipMetricBadge} มากที่สุด`}
          >
            <PresentationBarChart
              items={stats?.isp_by_events || []}
              unit={ipMetricUnit}
            />
          </PresentationChartCard>

          {/* Panel 4: Top 10 Normalized ISP by Case ID */}
          <PresentationChartCard
            title="ผู้ให้บริการที่พบมากที่สุด (Case ID / เคส TPO)"
            dateRangeLabel={dateRangeLabel}
            summary={s}
            footnote="Case ID = จำนวนเคส TPO ที่ไม่ซ้ำกันในแต่ละผู้ให้บริการ · รวมเครือข่ายผู้ให้บริการเดียวกัน และแยก AIS Mobile vs AIS Fibre · กราฟแท่งแสดง 10 ผู้ให้บริการที่มีเคสมากที่สุด"
          >
            <PresentationBarChart
              items={stats?.isp_by_cases || []}
              unit="เคส"
            />
          </PresentationChartCard>
        </div>
      )}
    </div>
  );
}
