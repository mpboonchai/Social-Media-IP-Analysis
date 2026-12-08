"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlarmClock,
  Search,
  RefreshCw,
  FileText,
  Download,
  AlertTriangle,
  Zap,
  CheckSquare,
} from "lucide-react";
import type {
  ExpiryCaseSummaryItem,
  ExpiryUrgencyEventItem,
} from "@/app/api/urgency/expiry/route";
import { formatDateDMY, formatDateTimeDMY } from "@/lib/date-format";
import { IP_CATEGORY_META } from "@/lib/ip-category";
import CaseIdLinks from "./CaseIdLinks";
import SubpoenaBatchModal from "./SubpoenaBatchModal";

interface UrgencyKpis {
  total_urgent_events: number;
  critical_3d_events: number;
  truedtac_20d_events: number;
  standard_90d_events: number;
  at_risk_cases: number;
  window_7d_events: number;
}

interface Props {
  isAdmin?: boolean;
  onOpenCaseDossier?: (caseId: string) => void;
  onSubpoenaCommitted?: () => void;
}

function fmt(n?: number | null): string {
  return Number(n || 0).toLocaleString("th-TH");
}

function csvEscape(v: unknown): string {
  const s = String(v ?? "");
  return `"${s.replace(/"/g, '""')}"`;
}

