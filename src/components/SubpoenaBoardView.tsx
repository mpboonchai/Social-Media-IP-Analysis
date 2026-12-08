"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ClipboardCheck,
  Search,
  RefreshCw,
  Download,
  Mail,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Clock,
  ChevronDown,
  ChevronRight,
  Copy,
  Send,
  Calendar,
  X,
} from "lucide-react";
import type {
  SubpoenaBoardLetterItem,
  SubpoenaSlaStatus,
} from "@/app/api/subpoena/board/route";
import { formatDateDMY, formatDateTimeDMY } from "@/lib/date-format";
import CaseIdLinks from "./CaseIdLinks";

interface BoardKpis {
  total_letters: number;
  total_ips: number;
  total_events: number;
  waiting_normal: number;
  overdue_7d: number;
  overdue_14d: number;
  overdue_total: number;
  partial_letters: number;
  completed_letters: number;
  unavailable_letters: number;
  total_followups_logged: number;
  completion_rate_pct: number;
}

interface Props {
  isAdmin?: boolean;
  onOpenCaseDossier?: (caseId: string) => void;
  onStatusUpdated?: () => void;
}

function fmt(n?: number | null): string {
  return Number(n || 0).toLocaleString("th-TH");
}

function csvEscape(v: unknown): string {
  const s = String(v ?? "");
  return `"${s.replace(/"/g, '""')}"`;
}