export default function ExpiryUrgencyView({
  isAdmin = false,
  onOpenCaseDossier,
  onSubpoenaCommitted,
}: Props) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [kpis, setKpis] = useState<UrgencyKpis | null>(null);
  const [caseSummaries, setCaseSummaries] = useState<ExpiryCaseSummaryItem[]>([]);
  const [events, setEvents] = useState<ExpiryUrgencyEventItem[]>([]);

  // Filter controls:
  // - TRUE/DTAC (20d): alert immediately by default (warnDays20 = 20)
  // - Other ISPs (90d): alert in the last 30 days before 90-day expiry (age >= 60d, warnDays90 = 30)
  const [warnDays20, setWarnDays20] = useState<number>(20);
  const [warnDays90, setWarnDays90] = useState<number>(30);
  const [caseWindowOnly, setCaseWindowOnly] = useState<boolean>(true);
  const [thaiOnly, setThaiOnly] = useState<boolean>(true);
  const [scammerOnly, setScammerOnly] = useState<boolean>(false);
  const [policyFilter, setPolicyFilter] = useState<"all" | "20D_TRUEDTAC" | "90D_STANDARD" | "crit_3d">("all");
  const [search, setSearch] = useState("");

  // Batch subpoena selection
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [subpoenaOpen, setSubpoenaOpen] = useState(false);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError("");
    setSelectedKeys([]);
    try {
      const qs = new URLSearchParams({
        warn_days_20: String(warnDays20),
        warn_days_90: String(warnDays90),
        case_window_only: String(caseWindowOnly),
        thai_only: String(thaiOnly),
        ...(scammerOnly ? { scammer_only: "true" } : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
      });
      const res = await fetch(`/api/urgency/expiry?${qs.toString()}`, { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error || `โหลดคิวด่วนไม่สำเร็จ (${res.status})`);
        return;
      }
      setKpis(body.kpis || null);
      setCaseSummaries(body.case_summaries || []);
      setEvents(body.events || []);
    } catch {
      setError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้");
    } finally {
      setLoading(false);
    }
  }, [warnDays20, warnDays90, caseWindowOnly, thaiOnly, scammerOnly, search]);

  useEffect(() => {
    const t = setTimeout(loadQueue, 200);
    return () => clearTimeout(t);
  }, [loadQueue]);

  const visibleEvents = events.filter((ev) => {
    if (policyFilter === "crit_3d") return ev.days_left <= 3;
    if (policyFilter === "20D_TRUEDTAC") return ev.retention_policy === "20D_TRUEDTAC";
    if (policyFilter === "90D_STANDARD") return ev.retention_policy === "90D_STANDARD";
    return true;
  });

  function selectCritical3d() {
    const crit = visibleEvents.filter((e) => e.days_left <= 3).map((e) => e.record_key);
    setSelectedKeys(crit.length > 0 ? crit : visibleEvents.map((e) => e.record_key));
  }

  function exportUrgencyCsv() {
    const headers = [
      "เหลือเวลาอีก (วัน)",
      "วันหมดอายุ Log",
      "เกณฑ์จัดเก็บ",
      "วัน-เวลาเชื่อมต่อ (UTC+7)",
      "IP Address",
      "Port",
      "กลุ่มประเภท IP",
      "ผู้ให้บริการ (ISP)",
      "แพลตฟอร์ม",
      "เพจ / บัญชี",
      "เลข Case ID (TPO)",
      "INST ID",
      "วันที่รับแจ้ง",
      "ตรงช่วง 7 วัน",
    ];
    const rows = visibleEvents.map((e) => [
      e.days_left,
      e.expires_on,
      e.retention_policy === "20D_TRUEDTAC" ? "TRUE/DTAC มือถือ (20 วัน)" : "มาตรฐาน พ.ร.บ.คอมฯ (90 วัน)",
      e.local_time,
      e.ip,
      e.port ?? "",
      e.ip_category_short,
      e.isp_normalized || e.network,
      e.platform,
      e.account,
      e.tpo_code,
      e.inst_id,
      e.reported_date,
      e.highlight === "reported_day" ? "ตรงวันรับแจ้ง" : e.highlight === "window_7d" ? "ช่วง ±3 วัน" : "",
    ]);
    const csv = "\ufeff" + [headers, ...rows].map((r) => r.map(csvEscape).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Urgent_Expiring_IPs_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4 text-xs">
      {/* 5 Clickable Urgency KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => setPolicyFilter((p) => (p === "crit_3d" ? "all" : "crit_3d"))}
          className={`text-left rounded-xl bg-[#0a1d45] border p-3.5 transition ${
            policyFilter === "crit_3d"
              ? "border-rose-400 ring-1 ring-rose-400"
              : "border-rose-500/60 hover:border-rose-400"
          }`}
        >
          <div className="text-[11px] text-rose-300 font-bold flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5" /> วิกฤตสุด (เหลือ ≤ 3 วัน)
          </div>
          <div className="text-2xl font-extrabold text-rose-400 font-mono mt-1">
            {fmt(kpis?.critical_3d_events)}
          </div>
          <div className="text-[11px] text-rose-200/80 mt-0.5">ต้องออกหมายทันทีวันนี้</div>
        </button>

        <button
          type="button"
          onClick={() => setPolicyFilter((p) => (p === "20D_TRUEDTAC" ? "all" : "20D_TRUEDTAC"))}
          className={`text-left rounded-xl bg-[#0a1d45] border p-3.5 transition ${
            policyFilter === "20D_TRUEDTAC"
              ? "border-sky-400 ring-1 ring-sky-400"
              : "border-sky-500/50 hover:border-sky-400"
          }`}
        >
          <div className="text-[11px] text-sky-300 font-bold">
            📱 TRUE/DTAC (กรอบ 20 วัน — เตือนทันที)
          </div>
          <div className="text-2xl font-extrabold text-sky-300 font-mono mt-1">
            {fmt(kpis?.truedtac_20d_events)}
          </div>
          <div className="text-[11px] text-sky-200/90 mt-0.5">
            {warnDays20 >= 20
              ? "แจ้งเตือนไว้เลยทุกเคสที่ยังไม่เกิน 20 วัน"
              : `เหลือเวลาไม่เกิน ${warnDays20} วัน`}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setPolicyFilter((p) => (p === "90D_STANDARD" ? "all" : "90D_STANDARD"))}
          className={`text-left rounded-xl bg-[#0a1d45] border p-3.5 transition ${
            policyFilter === "90D_STANDARD"
              ? "border-amber-400 ring-1 ring-amber-400"
              : "border-amber-500/50 hover:border-amber-400"
          }`}
        >
          <div className="text-[11px] text-amber-300 font-bold">
            🏠 AIS / เน็ตบ้าน / IDC (กรอบ 90 วัน)
          </div>
          <div className="text-2xl font-extrabold text-amber-300 font-mono mt-1">
            {fmt(kpis?.standard_90d_events)}
          </div>
          <div className="text-[11px] text-amber-200/90 mt-0.5">
            {warnDays90 === 30
              ? "30 วันสุดท้าย ก่อนครบกำหนด 90 วัน (ผ่านไป ≥ 60 วัน)"
              : `${warnDays90} วันสุดท้าย ก่อนครบกำหนด 90 วัน`}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setPolicyFilter("all")}
          className={`text-left rounded-xl bg-[#0a1d45] border p-3.5 transition ${
            policyFilter === "all"
              ? "border-[#ffd000] ring-1 ring-[#ffd000]"
              : "border-[#1d3a78] hover:border-blue-400"
          }`}
        >
          <div className="text-[11px] text-blue-300">รวมรายการที่ต้องรีบออกหมาย</div>
          <div className="text-2xl font-extrabold text-white font-mono mt-1">
            {fmt(kpis?.total_urgent_events)}
          </div>
          <div className="text-[11px] text-[#ffd000] mt-0.5">
            ตรงช่วงวันก่อเหตุ {fmt(kpis?.window_7d_events)} รายการ
          </div>
        </button>

        <div className="col-span-2 sm:col-span-1 rounded-xl bg-[#0a1d45] border border-emerald-500/40 p-3.5">
          <div className="text-[11px] text-emerald-300">จำนวนคดีที่อยู่ในข่ายแจ้งเตือน</div>
          <div className="text-2xl font-extrabold text-emerald-300 font-mono mt-1">
            {fmt(kpis?.at_risk_cases)}{" "}
            <span className="text-xs font-normal">คดี</span>
          </div>
          <div className="text-[11px] text-blue-200/80 mt-0.5">ยังไม่ได้ออกหมายเรียก</div>
        </div>
      </div>

      {/* Controls & Quick Batch Subpoena Toolbar */}
      <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-sky-200 font-semibold">
              <span>เกณฑ์ TRUE/DTAC (20 วัน):</span>
              <select
                value={warnDays20}
                onChange={(e) => setWarnDays20(Number(e.target.value))}
                className="px-2 py-1 rounded-lg bg-[#05112b] border border-sky-400/50 text-[#ffd000] font-bold"
              >
                <option value={20}>แจ้งเตือนไว้เลยทันที (≤ 20 วัน)</option>
                <option value={15}>15 วันสุดท้าย ก่อนครบ 20 วัน</option>
                <option value={10}>10 วันสุดท้าย ก่อนครบ 20 วัน</option>
                <option value={7}>7 วันสุดท้าย ก่อนครบ 20 วัน</option>
                <option value={5}>5 วันสุดท้าย ก่อนครบ 20 วัน</option>
              </select>
            </label>

            <label className="inline-flex items-center gap-1.5 text-amber-200 font-semibold">
              <span>เกณฑ์ ISP อื่น (ครบ 90 วัน):</span>
              <select
                value={warnDays90}
                onChange={(e) => setWarnDays90(Number(e.target.value))}
                className="px-2 py-1 rounded-lg bg-[#05112b] border border-amber-400/50 text-[#ffd000] font-bold"
              >
                <option value={30}>30 วันสุดท้าย ก่อนครบกำหนด 90 วัน (ผ่านไป ≥ 60 วัน)</option>
                <option value={21}>21 วันสุดท้าย ก่อนครบกำหนด 90 วัน</option>
                <option value={15}>15 วันสุดท้าย ก่อนครบกำหนด 90 วัน</option>
                <option value={7}>7 วันสุดท้าย ก่อนครบกำหนด 90 วัน</option>
                <option value={45}>45 วันสุดท้าย ก่อนครบกำหนด 90 วัน</option>
                <option value={60}>60 วันสุดท้าย ก่อนครบกำหนด 90 วัน</option>
                <option value={90}>แจ้งเตือนทันทีทุกเคส (≤ 90 วัน)</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && visibleEvents.some((e) => e.retention_policy === "20D_TRUEDTAC") && (
              <button
                type="button"
                onClick={() =>
                  setSelectedKeys(
                    visibleEvents
                      .filter((e) => e.retention_policy === "20D_TRUEDTAC")
                      .map((e) => e.record_key)
                  )
                }
                className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold flex items-center gap-1.5 shadow"
              >
                📱 เลือก TRUE/DTAC ทั้งหมด
              </button>
            )}
            {isAdmin && visibleEvents.length > 0 && (
              <button
                type="button"
                onClick={selectCritical3d}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold flex items-center gap-1.5 shadow"
              >
                <Zap className="w-3.5 h-3.5" /> เลือกด่วนวิกฤต (≤ 3 วัน)
              </button>
            )}
            {isAdmin && selectedKeys.length > 0 && (
              <button
                type="button"
                onClick={() => setSubpoenaOpen(true)}
                className="px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-extrabold flex items-center gap-1.5 shadow-lg ring-2 ring-[#ffd000]/60"
              >
                <FileText className="w-3.5 h-3.5" /> ออกหมายเรียกทันที ({fmt(selectedKeys.length)} รายการ)
              </button>
            )}
            <button
              type="button"
              onClick={loadQueue}
              disabled={loading}
              className="px-3 py-1.5 rounded-lg bg-[#10285e] hover:bg-[#17367d] border border-[#274b9c] text-blue-100 flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#ffd000] ${loading ? "animate-spin" : ""}`} />
              รีเฟรช
            </button>
            <button
              type="button"
              onClick={exportUrgencyCsv}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> ส่งออก CSV ({fmt(visibleEvents.length)})
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-[#1d3a78]/60">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-blue-300 absolute left-3 top-2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหาเลข Case ID, INST, ชื่อเพจ/บัญชี, IP, ISP..."
              className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-white placeholder-blue-300/60 focus:outline-none focus:border-[#ffd000]"
            />
          </div>

          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#ffd000]/15 border border-[#ffd000]/50 text-[#ffd000] font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={caseWindowOnly}
              onChange={(e) => setCaseWindowOnly(e.target.checked)}
              className="accent-[#ffd000]"
            />
            <span>เฉพาะช่วงวันก่อเหตุ 7 วัน (±3 วัน)</span>
          </label>

          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-950/60 border border-emerald-400/50 text-emerald-200 font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={thaiOnly}
              onChange={(e) => setThaiOnly(e.target.checked)}
              className="accent-emerald-400"
            />
            <span>เฉพาะ ISP ในไทย (ออกหมายได้จริง)</span>
          </label>

          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-950/50 border border-rose-500/40 text-rose-200 font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={scammerOnly}
              onChange={(e) => setScammerOnly(e.target.checked)}
              className="accent-rose-400"
            />
            <span>เฉพาะเคส Scammer</span>
          </label>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-950/80 border border-rose-500/60 px-4 py-3 text-rose-200">
          {error}
        </div>
      )}

      {/* Quick At-Risk Cases Strip (1-Click Select Whole Case for Subpoena!) */}
      {!loading && caseSummaries.length > 0 && (
        <div className="rounded-xl bg-[#0a1d45] border border-amber-500/40 p-3.5 space-y-2.5">
          <div className="font-bold text-amber-300 flex items-center gap-1.5">
            <AlarmClock className="w-4 h-4" />
            สรุปรายคดีที่ต้องรีบออกหมายก่อน Log หมดอายุ ({fmt(caseSummaries.length)} คดีแรก — คลิกเพื่อเลือก IP ทั้งคดี)
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2 max-h-52 overflow-y-auto pr-1">
            {caseSummaries.slice(0, 18).map((cs) => (
              <div
                key={cs.case_key}
                className="rounded-lg bg-[#05112b] border border-[#1d3a78] px-3 py-2 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold font-mono shrink-0 ${
                        cs.min_days_left <= 3
                          ? "bg-rose-600 text-white"
                          : "bg-amber-500 text-[#05112b]"
                      }`}
                    >
                      เหลือ {cs.min_days_left} วัน
                    </span>
                    <div className="truncate">
                      {cs.tpo_code || cs.inst_id ? (
                        <CaseIdLinks
                          value={cs.tpo_code || cs.inst_id}
                          onOpen={onOpenCaseDossier}
                        />
                      ) : (
                        <span className="text-white font-semibold truncate">{cs.accounts[0]}</span>
                      )}
                    </div>
                  </div>
                  <div className="text-[11px] text-blue-200 truncate mt-0.5">
                    {cs.accounts.join(" / ")} · {fmt(cs.unique_ips)} IP ({fmt(cs.urgent_events)} รายการ)
                  </div>
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedKeys((prev) => [...new Set([...prev, ...cs.record_keys])]);
                    }}
                    className="px-2 py-1 rounded bg-[#133273] hover:bg-[#1a4399] text-[#ffd000] font-bold text-[11px] shrink-0 flex items-center gap-1"
                    title="ติ๊กเลือก IP ทั้งหมดของคดีนี้เพื่อออกหมายเรียก"
                  >
                    <CheckSquare className="w-3 h-3" /> เลือกคดีนี้
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Urgency Queue Table */}
      <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse whitespace-nowrap">
            <thead className="bg-[#05112b] text-blue-200 border-b border-[#ffd000]/40">
              <tr>
                {isAdmin && (
                  <th className="px-2.5 py-3 text-center w-9">
                    <input
                      type="checkbox"
                      checked={
                        visibleEvents.length > 0 &&
                        visibleEvents.every((e) => selectedKeys.includes(e.record_key))
                      }
                      onChange={(ev) => {
                        if (ev.target.checked) {
                          setSelectedKeys(visibleEvents.map((e) => e.record_key));
                        } else {
                          setSelectedKeys([]);
                        }
                      }}
                      className="accent-[#ffd000] cursor-pointer"
                    />
                  </th>
                )}
                <th className="px-3 py-3 text-center text-rose-300">เหลือเวลา</th>
                <th className="px-3 py-3">เกณฑ์เก็บ Log / วันหมดอายุ</th>
                <th className="px-3 py-3">วัน-เวลาเชื่อมต่อ (UTC+7)</th>
                <th className="px-3 py-3 text-[#ffd000]">IP Address</th>
                <th className="px-2.5 py-3 text-center">Port</th>
                <th className="px-3 py-3">กลุ่ม / ผู้ให้บริการ ISP</th>
                <th className="px-3 py-3">เลข Case ID / วันรับแจ้ง</th>
                <th className="px-3 py-3">เพจ / บัญชีโซเชียล</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#163066]">
              {loading ? (
                <tr>
                  <td colSpan={isAdmin ? 9 : 8} className="py-16 text-center text-sm text-blue-200">
                    กำลังคำนวณอายุ Log 20 วัน (TRUE/DTAC) และ 90 วัน (ISP มาตรฐาน)...
                  </td>
                </tr>
              ) : visibleEvents.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 9 : 8} className="py-14 text-center text-emerald-300 font-semibold">
                    ✅ ไม่มีรายการ IP ที่ใกล้หมดอายุตามเงื่อนไขที่เลือก (หรือออกหมายเรียกครบแล้ว!)
                  </td>
                </tr>
              ) : (
                visibleEvents.map((ev, idx) => {
                  const catMeta = IP_CATEGORY_META[ev.network_category] || IP_CATEGORY_META.UNKNOWN;
                  const badgeCountdown =
                    ev.days_left === 0
                      ? "bg-rose-600 text-white border border-rose-300 animate-pulse font-extrabold"
                      : ev.days_left <= 3
                      ? "bg-rose-600/95 text-white font-extrabold"
                      : ev.days_left <= 7
                      ? "bg-amber-500 text-[#05112b] font-extrabold"
                      : "bg-sky-900 text-sky-200 border border-sky-400/50 font-bold";

                  const rowCls =
                    ev.days_left <= 3
                      ? "bg-[#3b1522] hover:bg-[#4d1b2c] border-l-4 border-l-rose-500"
                      : ev.highlight === "reported_day"
                      ? "bg-[#4c1d2a] hover:bg-[#5f2434] border-l-4 border-l-rose-400"
                      : ev.highlight === "window_7d"
                      ? "bg-[#3d3312] hover:bg-[#4e4117] border-l-4 border-l-amber-400"
                      : idx % 2 === 0
                      ? "bg-[#0a1d45] hover:bg-[#122b63]/80"
                      : "bg-[#081738] hover:bg-[#122b63]/80";

                  return (
                    <tr key={ev.record_key} className={`${rowCls} transition-colors`}>
                      {isAdmin && (
                        <td className="px-2.5 py-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={selectedKeys.includes(ev.record_key)}
                            onChange={(c) => {
                              if (c.target.checked) {
                                setSelectedKeys((p) => [...p, ev.record_key]);
                              } else {
                                setSelectedKeys((p) => p.filter((k) => k !== ev.record_key));
                              }
                            }}
                            className="accent-[#ffd000] cursor-pointer"
                          />
                        </td>
                      )}
                      <td className="px-3 py-2.5 text-center">
                        <span className={`px-2.5 py-0.5 rounded-full font-mono text-[11px] inline-block ${badgeCountdown}`}>
                          {ev.days_left === 0 ? "หมดวันนี้!" : `เหลือ ${ev.days_left} วัน`}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-white">
                          {ev.retention_policy === "20D_TRUEDTAC" ? (
                            <span className="text-sky-300">📱 TRUE/DTAC (20 วัน)</span>
                          ) : (
                            <span className="text-amber-200">🏠 มาตรฐาน (90 วัน)</span>
                          )}
                        </div>
                        <div className="text-[10px] font-mono text-blue-300">
                          หมดอายุ: {formatDateDMY(ev.expires_on)} (ผ่านมา {ev.age_days} วัน)
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-blue-100">
                        {formatDateTimeDMY(ev.local_time)}
                      </td>
                      <td className="px-3 py-2.5 font-mono font-bold text-[#ffd000]">{ev.ip}</td>
                      <td className="px-2.5 py-2.5 font-mono text-center text-blue-200">
                        {ev.port ?? "—"}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${catMeta.badgeCls}`}>
                            {catMeta.shortLabel}
                          </span>
                          <span className="text-white font-semibold truncate max-w-[160px]" title={ev.network}>
                            {ev.isp_normalized || ev.network}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div>
                          {ev.tpo_code ? (
                            <CaseIdLinks value={ev.tpo_code} onOpen={onOpenCaseDossier} />
                          ) : ev.inst_id ? (
                            <CaseIdLinks
                              value={ev.inst_id}
                              onOpen={onOpenCaseDossier}
                              className="text-slate-200 hover:text-[#ffd000]"
                            />
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </div>
                        {ev.reported_date && (
                          <div className="text-[10px] font-mono text-rose-200">
                            รับแจ้ง: {formatDateDMY(ev.reported_date)}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 max-w-[230px] truncate" title={ev.account}>
                        <span className="px-1.5 py-0.5 rounded bg-[#133273] text-[#ffd000] font-semibold mr-1.5 text-[10px]">
                          {ev.platform}
                        </span>
                        <span className="text-white font-medium">{ev.account}</span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <SubpoenaBatchModal
        open={subpoenaOpen}
        recordKeys={selectedKeys}
        onClose={() => setSubpoenaOpen(false)}
        onCommitted={() => {
          setSelectedKeys([]);
          loadQueue();
          onSubpoenaCommitted?.();
        }}
      />
    </div>
  );
}