export default function SubpoenaBoardView({
  isAdmin = false,
  onOpenCaseDossier,
  onStatusUpdated,
}: Props) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [kpis, setKpis] = useState<BoardKpis | null>(null);
  const [ispOptions, setIspOptions] = useState<string[]>([]);
  const [letters, setLetters] = useState<SubpoenaBoardLetterItem[]>([]);

  // Filters
  const [search, setSearch] = useState("");
  const [ispFilter, setIspFilter] = useState("");
  const [slaFilter, setSlaFilter] = useState<
    "all" | "overdue_any" | SubpoenaSlaStatus
  >("all");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [busyLetter, setBusyLetter] = useState<string>("");
  const [toastMsg, setToastMsg] = useState<string>("");

  // Follow-up Modal state
  const [followupTarget, setFollowupTarget] = useState<SubpoenaBoardLetterItem | null>(null);
  const [followupNoteInput, setFollowupNoteInput] = useState("");
  const [copiedField, setCopiedField] = useState("");

  // Edit Date / Note Modal state
  const [metaTarget, setMetaTarget] = useState<SubpoenaBoardLetterItem | null>(null);
  const [metaIssueDate, setMetaIssueDate] = useState("");
  const [metaDueDate, setMetaDueDate] = useState("");
  const [metaNote, setMetaNote] = useState("");

  const loadBoard = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/subpoena/board", { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error || `โหลดข้อมูลไม่สำเร็จ (${res.status})`);
        return;
      }
      setKpis(body.kpis || null);
      setIspOptions(body.isp_options || []);
      setLetters(body.letters || []);
    } catch {
      setError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBoard();
  }, [loadBoard]);

  const filteredLetters = useMemo(() => {
    const q = search.trim().toLowerCase();
    return letters.filter((l) => {
      if (ispFilter && l.isp_display !== ispFilter) return false;
      if (slaFilter === "overdue_any") {
        if (l.sla_status !== "overdue_7d" && l.sla_status !== "overdue_14d") return false;
      } else if (slaFilter !== "all" && l.sla_status !== slaFilter) {
        return false;
      }

      if (q) {
        const hitHeader =
          l.letter_number.toLowerCase().includes(q) ||
          l.official_letter_no.toLowerCase().includes(q) ||
          l.isp_display.toLowerCase().includes(q) ||
          l.followup_note.toLowerCase().includes(q) ||
          l.tpo_codes.some((t) => t.toLowerCase().includes(q)) ||
          l.inst_ids.some((ins) => ins.toLowerCase().includes(q)) ||
          l.accounts.some((a) => a.toLowerCase().includes(q));
        const hitEv = l.events.some(
          (ev) =>
            ev.ip.toLowerCase().includes(q) ||
            ev.entity_name.toLowerCase().includes(q) ||
            ev.result.toLowerCase().includes(q)
        );
        if (!hitHeader && !hitEv) return false;
      }
      return true;
    });
  }, [letters, search, ispFilter, slaFilter]);

  async function handleWholeLetterStatus(
    item: SubpoenaBoardLetterItem,
    status: "replied" | "received" | "requested" | "unavailable"
  ) {
    setBusyLetter(item.letter_number);
    setToastMsg("");
    try {
      const res = await fetch("/api/subpoena/board", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          letter_number: item.letter_number,
          action: "mark_status",
          status,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        setToastMsg(`ผิดพลาด: ${body.error || res.status}`);
        return;
      }
      const label =
        status === "received"
          ? "ได้รับข้อมูลครบทั้งฉบับ"
          : status === "replied"
          ? "ตอบกลับแล้วทั้งฉบับ"
          : status === "unavailable"
          ? "ขอข้อมูลไม่ได้ทั้งฉบับ"
          : "รีเซ็ตเป็นรอผลตอบกลับ";
      setToastMsg(
        `อัปเดตหนังสือ "${item.official_letter_no}" เป็น "${label}" สำเร็จ (${fmt(
          body.updated_rows
        )} รายการ IP)`
      );
      await loadBoard();
      onStatusUpdated?.();
    } finally {
      setBusyLetter("");
    }
  }

  async function handleLogFollowup(item: SubpoenaBoardLetterItem) {
    setBusyLetter(item.letter_number);
    try {
      const defaultNote =
        followupNoteInput.trim() ||
        `ติดตามทวงถามครั้งที่ ${item.followup_count + 1} เมื่อ ${new Date().toLocaleDateString("th-TH")}`;
      const res = await fetch("/api/subpoena/board", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          letter_number: item.letter_number,
          action: "log_followup",
          followup_note: defaultNote,
        }),
      });
      if (res.ok) {
        setToastMsg(`บันทึกประวัติการทวงถามหนังสือ "${item.official_letter_no}" เรียบร้อยแล้ว`);
        setFollowupTarget(null);
        setFollowupNoteInput("");
        await loadBoard();
      }
    } finally {
      setBusyLetter("");
    }
  }

  async function handleSaveMeta(e: React.FormEvent) {
    e.preventDefault();
    if (!metaTarget) return;
    setBusyLetter(metaTarget.letter_number);
    try {
      const res = await fetch("/api/subpoena/board", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          letter_number: metaTarget.letter_number,
          action: "update_meta",
          issue_date: metaIssueDate,
          due_date: metaDueDate,
          followup_note: metaNote,
        }),
      });
      if (res.ok) {
        setToastMsg(`บันทึกวันที่ออกหนังสือและหมายเหตุของ "${metaTarget.official_letter_no}" สำเร็จ`);
        setMetaTarget(null);
        await loadBoard();
      }
    } finally {
      setBusyLetter("");
    }
  }

  function downloadFollowupDocx(letterNo: string) {
    const qs = new URLSearchParams({
      letter_number: letterNo,
      format: "followup_docx",
    });
    window.open(`/api/subpoena/board?${qs.toString()}`, "_blank");
  }

  function copyText(key: string, text: string) {
    navigator.clipboard.writeText(text);
    setCopiedField(key);
    setTimeout(() => setCopiedField(""), 1800);
  }

  function exportBoardCsv() {
    const headers = [
      "เลขหนังสือ (ในระบบ)",
      "เลขหนังสือราชการ",
      "ผู้ให้บริการ (ISP)",
      "เลข Case ID ที่เกี่ยวข้อง",
      "INST ID",
      "เพจ / บัญชีเป้าหมาย",
      "วันที่ออกหนังสือ",
      "วันครบกำหนด (SLA 7 วัน)",
      "รอผลมาแล้ว (วัน)",
      "สถานะ SLA",
      "จำนวน IP ไม่ซ้ำ",
      "รวมรายการ IP",
      "ขอแล้ว",
      "ตอบกลับแล้ว",
      "ได้รับข้อมูลแล้ว",
      "พบข้อมูลผู้จดทะเบียน",
      "จำนวนครั้งที่ทวงถาม",
      "ทวงถามล่าสุด",
      "หมายเหตุการติดตาม",
    ];
    const rows = filteredLetters.map((l) => [
      l.letter_number,
      l.official_letter_no,
      l.isp_display,
      l.tpo_codes.join(" / "),
      l.inst_ids.join(" / "),
      l.accounts.join(" / "),
      l.issue_date,
      l.due_date,
      l.waiting_days,
      l.sla_label,
      l.unique_ips,
      l.total_events,
      l.requested_count,
      l.replied_count,
      l.received_count,
      l.identified_entities,
      l.followup_count,
      l.last_followup_at,
      l.followup_note,
    ]);
    const csv = "\ufeff" + [headers, ...rows].map((r) => r.map(csvEscape).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Subpoena_Tracking_Register_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function slaBadgeStyle(st: SubpoenaSlaStatus): string {
    switch (st) {
      case "overdue_14d":
        return "bg-rose-600 text-white border border-rose-300 shadow";
      case "overdue_7d":
        return "bg-amber-500 text-[#05112b] font-extrabold";
      case "waiting":
        return "bg-sky-900/80 text-sky-200 border border-sky-400/50";
      case "partial":
        return "bg-indigo-900/80 text-indigo-200 border border-indigo-400/50";
      case "completed":
        return "bg-emerald-900/80 text-emerald-200 border border-emerald-400/50";
      case "unavailable":
        return "bg-slate-700/80 text-slate-300 border border-slate-500/40";
    }
  }

  return (
    <div className="space-y-4 text-xs">
      {/* 6 Interactive SLA KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
        <button
          type="button"
          onClick={() => setSlaFilter("all")}
          className={`text-left rounded-xl bg-[#0a1d45] border p-3.5 transition ${
            slaFilter === "all" ? "border-[#ffd000] ring-1 ring-[#ffd000]" : "border-[#1d3a78] hover:border-blue-400"
          }`}
        >
          <div className="text-[11px] text-blue-300">หนังสือหมายเรียกทั้งหมด</div>
          <div className="text-2xl font-extrabold text-white font-mono mt-1">
            {fmt(kpis?.total_letters)}
          </div>
          <div className="text-[11px] text-blue-200/80 mt-0.5">
            รวม {fmt(kpis?.total_ips)} IP ({fmt(kpis?.total_events)} รายการ)
          </div>
        </button>

        <button
          type="button"
          onClick={() => setSlaFilter((p) => (p === "waiting" ? "all" : "waiting"))}
          className={`text-left rounded-xl bg-[#0a1d45] border p-3.5 transition ${
            slaFilter === "waiting" ? "border-sky-400 ring-1 ring-sky-400" : "border-sky-500/40 hover:border-sky-400"
          }`}
        >
          <div className="text-[11px] text-sky-300">รอผลตามกรอบเวลา (≤ 7 วัน)</div>
          <div className="text-2xl font-extrabold text-sky-300 font-mono mt-1">
            {fmt(kpis?.waiting_normal)}
          </div>
          <div className="text-[11px] text-blue-200/80 mt-0.5">ยังไม่ครบกำหนด 7 วัน</div>
        </button>

        <button
          type="button"
          onClick={() => setSlaFilter((p) => (p === "overdue_7d" ? "all" : "overdue_7d"))}
          className={`text-left rounded-xl bg-[#0a1d45] border p-3.5 transition ${
            slaFilter === "overdue_7d"
              ? "border-amber-400 ring-1 ring-amber-400"
              : "border-amber-500/50 hover:border-amber-400"
          }`}
        >
          <div className="text-[11px] text-amber-300 flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" /> เกินกำหนด 7 วัน (8–14 วัน)
          </div>
          <div className="text-2xl font-extrabold text-amber-300 font-mono mt-1">
            {fmt(kpis?.overdue_7d)}
          </div>
          <div className="text-[11px] text-amber-200/80 mt-0.5">ควรเริ่มส่งอีเมลติดตามผล</div>
        </button>

        <button
          type="button"
          onClick={() => setSlaFilter((p) => (p === "overdue_14d" ? "all" : "overdue_14d"))}
          className={`text-left rounded-xl bg-[#0a1d45] border p-3.5 transition ${
            slaFilter === "overdue_14d"
              ? "border-rose-400 ring-1 ring-rose-400"
              : "border-rose-500/60 hover:border-rose-400"
          }`}
        >
          <div className="text-[11px] text-rose-300 flex items-center gap-1 font-bold">
            <AlertTriangle className="w-3.5 h-3.5" /> ค้างตอบ &gt; 14 วัน (ต้องทวงถาม)
          </div>
          <div className="text-2xl font-extrabold text-rose-400 font-mono mt-1">
            {fmt(kpis?.overdue_14d)}
          </div>
          <div className="text-[11px] text-rose-200/80 mt-0.5">คลิกเพื่อกรองออกหนังสือทวงถาม</div>
        </button>

        <button
          type="button"
          onClick={() => setSlaFilter((p) => (p === "completed" ? "all" : "completed"))}
          className={`text-left rounded-xl bg-[#0a1d45] border p-3.5 transition ${
            slaFilter === "completed"
              ? "border-emerald-400 ring-1 ring-emerald-400"
              : "border-emerald-500/40 hover:border-emerald-400"
          }`}
        >
          <div className="text-[11px] text-emerald-300">ได้รับข้อมูลครบแล้ว</div>
          <div className="text-2xl font-extrabold text-emerald-400 font-mono mt-1">
            {fmt(kpis?.completed_letters)}
          </div>
          <div className="text-[11px] text-blue-200/80 mt-0.5">
            สำเร็จ {kpis?.completion_rate_pct ?? 0}% · บางส่วน {fmt(kpis?.partial_letters)} ฉบับ
          </div>
        </button>

        <div className="rounded-xl bg-[#0a1d45] border border-violet-500/40 p-3.5">
          <div className="text-[11px] text-violet-300">บันทึกการทวงถามสะสม</div>
          <div className="text-2xl font-extrabold text-violet-300 font-mono mt-1">
            {fmt(kpis?.total_followups_logged)}{" "}
            <span className="text-xs font-normal">ครั้ง</span>
          </div>
          <div className="text-[11px] text-blue-200/80 mt-0.5">
            ค้างตอบรวม {fmt(kpis?.overdue_total)} ฉบับ
          </div>
        </div>
      </div>

      {/* Filter & Action Toolbar */}
      <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: `ทั้งหมด (${fmt(letters.length)})` },
                { id: "overdue_any", label: `⚠️ ต้องทวงถาม > 7 วัน (${fmt(kpis?.overdue_total)})` },
                { id: "overdue_14d", label: `🚨 วิกฤต > 14 วัน (${fmt(kpis?.overdue_14d)})` },
                { id: "waiting", label: `⏳ รอผล ≤ 7 วัน (${fmt(kpis?.waiting_normal)})` },
                { id: "partial", label: `🟦 ตอบบางส่วน (${fmt(kpis?.partial_letters)})` },
                { id: "completed", label: `✅ ได้รับครบแล้ว (${fmt(kpis?.completed_letters)})` },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setSlaFilter(pill.id)}
                className={`px-3 py-1.5 rounded-lg font-bold transition ${
                  slaFilter === pill.id
                    ? "bg-[#ffd000] text-[#05112b]"
                    : "bg-[#05112b] text-blue-200 border border-[#244894] hover:bg-[#10285e]"
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={loadBoard}
              disabled={loading}
              className="px-3 py-1.5 rounded-lg bg-[#10285e] hover:bg-[#17367d] border border-[#274b9c] text-blue-100 flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#ffd000] ${loading ? "animate-spin" : ""}`} />
              รีเฟรช
            </button>
            <button
              type="button"
              onClick={exportBoardCsv}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> ส่งออกทะเบียนคุมหมายเรียก ({fmt(filteredLetters.length)})
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="sm:col-span-2 relative">
            <Search className="w-4 h-4 text-blue-300 absolute left-3 top-2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหาเลขหนังสือ (เช่น 1716 หรือ ตช. 0026...), ชื่อ ISP, เลข Case ID, บัญชี, IP, ชื่อผู้จดทะเบียน..."
              className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-white placeholder-blue-300/60 focus:outline-none focus:border-[#ffd000]"
            />
          </div>
          <select
            value={ispFilter}
            onChange={(e) => setIspFilter(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-white focus:border-[#ffd000]"
          >
            <option value="">ทุกผู้ให้บริการ (ISP)</option>
            {ispOptions.map((isp) => (
              <option key={isp} value={isp}>
                {isp}
              </option>
            ))}
          </select>
        </div>
      </div>

      {toastMsg && (
        <div className="rounded-xl bg-[#0e2454] border border-[#ffd000]/60 px-4 py-2.5 text-[#ffd000] font-semibold flex items-center justify-between">
          <span>{toastMsg}</span>
          <button type="button" onClick={() => setToastMsg("")} className="text-blue-200 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-rose-950/80 border border-rose-500/60 px-4 py-3 text-rose-200">
          {error}
        </div>
      )}

      {/* Main Subpoena Register Table */}
      <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse whitespace-nowrap">
            <thead className="bg-[#05112b] text-blue-200 border-b border-[#ffd000]/40">
              <tr>
                <th className="px-3 py-3 text-center w-10">#</th>
                <th className="px-3 py-3 text-[#ffd000]">เลขหนังสือหมายเรียก</th>
                <th className="px-3 py-3">ผู้ให้บริการ (ISP)</th>
                <th className="px-3 py-3">เลข Case ID / บัญชีที่เกี่ยวข้อง</th>
                <th className="px-3 py-3 text-center">จำนวน IP</th>
                <th className="px-3 py-3">วันที่ส่ง / กำหนดครบ</th>
                <th className="px-3 py-3 text-center">รอมาแล้ว</th>
                <th className="px-3 py-3">สถานะ SLA & ประวัติทวงถาม</th>
                <th className="px-3 py-3 text-center">จัดการยกฉบับ / ทวงถาม</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#163066]">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-16 text-center text-sm text-blue-200">
                    กำลังโหลดทะเบียนคุมหมายเรียกและคำนวณระยะเวลา SLA...
                  </td>
                </tr>
              ) : filteredLetters.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-blue-300">
                    ไม่พบหนังสือหมายเรียกตามเงื่อนไขที่กรองอยู่
                  </td>
                </tr>
              ) : (
                filteredLetters.map((item, idx) => {
                  const isOpen = Boolean(expanded[item.letter_number]);
                  const isBusy = busyLetter === item.letter_number;
                  const rowCls =
                    item.sla_status === "overdue_14d"
                      ? "bg-[#3b1522] hover:bg-[#4d1b2c] border-l-4 border-l-rose-500"
                      : item.sla_status === "overdue_7d"
                      ? "bg-[#362c11] hover:bg-[#473a16] border-l-4 border-l-amber-400"
                      : idx % 2 === 0
                      ? "bg-[#0a1d45] hover:bg-[#122b63]/80"
                      : "bg-[#081738] hover:bg-[#122b63]/80";

                  return (
                    <React.Fragment key={item.letter_number}>
                      <tr className={`${rowCls} transition-colors`}>
                        <td className="px-3 py-2.5 text-center font-mono text-blue-300">{idx + 1}</td>
                        <td className="px-3 py-2.5">
                          <div className="font-mono font-extrabold text-[#ffd000]">
                            {item.official_letter_no}
                          </div>
                          {item.letter_number !== item.official_letter_no && (
                            <div className="text-[10px] font-mono text-blue-300/80">
                              รหัสบันทึก: {item.letter_number}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-bold text-white">{item.isp_display}</div>
                          {item.email_to && (
                            <div className="text-[10px] font-mono text-sky-300 truncate max-w-[190px]" title={item.email_to}>
                              {item.email_to}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 max-w-[240px]">
                          <div className="truncate">
                            {item.tpo_codes.length > 0 ? (
                              <CaseIdLinks
                                value={item.tpo_codes.join(" / ")}
                                onOpen={onOpenCaseDossier}
                              />
                            ) : item.inst_ids.length > 0 ? (
                              <CaseIdLinks
                                value={item.inst_ids.join(" / ")}
                                onOpen={onOpenCaseDossier}
                                className="text-slate-200 hover:text-[#ffd000]"
                              />
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </div>
                          <div
                            className="text-[11px] text-blue-200 truncate"
                            title={item.accounts.join(" / ")}
                          >
                            {item.accounts.slice(0, 2).join(" / ") || "—"}
                            {item.accounts.length > 2 ? ` (+${item.accounts.length - 2})` : ""}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono">
                          <div className="font-bold text-white">{fmt(item.unique_ips)} IP</div>
                          <div className="text-[10px] text-blue-300">({fmt(item.total_events)} แถว)</div>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px]">
                          <div className="text-blue-100">ส่ง: {formatDateDMY(item.issue_date)}</div>
                          <div className="text-blue-300/80">ครบ: {formatDateDMY(item.due_date)}</div>
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono">
                          {item.sla_status === "completed" ? (
                            <span className="text-emerald-300 font-bold">เสร็จสิ้น</span>
                          ) : (
                            <span
                              className={`font-extrabold text-sm ${
                                item.waiting_days > 14
                                  ? "text-rose-300"
                                  : item.waiting_days > 7
                                  ? "text-amber-300"
                                  : "text-sky-200"
                              }`}
                            >
                              {fmt(item.waiting_days)} วัน
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <div>
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] inline-block ${slaBadgeStyle(
                                item.sla_status
                              )}`}
                            >
                              {item.sla_label}
                            </span>
                          </div>
                          {item.followup_count > 0 && (
                            <div className="text-[10px] text-violet-200 mt-1 font-semibold">
                              📨 ทวงถามแล้ว {item.followup_count} ครั้ง
                              {item.last_followup_at ? ` (ล่าสุด ${formatDateDMY(item.last_followup_at.slice(0, 10))})` : ""}
                            </div>
                          )}
                          {item.followup_note && (
                            <div
                              className="text-[10px] text-amber-200/90 truncate max-w-[220px] mt-0.5"
                              title={item.followup_note}
                            >
                              หมายเหตุ: {item.followup_note}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <div className="inline-flex flex-wrap items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setExpanded((p) => ({
                                  ...p,
                                  [item.letter_number]: !p[item.letter_number],
                                }))
                              }
                              className="px-2 py-1 rounded-lg bg-[#0f2454] hover:bg-[#163475] border border-[#244894] text-blue-100 inline-flex items-center gap-1"
                            >
                              {isOpen ? (
                                <ChevronDown className="w-3.5 h-3.5 text-[#ffd000]" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-[#ffd000]" />
                              )}
                              IP ({item.total_events})
                            </button>

                            {item.sla_status !== "completed" && item.sla_status !== "unavailable" && (
                              <button
                                type="button"
                                onClick={() => {
                                  setFollowupTarget(item);
                                  setFollowupNoteInput(item.followup_note || "");
                                }}
                                className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#05112b] font-extrabold inline-flex items-center gap-1 shadow"
                                title="เปิดร่างอีเมลทวงถาม + ดาวน์โหลดหนังสือทวงถาม (.docx)"
                              >
                                <Send className="w-3 h-3" /> ทวงถาม
                              </button>
                            )}

                            {isAdmin && (
                              <>
                                {item.sla_status !== "completed" && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleWholeLetterStatus(item, "received")}
                                    className="px-2 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-bold inline-flex items-center gap-1 disabled:opacity-50"
                                    title="ติ๊ก 'ได้รับข้อมูลแล้ว' ให้ทุก IP ในหนังสือฉบับนี้พร้อมกัน"
                                  >
                                    <CheckCircle2 className="w-3 h-3" /> ได้รับครบ
                                  </button>
                                )}
                                {item.replied_count === 0 && item.sla_status !== "completed" && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleWholeLetterStatus(item, "replied")}
                                    className="px-2 py-1 rounded-lg bg-sky-800 hover:bg-sky-700 text-sky-100 font-semibold disabled:opacity-50"
                                    title="ติ๊ก 'ตอบกลับแล้ว' ให้ทุก IP ในหนังสือฉบับนี้"
                                  >
                                    ตอบกลับ
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMetaTarget(item);
                                    setMetaIssueDate(item.issue_date);
                                    setMetaDueDate(item.due_date);
                                    setMetaNote(item.followup_note);
                                  }}
                                  className="p-1.5 rounded-lg bg-[#133273] hover:bg-[#1a4399] text-[#ffd000]"
                                  title="ตั้งวันที่ออกหนังสือ / วันครบกำหนด / บันทึกหมายเหตุติดตาม"
                                >
                                  <Calendar className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>

                      {/* Expanded IP List for this Subpoena Letter */}
                      {isOpen && (
                        <tr className="bg-[#05112b]">
                          <td colSpan={9} className="px-5 py-3 border-l-4 border-l-[#ffd000]">
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                              <span className="font-bold text-[#ffd000] flex items-center gap-1.5">
                                <ClipboardCheck className="w-4 h-4" />
                                รายการ IP ทั้งหมดภายใต้หนังสือ {item.official_letter_no} ({fmt(item.events.length)} รายการ)
                              </span>
                              <button
                                type="button"
                                onClick={() => downloadFollowupDocx(item.letter_number)}
                                className="px-2.5 py-1 rounded-lg bg-violet-700 hover:bg-violet-600 text-white font-semibold inline-flex items-center gap-1"
                              >
                                <FileText className="w-3.5 h-3.5" /> ดาวน์โหลดหนังสือทวงถาม (.docx)
                              </button>
                            </div>
                            <div className="overflow-x-auto rounded-lg border border-[#1d3a78]">
                              <table className="w-full text-left text-[11px] border-collapse">
                                <thead className="bg-[#0a1d45] text-blue-200">
                                  <tr>
                                    <th className="px-2.5 py-1.5">#</th>
                                    <th className="px-2.5 py-1.5">วัน-เวลา (UTC+7)</th>
                                    <th className="px-2.5 py-1.5 text-[#ffd000]">IP Address</th>
                                    <th className="px-2.5 py-1.5">Port</th>
                                    <th className="px-2.5 py-1.5">เครือข่าย</th>
                                    <th className="px-2.5 py-1.5">บัญชี / แพลตฟอร์ม</th>
                                    <th className="px-2.5 py-1.5">Case ID</th>
                                    <th className="px-2.5 py-1.5">สถานะ</th>
                                    <th className="px-2.5 py-1.5">ผู้จดทะเบียน / ผลลัพธ์</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-[#163066]">
                                  {item.events.map((ev, eIdx) => (
                                    <tr key={ev.record_key} className="hover:bg-[#0e2252]">
                                      <td className="px-2.5 py-1.5 font-mono text-blue-300">{eIdx + 1}</td>
                                      <td className="px-2.5 py-1.5 font-mono text-blue-100">
                                        {formatDateTimeDMY(ev.local_time)}
                                      </td>
                                      <td className="px-2.5 py-1.5 font-mono font-bold text-[#ffd000]">
                                        {ev.ip}
                                      </td>
                                      <td className="px-2.5 py-1.5 font-mono text-blue-200">
                                        {ev.port || "—"}
                                      </td>
                                      <td className="px-2.5 py-1.5 text-slate-200">{ev.network || "—"}</td>
                                      <td className="px-2.5 py-1.5 text-white">
                                        {ev.account} ({ev.platform})
                                      </td>
                                      <td className="px-2.5 py-1.5">
                                        <CaseIdLinks
                                          value={ev.tpo_code || ev.inst_id}
                                          onOpen={onOpenCaseDossier}
                                        />
                                      </td>
                                      <td className="px-2.5 py-1.5">
                                        {ev.received ? (
                                          <span className="text-emerald-300 font-bold">ได้รับข้อมูลแล้ว</span>
                                        ) : ev.replied ? (
                                          <span className="text-sky-300 font-bold">ตอบกลับแล้ว</span>
                                        ) : ev.unavailable ? (
                                          <span className="text-rose-300">ขอไม่ได้</span>
                                        ) : (
                                          <span className="text-amber-300">รอผล</span>
                                        )}
                                      </td>
                                      <td className="px-2.5 py-1.5 text-emerald-200">
                                        {ev.entity_name
                                          ? `${ev.entity_name}${ev.entity_phone ? ` (${ev.entity_phone})` : ""}`
                                          : ev.result || "—"}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ==================== FOLLOW-UP ASSISTANT MODAL ==================== */}
      {followupTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-2xl bg-[#0a1d45] border-2 border-[#ffd000]/60 p-5 space-y-4 shadow-2xl my-4">
            <div className="flex items-start justify-between gap-2 border-b border-[#1d3a78] pb-3">
              <div>
                <div className="text-[10px] tracking-widest text-[#ffd000] font-bold">
                  SUBPOENA FOLLOW-UP ASSISTANT · ระบบช่วยติดตามทวงถามหมายเรียก
                </div>
                <h3 className="text-base font-extrabold text-white mt-0.5">
                  ทวงถามหนังสือ {followupTarget.official_letter_no} · {followupTarget.isp_display}
                </h3>
                <div className="text-[11px] text-amber-300 mt-0.5">
                  ออกเมื่อ {formatDateDMY(followupTarget.issue_date)} · รอผลมาแล้ว{" "}
                  <strong>{followupTarget.waiting_days} วัน</strong> · ทวงถามครั้งที่{" "}
                  <strong>{followupTarget.followup_count + 1}</strong>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFollowupTarget(null)}
                className="p-1.5 rounded-lg bg-[#05112b] text-blue-200 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 1-Click Download Official Follow-up Word Letter */}
            <div className="rounded-xl bg-[#05112b] border border-violet-500/40 p-3.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold text-violet-200 flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-[#ffd000]" />
                  หนังสือราชการขอติดตามผลหมายเรียกพยานเอกสาร (.docx)
                </div>
                <div className="text-[11px] text-blue-300">
                  อ้างอิงเลขหนังสือ {followupTarget.official_letter_no} พร้อมตาราง IP ที่ค้างตอบครบทุกรายการ
                </div>
              </div>
              <button
                type="button"
                onClick={() => downloadFollowupDocx(followupTarget.letter_number)}
                className="px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-extrabold flex items-center gap-1.5 shadow"
              >
                <Download className="w-4 h-4" /> ดาวน์โหลดหนังสือทวงถาม (.docx)
              </button>
            </div>

            {/* Ready-to-Send Follow-up Email Draft */}
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="rounded-lg bg-[#05112b] border border-[#1d3a78] p-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] text-blue-300">To (อีเมลผู้รับ ISP)</div>
                    <div className="font-mono text-white truncate">
                      {followupTarget.followup_email.to || "(ไม่พบในสมุดรายชื่อ ISP)"}
                    </div>
                  </div>
                  {followupTarget.followup_email.to && (
                    <button
                      type="button"
                      onClick={() => copyText("to", followupTarget.followup_email.to)}
                      className="px-2 py-1 rounded bg-[#133273] hover:bg-[#1a4399] text-[#ffd000] font-semibold shrink-0"
                    >
                      {copiedField === "to" ? "คัดลอกแล้ว" : "คัดลอก"}
                    </button>
                  )}
                </div>
                <div className="rounded-lg bg-[#05112b] border border-[#1d3a78] p-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] text-blue-300">CC</div>
                    <div className="font-mono text-white truncate">
                      {followupTarget.followup_email.cc || "—"}
                    </div>
                  </div>
                  {followupTarget.followup_email.cc && (
                    <button
                      type="button"
                      onClick={() => copyText("cc", followupTarget.followup_email.cc)}
                      className="px-2 py-1 rounded bg-[#133273] hover:bg-[#1a4399] text-[#ffd000] font-semibold shrink-0"
                    >
                      {copiedField === "cc" ? "คัดลอกแล้ว" : "คัดลอก"}
                    </button>
                  )}
                </div>
              </div>

              <div className="rounded-lg bg-[#05112b] border border-[#1d3a78] p-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] text-blue-300">หัวข้ออีเมล (Subject)</div>
                  <div className="font-semibold text-[#ffd000] truncate">
                    {followupTarget.followup_email.subject}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyText("subj", followupTarget.followup_email.subject)}
                  className="px-2.5 py-1 rounded bg-[#133273] hover:bg-[#1a4399] text-[#ffd000] font-semibold shrink-0 flex items-center gap-1"
                >
                  <Copy className="w-3 h-3" /> {copiedField === "subj" ? "คัดลอกแล้ว!" : "คัดลอกหัวข้อ"}
                </button>
              </div>

              <div className="rounded-lg bg-[#05112b] border border-[#1d3a78] p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-blue-200 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-[#ffd000]" /> เนื้อหาอีเมลทวงถาม
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText("body", followupTarget.followup_email.body)}
                    className="px-2.5 py-1 rounded bg-[#ffd000] hover:bg-[#eab308] text-[#05112b] font-bold flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" /> {copiedField === "body" ? "คัดลอกเนื้อหาแล้ว!" : "คัดลอกเนื้อหาอีเมล"}
                  </button>
                </div>
                <pre className="whitespace-pre-wrap font-sans text-xs text-slate-100 max-h-56 overflow-y-auto bg-[#081738] p-3 rounded-lg border border-[#163066]">
                  {followupTarget.followup_email.body}
                </pre>
              </div>
            </div>

            {isAdmin && (
              <div className="pt-2 border-t border-[#1d3a78] flex flex-wrap items-center justify-between gap-2">
                <input
                  type="text"
                  value={followupNoteInput}
                  onChange={(e) => setFollowupNoteInput(e.target.value)}
                  placeholder="บันทึกหมายเหตุการทวงถาม (เช่น ส่งอีเมลทวงถามครั้งที่ 1 / โทรประสานงานแล้ว)..."
                  className="flex-1 min-w-[240px] px-3 py-2 rounded-lg bg-[#05112b] border border-[#244894] text-white"
                />
                <button
                  type="button"
                  disabled={busyLetter === followupTarget.letter_number}
                  onClick={() => handleLogFollowup(followupTarget)}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold flex items-center gap-1.5 shadow"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  บันทึกว่าส่งทวงถามแล้ว (+1 ครั้ง)
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== EDIT LETTER DATES & NOTE MODAL ==================== */}
      {metaTarget && isAdmin && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3">
          <form
            onSubmit={handleSaveMeta}
            className="w-full max-w-md rounded-2xl bg-[#0a1d45] border border-[#ffd000]/60 p-5 space-y-3.5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[#ffd000]">
                ตั้งค่าวันที่ส่ง & หมายเหตุ · {metaTarget.official_letter_no}
              </h3>
              <button
                type="button"
                onClick={() => setMetaTarget(null)}
                className="text-blue-200 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-[11px] text-blue-200">วันที่ออก/ส่งหนังสือ</span>
                <input
                  type="date"
                  value={metaIssueDate}
                  onChange={(e) => setMetaIssueDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-blue-200">วันครบกำหนด SLA</span>
                <input
                  type="date"
                  value={metaDueDate}
                  onChange={(e) => setMetaDueDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-white"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-[11px] text-blue-200">หมายเหตุการติดตามผล</span>
              <input
                type="text"
                value={metaNote}
                onChange={(e) => setMetaNote(e.target.value)}
                placeholder="เช่น โทรประสานเจ้าหน้าที่ ISP แล้ว รอส่งไฟล์..."
                className="w-full px-3 py-2 rounded-lg bg-[#05112b] border border-[#244894] text-white"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setMetaTarget(null)}
                className="px-3.5 py-1.5 rounded-lg bg-[#0f2454] text-blue-100"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={busyLetter === metaTarget.letter_number}
                className="px-4 py-1.5 rounded-lg bg-[#ffd000] hover:bg-[#eab308] text-[#05112b] font-extrabold"
              >
                บันทึกข้อมูล
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
