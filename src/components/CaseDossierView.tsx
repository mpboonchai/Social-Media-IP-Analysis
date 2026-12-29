"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  FolderKanban,
  Search,
  FileText,
  Download,
  RefreshCw,
  ArrowLeft,
  X,
  Users,
  Network,
  ShieldAlert,
  CheckCircle2,
  ExternalLink,
  UserCheck,
  Building2,
  Phone,
  MapPin,
  Mail,
} from "lucide-react";
import type {
  CaseDirectoryItem,
  CaseDossierData,
} from "@/lib/dossier/build-dossier";
import { formatDateDMY, formatDateTimeDMY } from "@/lib/date-format";
import { IP_CATEGORY_META } from "@/lib/ip-category";
import { safeExternalUrl } from "@/lib/safe-url";
import SubpoenaBatchModal from "./SubpoenaBatchModal";

interface CaseDossierViewProps {
  mode?: "tab" | "modal";
  initialCaseId?: string;
  isAdmin?: boolean;
  onClose?: () => void;
  onJumpToAccount?: (accountName: string) => void;
}

function fmt(n?: number | null): string {
  return Number(n || 0).toLocaleString("th-TH");
}

export default function CaseDossierView({
  mode = "tab",
  initialCaseId = "",
  isAdmin = false,
  onClose,
  onJumpToAccount,
}: CaseDossierViewProps) {
  const [activeCaseId, setActiveCaseId] = useState<string>(initialCaseId.trim());
  const [quickJumpInput, setQuickJumpInput] = useState<string>(initialCaseId.trim());

  // Directory state (for tab mode when no case is open)
  const [dirSearch, setDirSearch] = useState("");
  const [dirFilter, setDirFilter] = useState<"" | "has_entity" | "has_subpoena" | "pending_7d">("");
  const [dirItems, setDirItems] = useState<CaseDirectoryItem[]>([]);
  const [dirTotal, setDirTotal] = useState(0);
  const [dirLoading, setDirLoading] = useState(false);

  // Dossier detail state
  const [dossier, setDossier] = useState<CaseDossierData | null>(null);
  const [dossierLoading, setDossierLoading] = useState(false);
  const [dossierError, setDossierError] = useState("");

  // Event table filter & subpoena selection inside dossier
  const [evFilter, setEvFilter] = useState<"all" | "window_7d" | "thai_sub" | "requested">("all");
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [subpoenaOpen, setSubpoenaOpen] = useState(false);

  const [adminTimelineOnly7d, setAdminTimelineOnly7d] = useState(false);
  const [adminTimelineSpanDays, setAdminTimelineSpanDays] = useState<14 | 30 | 60>(30);
  const [adminTimelineAnchorDate, setAdminTimelineAnchorDate] = useState("");

  useEffect(() => {
    if (initialCaseId.trim()) {
      setActiveCaseId(initialCaseId.trim());
      setQuickJumpInput(initialCaseId.trim());
    }
  }, [initialCaseId]);

  const loadDirectory = useCallback(async () => {
    if (mode === "modal") return;
    setDirLoading(true);
    try {
      const qs = new URLSearchParams({
        limit: "150",
        ...(dirSearch.trim() ? { search: dirSearch.trim() } : {}),
        ...(dirFilter ? { filter: dirFilter } : {}),
      });
      const res = await fetch(`/api/cases/dossier?${qs.toString()}`, { cache: "no-store" });
      if (res.ok) {
        const body = await res.json();
        setDirItems(body.items || []);
        setDirTotal(Number(body.total || 0));
      }
    } finally {
      setDirLoading(false);
    }
  }, [mode, dirSearch, dirFilter]);

  useEffect(() => {
    if (mode === "tab" && !activeCaseId) {
      const t = setTimeout(loadDirectory, 200);
      return () => clearTimeout(t);
    }
  }, [mode, activeCaseId, loadDirectory]);

  const loadDossier = useCallback(async (caseId: string) => {
    const trimmed = caseId.trim();
    if (!trimmed) return;
    setDossierLoading(true);
    setDossierError("");
    setSelectedKeys([]);
    try {
      const qs = new URLSearchParams({ case_id: trimmed });
      const res = await fetch(`/api/cases/dossier?${qs.toString()}`, { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) {
        setDossier(null);
        setDossierError(body.error || `ไม่พบข้อมูลแฟ้มคดี (${res.status})`);
        return;
      }
      setDossier(body.dossier || null);
    } catch {
      setDossierError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้");
    } finally {
      setDossierLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeCaseId) {
      loadDossier(activeCaseId);
    } else {
      setDossier(null);
      setDossierError("");
    }
  }, [activeCaseId, loadDossier]);

  function openCase(caseId: string) {
    const clean = caseId.trim();
    if (!clean) return;
    setQuickJumpInput(clean);
    setActiveCaseId(clean);
  }

  function downloadDocx(caseId: string) {
    const clean = caseId.trim();
    if (!clean) return;
    const qs = new URLSearchParams({ case_id: clean, format: "docx" });
    window.open(`/api/cases/dossier?${qs.toString()}`, "_blank");
  }

  const filteredKeyEvents = useMemo(() => {
    const list = dossier?.key_events || [];
    return list.filter((ev) => {
      if (evFilter === "window_7d") return Boolean(ev.highlight);
      if (evFilter === "thai_sub") {
        return ev.network_category === "MOBILE_TH" || ev.network_category === "HOME_TH";
      }
      if (evFilter === "requested") {
        return Boolean(ev.requested || ev.replied || ev.received || ev.letter_number || ev.entity_name);
      }
      return true;
    });
  }, [dossier, evFilter]);

  const dossierBody = (
    <div className="space-y-4 text-xs">
      {/* Top Action Bar */}
      <div className="rounded-xl bg-[#0a1d45] border border-[#ffd000]/50 p-3.5 flex flex-wrap items-center justify-between gap-2.5 shadow-lg">
        <div className="flex flex-wrap items-center gap-2">
          {mode === "tab" && activeCaseId && (
            <button
              type="button"
              onClick={() => {
                setActiveCaseId("");
                setDossier(null);
              }}
              className="px-3 py-1.5 rounded-lg bg-[#05112b] hover:bg-[#10285e] border border-[#244894] text-blue-100 font-semibold flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#ffd000]" /> หน้ารวมแฟ้มคดี
            </button>
          )}
          <div className="flex items-center gap-2">
            <FolderKanban className="w-5 h-5 text-[#ffd000]" />
            <div>
              <div className="text-[10px] tracking-widest text-[#ffd000] font-bold">
                ONE-CLICK CASE DOSSIER · แฟ้มสรุปการสืบสวนรายคดี
              </div>
              <div className="text-sm sm:text-base font-extrabold text-white">
                {activeCaseId ? `แฟ้มคดี: ${dossier?.primary_case_id || activeCaseId}` : "สมุดสารบบแฟ้มสรุปคดีทั้งหมด"}
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (quickJumpInput.trim()) openCase(quickJumpInput.trim());
            }}
            className="flex items-center gap-1.5"
          >
            <input
              type="text"
              value={quickJumpInput}
              onChange={(e) => setQuickJumpInput(e.target.value)}
              placeholder="กรอกเลข Case ID / INST..."
              className="w-44 sm:w-52 px-3 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-white placeholder-blue-300/60 focus:outline-none focus:border-[#ffd000] font-mono"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-[#133273] hover:bg-[#1a4399] border border-[#ffd000]/40 text-[#ffd000] font-bold"
            >
              เปิดแฟ้ม
            </button>
          </form>

          {activeCaseId && dossier && (
            <>
              <button
                type="button"
                onClick={() => loadDossier(activeCaseId)}
                disabled={dossierLoading}
                className="px-2.5 py-1.5 rounded-lg bg-[#0f2454] hover:bg-[#163475] border border-[#244894] text-blue-100 flex items-center gap-1"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#ffd000] ${dossierLoading ? "animate-spin" : ""}`} />
                รีเฟรช
              </button>
              <button
                type="button"
                onClick={() => downloadDocx(dossier.primary_case_id)}
                className="px-3.5 py-1.5 rounded-lg bg-[#ffd000] hover:bg-[#eab308] text-[#05112b] font-extrabold flex items-center gap-1.5 shadow"
              >
                <Download className="w-4 h-4" /> ส่งออกรายงานสืบสวน (.docx)
              </button>
            </>
          )}

          {mode === "modal" && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-rose-950/80 hover:bg-rose-900 border border-rose-500/50 text-rose-200"
              title="ปิดหน้าต่างแฟ้มคดี"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* ==================== CASE DIRECTORY VIEW (TAB MODE WHEN NO CASE SELECTED) ==================== */}
      {!activeCaseId && mode === "tab" && (
        <div className="space-y-3">
          <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-3.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="w-4 h-4 text-blue-300 absolute left-3 top-2" />
              <input
                type="search"
                value={dirSearch}
                onChange={(e) => setDirSearch(e.target.value)}
                placeholder="ค้นหาเลข Case ID (เช่น L69101413101), INST ID, ชื่อเพจ/บัญชีโซเชียล, ทีม..."
                className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-white placeholder-blue-300/60 focus:outline-none focus:border-[#ffd000]"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "", label: "ทุกคดีทั้งหมด" },
                  { id: "has_entity", label: "✅ มีข้อมูลผู้จดทะเบียนแล้ว" },
                  { id: "has_subpoena", label: "📜 ออกหมายเรียกแล้ว" },
                  { id: "pending_7d", label: "⏳ มี IP ช่วง 7 วัน (รอขอข้อมูล)" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setDirFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg font-bold transition ${
                    dirFilter === f.id
                      ? "bg-[#ffd000] text-[#05112b]"
                      : "bg-[#05112b] text-blue-200 border border-[#244894] hover:bg-[#10285e]"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] overflow-hidden">
            <div className="px-4 py-2.5 bg-[#071638] border-b border-[#1d3a78] flex items-center justify-between">
              <span className="font-bold text-white">
                รายการคดีที่เชื่อมโยงข้อมูล IP ({fmt(dirTotal)} คดี)
              </span>
              <span className="text-[11px] text-blue-300">
                คลิกที่เลข Case ID เพื่อเปิดแฟ้มสรุปคดี 1 หน้าจบ หรือกดดาวน์โหลดรายงาน Word (.docx) ได้ทันที
              </span>
            </div>
            <div className="overflow-x-auto max-h-[66vh]">
              <table className="w-full text-left text-xs border-collapse whitespace-nowrap">
                <thead className="bg-[#05112b] text-blue-200 sticky top-0 z-10 border-b border-[#ffd000]/40">
                  <tr>
                    <th className="px-3 py-2.5 text-center w-10">#</th>
                    <th className="px-3 py-2.5 text-[#ffd000]">เลข Case ID / TPO</th>
                    <th className="px-3 py-2.5">INST ID</th>
                    <th className="px-3 py-2.5">วันที่รับแจ้ง</th>
                    <th className="px-3 py-2.5">แพลตฟอร์ม / บัญชีเป้าหมาย</th>
                    <th className="px-3 py-2.5 text-right">รวม IP</th>
                    <th className="px-3 py-2.5 text-right text-amber-300">ช่วง 7 วัน</th>
                    <th className="px-3 py-2.5 text-right text-sky-300">ออกหมายแล้ว</th>
                    <th className="px-3 py-2.5 text-right text-emerald-300">พบตัวตน</th>
                    <th className="px-3 py-2.5 text-center">แฟ้มคดี / รายงาน Word</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#163066]">
                  {dirLoading ? (
                    <tr>
                      <td colSpan={10} className="py-14 text-center text-blue-200">
                        กำลังรวบรวมสารบบแฟ้มคดี...
                      </td>
                    </tr>
                  ) : dirItems.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-12 text-center text-blue-300">
                        ไม่พบคดีที่ตรงกับเงื่อนไขการค้นหา
                      </td>
                    </tr>
                  ) : (
                    dirItems.map((item, idx) => (
                      <tr
                        key={item.case_key}
                        className={`${
                          idx % 2 === 0 ? "bg-[#0a1d45]" : "bg-[#081738]"
                        } hover:bg-[#122b63]/80 transition-colors`}
                      >
                        <td className="px-3 py-2.5 text-center font-mono text-blue-300">{idx + 1}</td>
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() => openCase(item.case_key)}
                            className="font-mono font-bold text-[#ffd000] hover:underline"
                          >
                            {item.case_key}
                          </button>
                          {item.scammer_case && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/40 text-[10px]">
                              Scammer
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-200">{item.inst_id || "—"}</td>
                        <td className="px-3 py-2.5 font-mono text-blue-200">
                          {formatDateDMY(item.reported_date.slice(0, 10))}
                        </td>
                        <td className="px-3 py-2.5 max-w-[300px] truncate" title={item.accounts_preview}>
                          <span className="px-1.5 py-0.5 rounded bg-[#133273] text-[#ffd000] font-semibold mr-1.5 text-[10px]">
                            {item.platforms}
                          </span>
                          <span className="text-white">{item.accounts_preview || "—"}</span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-white">
                          {fmt(item.total_events)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-amber-300 font-bold">
                          {item.window_7d_events > 0 ? fmt(item.window_7d_events) : "—"}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-sky-300 font-bold">
                          {item.requested_events > 0 ? fmt(item.requested_events) : "—"}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono">
                          {item.identified_entities > 0 ? (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-900/80 text-emerald-200 border border-emerald-400/50 font-bold">
                              {fmt(item.identified_entities)} ราย
                            </span>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openCase(item.case_key)}
                              className="px-2.5 py-1 rounded-lg bg-[#133273] hover:bg-[#1a4399] border border-[#ffd000]/50 text-[#ffd000] font-bold inline-flex items-center gap-1"
                            >
                              <FolderKanban className="w-3.5 h-3.5" /> เปิดแฟ้ม
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadDocx(item.case_key)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-semibold inline-flex items-center gap-1"
                              title="ดาวน์โหลดรายงานสรุปคดี (.docx)"
                            >
                              <Download className="w-3.5 h-3.5" /> .docx
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 1-PAGE CASE DOSSIER DETAIL VIEW ==================== */}
      {activeCaseId && (
        <>
          {dossierError && (
            <div className="rounded-xl bg-rose-950/80 border border-rose-500/60 px-4 py-3 text-rose-200">
              {dossierError}
            </div>
          )}

          {dossierLoading ? (
            <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] py-16 text-center text-sm text-blue-200">
              กำลังรวบรวมข้อมูลบัญชี แอดมิน ความเชื่อมโยงข้ามคดี หมายเรียก และผู้จดทะเบียน...
            </div>
          ) : (
            dossier && (
              <div className="space-y-4">
                {/* 1. Case Metadata Banner + 6 KPI Cards */}
                <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#1d3a78] pb-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-lg font-extrabold font-mono text-[#ffd000]">
                          Case ID: {dossier.tpo_codes.join(" / ") || dossier.primary_case_id}
                        </span>
                        {dossier.inst_ids.length > 0 && (
                          <span className="px-2.5 py-0.5 rounded-lg bg-[#133273] border border-blue-400/40 font-mono text-blue-100 font-semibold">
                            INST: {dossier.inst_ids.join(" / ")}
                          </span>
                        )}
                        {dossier.scammer_case && (
                          <span className="px-2.5 py-0.5 rounded-lg bg-rose-950 text-rose-300 border border-rose-500/50 font-bold">
                            {dossier.scammer_case}
                          </span>
                        )}
                        {dossier.teams.map((tm) => (
                          <span
                            key={tm}
                            className="px-2 py-0.5 rounded bg-[#05112b] border border-[#244894] text-sky-200"
                          >
                            ทีม: {tm}
                          </span>
                        ))}
                      </div>
                      <div className="text-blue-200 flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span>
                          <strong className="text-rose-300">วันที่รับแจ้งเหตุ:</strong>{" "}
                          <span className="font-mono font-bold text-white">
                            {dossier.reported_dates.map((d) => formatDateDMY(d)).join(" , ") || "—"}
                          </span>
                        </span>
                        {dossier.tracking_codes.length > 0 && (
                          <span>
                            <strong className="text-blue-300">Tracking:</strong>{" "}
                            <span className="font-mono">{dossier.tracking_codes.join(" / ")}</span>
                          </span>
                        )}
                      </div>
                      {dossier.cases_table_rows.some((c) => c.platform_url || c.note) && (
                        <div className="text-[11px] text-blue-300/90 space-y-0.5 pt-0.5">
                          {dossier.cases_table_rows
                            .filter((c) => c.platform_url)
                            .slice(0, 3)
                            .map((c, i) => (
                              <div key={i} className="truncate max-w-3xl">
                                URL คดี:{" "}
                                {(() => {
                                  const safeUrl = safeExternalUrl(c.platform_url);
                                  if (safeUrl) {
                                    return (
                                      <a
                                        href={safeUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-sky-300 hover:underline font-mono"
                                      >
                                        {c.platform_url}
                                      </a>
                                    );
                                  }
                                  return <span className="font-mono text-slate-200">{c.platform_url}</span>;
                                })()}
                                {c.note ? ` · หมายเหตุ: ${c.note}` : ""}
                              </div>
                            ))}
                        </div>
                      )}
                    </div>

                    {/* IP Category Summary Pills */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { code: "MOBILE_TH", meta: IP_CATEGORY_META.MOBILE_TH },
                          { code: "HOME_TH", meta: IP_CATEGORY_META.HOME_TH },
                          { code: "IDC_CLOUD_VPN", meta: IP_CATEGORY_META.IDC_CLOUD_VPN },
                          { code: "FOREIGN_ISP", meta: IP_CATEGORY_META.FOREIGN_ISP },
                        ] as const
                      ).map((it) => (
                        <span
                          key={it.code}
                          title={it.meta.tooltip}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${it.meta.badgeCls}`}
                        >
                          {it.meta.shortLabel}:{" "}
                          <strong className="font-mono text-white">
                            {fmt(dossier.category_breakdown[it.code])}
                          </strong>
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* 6 KPI Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    <div className="rounded-lg bg-[#05112b] border border-[#1d3a78] p-3">
                      <div className="text-[11px] text-blue-300">เพจ / บัญชีในคดี</div>
                      <div className="text-xl font-extrabold text-white font-mono mt-0.5">
                        {fmt(dossier.kpis.total_accounts)}
                      </div>
                      <div className="text-[10px] text-blue-300/80">บัญชีเป้าหมาย</div>
                    </div>
                    <div className="rounded-lg bg-[#05112b] border border-[#1d3a78] p-3">
                      <div className="text-[11px] text-blue-300">แอดมินที่พบ</div>
                      <div className="text-xl font-extrabold text-[#ffd000] font-mono mt-0.5">
                        {fmt(dossier.kpis.total_admins)}
                      </div>
                      <div className="text-[10px] text-rose-300 font-semibold">
                        เชื่อมคดีอื่น {fmt(dossier.kpis.cross_case_admins)} คน
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#05112b] border border-[#1d3a78] p-3">
                      <div className="text-[11px] text-blue-300">รวม IP Events</div>
                      <div className="text-xl font-extrabold text-sky-300 font-mono mt-0.5">
                        {fmt(dossier.kpis.total_events)}
                      </div>
                      <div className="text-[10px] text-blue-300/80">
                        {fmt(dossier.kpis.unique_ips)} IP ไม่ซ้ำ
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#05112b] border border-amber-500/40 p-3">
                      <div className="text-[11px] text-amber-300">IP ช่วงวันเกิดเหตุ ±3 วัน</div>
                      <div className="text-xl font-extrabold text-amber-300 font-mono mt-0.5">
                        {fmt(dossier.kpis.window_7d_events)}
                      </div>
                      <div className="text-[10px] text-rose-300 font-semibold">
                        ตรงวันรับแจ้ง {fmt(dossier.kpis.exact_day_events)} รายการ
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#05112b] border border-violet-500/40 p-3">
                      <div className="text-[11px] text-violet-300">หมายเรียกที่ออกแล้ว</div>
                      <div className="text-xl font-extrabold text-violet-300 font-mono mt-0.5">
                        {fmt(dossier.kpis.subpoena_letters)}{" "}
                        <span className="text-xs font-normal">ฉบับ</span>
                      </div>
                      <div className="text-[10px] text-blue-300/80">
                        ขอแล้ว {fmt(dossier.kpis.requested_events)} · ตอบแล้ว {fmt(dossier.kpis.received_events)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#05112b] border border-emerald-500/50 p-3">
                      <div className="text-[11px] text-emerald-300">พบข้อมูลผู้จดทะเบียน</div>
                      <div className="text-xl font-extrabold text-emerald-400 font-mono mt-0.5">
                        {fmt(dossier.kpis.identified_entities)}
                      </div>
                      <div className="text-[10px] text-amber-200">
                        IP ไทยซ้ำคดีอื่น {fmt(dossier.kpis.cross_case_ips)} จุด
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2. Identified Subscriber / Entity Cards (Highlighted at top if available!) */}
                {dossier.entities.length > 0 && (
                  <div className="rounded-xl bg-emerald-950/35 border border-emerald-400/50 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-extrabold text-emerald-300 flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4" />
                        ข้อมูลตัวตนผู้จดทะเบียน / ผู้ใช้บริการที่ได้รับจาก ISP ({fmt(dossier.entities.length)} รายการ)
                      </h3>
                    </div>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                      {dossier.entities.map((en, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl bg-[#05112b] border border-emerald-500/40 p-3.5 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-sm font-extrabold text-white flex items-center gap-1.5">
                                <Building2 className="w-4 h-4 text-emerald-400 shrink-0" />
                                {en.entity_name || "ไม่ระบุชื่อ"}
                              </div>
                              {en.entity_user_id && (
                                <div className="text-[11px] font-mono text-emerald-300 mt-0.5">
                                  เลขบัตร / ทะเบียน / User ID: {en.entity_user_id}
                                </div>
                              )}
                            </div>
                            {en.letter_number && (
                              <span className="px-2 py-0.5 rounded bg-emerald-900/70 border border-emerald-400/40 font-mono text-[11px] text-emerald-200 shrink-0">
                                {en.letter_number}
                              </span>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-blue-100">
                            {en.entity_phone && (
                              <div className="flex items-center gap-1.5 font-mono text-[#ffd000] font-bold">
                                <Phone className="w-3.5 h-3.5" /> {en.entity_phone}
                              </div>
                            )}
                            {en.entity_email && (
                              <div className="flex items-center gap-1.5 font-mono truncate">
                                <Mail className="w-3.5 h-3.5 text-sky-300" /> {en.entity_email}
                              </div>
                            )}
                            {en.entity_address && (
                              <div className="sm:col-span-2 flex items-start gap-1.5 text-slate-200">
                                <MapPin className="w-3.5 h-3.5 text-rose-300 shrink-0 mt-0.5" />
                                <span>{en.entity_address}</span>
                              </div>
                            )}
                          </div>

                          <div className="pt-1.5 border-t border-[#1d3a78] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-blue-300">
                            <span>
                              IP: <strong className="text-[#ffd000]">{en.ip}</strong>
                              {en.port ? `:${en.port}` : ""} · {formatDateTimeDMY(en.local_time)}
                            </span>
                            {en.access_ip && (
                              <span className="px-2 py-0.5 rounded bg-violet-950 text-violet-200 border border-violet-400/40">
                                Access IP ชั้น 2: {en.access_ip}
                                {en.access_isp ? ` (${en.access_isp})` : ""}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 3. Two-Column Intelligence Grid: Target Accounts + Admins & Cross-Case Links */}
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                  {/* Left: Target Social Accounts */}
                  <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-4 space-y-2.5">
                    <h3 className="text-sm font-bold text-[#ffd000] flex items-center gap-2">
                      <Users className="w-4 h-4" />
                      เพจ / บัญชีโซเชียลในคดี ({fmt(dossier.accounts.length)} บัญชี)
                    </h3>
                    <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                      {dossier.accounts.map((acc) => (
                        <div
                          key={acc.account_id}
                          className="rounded-lg bg-[#05112b] border border-[#1d3a78] p-3 flex items-start justify-between gap-2"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="px-2 py-0.5 rounded bg-[#133273] text-[#ffd000] font-bold text-[11px]">
                                {acc.platform}
                              </span>
                              {acc.meta_account_type && (
                                <span className="px-2 py-0.5 rounded bg-[#0a1d45] border border-[#244894] text-blue-200 text-[11px]">
                                  {acc.meta_account_type}
                                </span>
                              )}
                              <span className="font-bold text-white truncate" title={acc.account_name}>
                                {acc.account_name}
                              </span>
                            </div>
                            <div className="text-[11px] font-mono text-blue-300">
                              {acc.target_id ? `Target ID: ${acc.target_id} · ` : ""}
                              รวม {fmt(acc.total_events)} IP ({fmt(acc.unique_ips)} ไม่ซ้ำ) · ช่วง 7 วัน:{" "}
                              <strong className="text-amber-300">{fmt(acc.window_7d_events)}</strong>
                            </div>
                            {acc.source_files && (
                              <div
                                className="text-[10px] font-mono text-sky-200/80 truncate"
                                title={acc.source_files}
                              >
                                ไฟล์ต้นทาง: {acc.source_files}
                              </div>
                            )}
                          </div>
                          {onJumpToAccount && (
                            <button
                              type="button"
                              onClick={() => {
                                onJumpToAccount(acc.account_name);
                                if (mode === "modal" && onClose) onClose();
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[#133273] hover:bg-[#1a4399] text-[#ffd000] font-semibold shrink-0 inline-flex items-center gap-1"
                            >
                              <ExternalLink className="w-3 h-3" /> ดู IP
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Right: Page Admins & Cross-Case Admin Network */}
                  <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-4 space-y-2.5">
                    <h3 className="text-sm font-bold text-[#ffd000] flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-2">
                        <UserCheck className="w-4 h-4" />
                        แอดมินเพจ & ความเชื่อมโยงข้ามเพจ/ข้ามคดี ({fmt(dossier.admins.length)} คน)
                      </span>
                      {dossier.admins.some((a) => a.window_7d_events > 0) && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-200 text-[10px] font-bold">
                          ใช้งานช่วงก่อเหตุ 7 วัน:{" "}
                          {fmt(dossier.admins.filter((a) => a.window_7d_events > 0).length)} คน
                        </span>
                      )}
                    </h3>
                    {dossier.admins.length === 0 ? (
                      <div className="rounded-lg bg-[#05112b] border border-[#1d3a78] py-8 text-center text-blue-300">
                        ไม่พบข้อมูลรายชื่อ Page Admin ในคดีนี้ (เช่น บัญชีผู้ใช้ทั่วไปหรือ TikTok)
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                        {dossier.admins.map((ad) => {
                          const hasCross = ad.other_pages.length > 0;
                          const inExactDay = ad.exact_day_events > 0;
                          const inWindow7d = ad.window_7d_events > 0;
                          const cardCls = inExactDay
                            ? "bg-rose-950/40 border-rose-400/70 ring-1 ring-rose-500/30"
                            : inWindow7d
                            ? "bg-amber-950/30 border-amber-400/60"
                            : hasCross
                            ? "bg-rose-950/25 border-rose-500/45"
                            : "bg-[#05112b] border-[#1d3a78]";
                          return (
                            <div
                              key={ad.admin_key}
                              className={`rounded-lg p-3 space-y-1.5 border ${cardCls}`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="font-bold text-white min-w-0 break-words">
                                  {ad.display_name}
                                </div>
                                <span className="font-mono text-[11px] text-blue-200 shrink-0">
                                  {fmt(ad.event_count)} IP ในคดีนี้
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                                {inExactDay ? (
                                  <span className="px-2 py-0.5 rounded-full bg-rose-600/30 border border-rose-400/70 text-rose-100 font-bold">
                                    ● ใช้งานตรงวันรับแจ้ง ({fmt(ad.exact_day_events)} IP)
                                  </span>
                                ) : inWindow7d ? (
                                  <span className="px-2 py-0.5 rounded-full bg-amber-500/25 border border-amber-400/60 text-amber-200 font-bold">
                                    ● ใช้งานช่วงก่อเหตุ 7 วัน ({fmt(ad.window_7d_events)} IP)
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full bg-slate-800/80 border border-slate-600/60 text-slate-300">
                                    ไม่พบใช้งานช่วง 7 วัน
                                  </span>
                                )}
                                {ad.window_7d_events > 0 && inExactDay && (
                                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-200 font-semibold">
                                    รวมช่วง 7 วัน: {fmt(ad.window_7d_events)} IP
                                  </span>
                                )}
                                <span className="text-blue-300 font-mono">
                                  ใช้งาน {fmt(ad.active_days_count)} วัน
                                  {ad.first_seen
                                    ? ` (${formatDateDMY(ad.first_seen.slice(0, 10))} – ${formatDateDMY(
                                        ad.last_seen.slice(0, 10)
                                      )})`
                                    : ""}
                                </span>
                              </div>
                              {hasCross && (
                                <div className="space-y-1 pt-1 border-t border-rose-500/30">
                                  <div className="text-[11px] font-bold text-rose-300 flex items-center gap-1">
                                    <Network className="w-3.5 h-3.5" />
                                    พบเป็นแอดมินร่วมในเพจ/คดีอื่นอีก {fmt(ad.other_pages.length)} เพจ:
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {ad.other_pages.slice(0, 8).map((op, i) => (
                                      <span
                                        key={i}
                                        className="px-2 py-0.5 rounded bg-[#05112b] border border-rose-400/40 text-[11px] text-rose-100 inline-flex items-center gap-1"
                                      >
                                        <span className="truncate max-w-[160px]">{op.account_name}</span>
                                        {op.tpo_code && (
                                          <button
                                            type="button"
                                            onClick={() => openCase(op.tpo_code.split("/")[0].trim())}
                                            className="font-mono font-bold text-[#ffd000] hover:underline"
                                            title="คลิกเพื่อเปิดแฟ้มคดีที่เชื่อมโยง"
                                          >
                                            [{op.tpo_code}]
                                          </button>
                                        )}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* 3.5 Admin Usage Timeline Analysis Table */}
                {dossier.admins.length > 0 && (() => {
                  const exactAdminsCount = dossier.admins.filter((a) => a.exact_day_events > 0).length;
                  const win7AdminsCount = dossier.admins.filter((a) => a.window_7d_events > 0).length;
                  const outsideAdminsCount = dossier.admins.length - win7AdminsCount;
                  return (
                    <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <h3 className="text-sm font-bold text-[#ffd000] flex items-center gap-2">
                            <UserCheck className="w-4 h-4" />
                            ตารางวิเคราะห์เส้นไทม์ไลน์การใช้งานแอดมินเพจ (ยืนยันช่วงเวลาใช้งานเทียบวันเกิดเหตุ 7 วัน)
                          </h3>
                          <p className="text-[11px] text-blue-200">
                            อิงจากประวัติวันเวลา UTC+7 ที่ผูกกับชื่อแอดมินในไฟล์ Meta · เทียบกับวันรับแจ้งเหตุ:{" "}
                            <span className="font-mono text-white font-semibold">
                              {dossier.reported_dates.length
                                ? dossier.reported_dates.map((d) => formatDateDMY(d)).join(", ")
                                : "ไม่ระบุ"}
                            </span>
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="px-2 py-0.5 rounded-full bg-rose-600/25 border border-rose-400/60 text-rose-200 font-bold">
                            ตรงวันรับแจ้ง: {fmt(exactAdminsCount)} คน
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-200 font-bold">
                            ช่วง 7 วัน (±3 วัน): {fmt(win7AdminsCount)} คน
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-slate-800/80 border border-slate-600/60 text-slate-300">
                            นอกช่วง 7 วันเท่านั้น: {fmt(outsideAdminsCount)} คน
                          </span>
                          <button
                            type="button"
                            onClick={() => setAdminTimelineOnly7d((v) => !v)}
                            className={`px-2.5 py-1 rounded-lg border font-semibold transition-colors ${
                              adminTimelineOnly7d
                                ? "bg-[#ffd000] border-[#ffd000] text-[#05112b]"
                                : "bg-[#05112b] border-[#244894] text-blue-100 hover:border-[#ffd000]"
                            }`}
                          >
                            {adminTimelineOnly7d ? "แสดงเฉพาะวันช่วง 7 วัน" : "แสดงทุกวัน"}
                          </button>
                        </div>
                      </div>

                      {/* Visual Centered 7-Day Swimlane Timeline */}
                      {dossier.reported_dates.length > 0 && (() => {
                        const parseYmdMs = (ymd: string) => {
                          const m = String(ymd || "").slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
                          if (!m) return NaN;
                          return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
                        };
                        const addDaysYmd = (ymd: string, delta: number) => {
                          const ms = parseYmdMs(ymd);
                          if (!Number.isFinite(ms)) return "";
                          return new Date(ms + delta * 86_400_000).toISOString().slice(0, 10);
                        };
                        const sortedReported = [...dossier.reported_dates]
                          .map((d) => d.slice(0, 10))
                          .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
                          .sort();
                        const anchor =
                          adminTimelineAnchorDate && sortedReported.includes(adminTimelineAnchorDate)
                            ? adminTimelineAnchorDate
                            : sortedReported[sortedReported.length - 1] || "";
                        const anchorMs = parseYmdMs(anchor);
                        const span = adminTimelineSpanDays;
                        if (!anchor || !Number.isFinite(anchorMs)) return null;

                        const diffOf = (ymd: string) => Math.round((parseYmdMs(ymd) - anchorMs) / 86_400_000);
                        const pctOf = (diff: number) => ((diff + span) / (2 * span)) * 100;
                        const winLeftPct = pctOf(-3.5);
                        const winWidthPct = (7 / (2 * span)) * 100;
                        const leftEdgeDate = addDaysYmd(anchor, -span);
                        const rightEdgeDate = addDaysYmd(anchor, span);
                        const winStartDate = addDaysYmd(anchor, -3);
                        const winEndDate = addDaysYmd(anchor, 3);

                        return (
                          <div className="rounded-lg bg-[#05112b] border border-[#1d3a78] p-3 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <div className="flex flex-wrap items-center gap-2 text-blue-200">
                                <span className="font-bold text-amber-300">
                                  เส้นไทม์ไลน์ (ตรงกลาง = ช่วงก่อเหตุ 7 วัน: {formatDateDMY(winStartDate)} –{" "}
                                  {formatDateDMY(winEndDate)})
                                </span>
                                {sortedReported.length > 1 && (
                                  <select
                                    value={anchor}
                                    onChange={(e) => setAdminTimelineAnchorDate(e.target.value)}
                                    className="bg-[#0a1d45] border border-[#244894] rounded px-1.5 py-0.5 text-[10px] font-mono text-white"
                                    title="เลือกวันรับแจ้งเหตุที่จะวางตรงกลางแกนเวลา"
                                  >
                                    {sortedReported.map((d) => (
                                      <option key={d} value={d}>
                                        ศูนย์กลาง: {formatDateDMY(d)}
                                      </option>
                                    ))}
                                  </select>
                                )}
                              </div>
                              <div className="flex items-center gap-1">
                                <span className="text-[10px] text-slate-400 mr-1">ซูมช่วงเวลา:</span>
                                {([14, 30, 60] as const).map((s) => (
                                  <button
                                    key={s}
                                    type="button"
                                    onClick={() => setAdminTimelineSpanDays(s)}
                                    className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${
                                      adminTimelineSpanDays === s
                                        ? "bg-[#ffd000] border-[#ffd000] text-[#05112b]"
                                        : "bg-[#0a1d45] border-[#244894] text-blue-200 hover:border-[#ffd000]"
                                    }`}
                                  >
                                    ±{s} วัน
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="overflow-x-auto pb-1">
                              <div className="min-w-[680px]">
                                {/* Axis Labels Row */}
                                <div className="grid grid-cols-[200px_1fr] items-end gap-2 mb-1">
                                  <div className="text-[10px] text-slate-400 px-1">แอดมินเพจ (เรียงตามความเกี่ยวข้อง)</div>
                                  <div className="relative h-6 text-[10px] font-mono">
                                    <span className="absolute left-0 bottom-0 text-slate-400">
                                      -{span}d ({formatDateDMY(leftEdgeDate)})
                                    </span>
                                    <span
                                      className="absolute bottom-0 -translate-x-1/2 px-1.5 py-0.5 rounded bg-amber-500/25 border border-amber-400/60 text-amber-200 font-bold whitespace-nowrap"
                                      style={{ left: "50%" }}
                                    >
                                      ช่วง 7 วัน · วันรับแจ้ง {formatDateDMY(anchor)}
                                    </span>
                                    <span className="absolute right-0 bottom-0 text-slate-400">
                                      +{span}d ({formatDateDMY(rightEdgeDate)})
                                    </span>
                                  </div>
                                </div>

                                {/* Swimlane Rows with Centered 7-Day Band */}
                                <div className="relative rounded-md border border-[#163066] bg-[#071638]/80 divide-y divide-[#163066]/70">
                                  {/* Background band & Day-0 line aligned to right track column */}
                                  <div className="pointer-events-none absolute inset-y-0 left-[208px] right-0 overflow-hidden">
                                    <div
                                      className="absolute inset-y-0 bg-amber-500/12 border-x border-amber-400/50"
                                      style={{ left: `${winLeftPct}%`, width: `${winWidthPct}%` }}
                                    />
                                    <div
                                      className="absolute inset-y-0 border-l-2 border-dashed border-rose-400/80"
                                      style={{ left: "50%" }}
                                    />
                                  </div>

                                  {dossier.admins.map((ad) => {
                                    const inExact = ad.exact_day_events > 0;
                                    const in7d = ad.window_7d_events > 0;
                                    const diffs = ad.daily_timeline
                                      .map((d) => ({ ...d, diff: diffOf(d.date) }))
                                      .filter((d) => Number.isFinite(d.diff));
                                    const minDiff = diffs.length ? Math.min(...diffs.map((d) => d.diff)) : 0;
                                    const maxDiff = diffs.length ? Math.max(...diffs.map((d) => d.diff)) : 0;
                                    const clampedMin = Math.max(-span, minDiff);
                                    const clampedMax = Math.min(span, maxDiff);
                                    const lineVisible = diffs.length > 0 && maxDiff >= -span && minDiff <= span;
                                    const lineLeftPct = pctOf(clampedMin);
                                    const lineRightPct = pctOf(clampedMax);
                                    const lineColor = inExact
                                      ? "bg-rose-400/80"
                                      : in7d
                                      ? "bg-amber-400/80"
                                      : "bg-sky-500/45";
                                    const visibleDots = diffs.filter((d) => d.diff >= -span && d.diff <= span);

                                    return (
                                      <div
                                        key={ad.admin_key}
                                        className="relative grid grid-cols-[200px_1fr] items-center gap-2 py-2.5 pr-0 hover:bg-[#0d2252]/40 transition-colors"
                                      >
                                        <div className="px-2 min-w-0 flex items-center gap-1.5">
                                          <span
                                            className={`w-2 h-2 rounded-full shrink-0 ${
                                              inExact
                                                ? "bg-rose-400"
                                                : in7d
                                                ? "bg-amber-400"
                                                : "bg-slate-500"
                                            }`}
                                          />
                                          <span
                                            className={`text-[11px] truncate font-semibold ${
                                              inExact
                                                ? "text-rose-100"
                                                : in7d
                                                ? "text-amber-100"
                                                : "text-slate-300"
                                            }`}
                                            title={`${ad.display_name} (รวม ${fmt(ad.event_count)} IP · ช่วง 7 วัน ${fmt(
                                              ad.window_7d_events
                                            )} IP · วันรับแจ้ง ${fmt(ad.exact_day_events)} IP)`}
                                          >
                                            {ad.display_name}
                                          </span>
                                        </div>

                                        <div className="relative h-5">
                                          {/* Baseline guide */}
                                          <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-px bg-[#1d3a78]/60" />

                                          {/* Connecting bar spanning first seen -> last seen */}
                                          {lineVisible && (
                                            <div
                                              className={`absolute top-1/2 -translate-y-1/2 h-1 rounded-full ${lineColor}`}
                                              style={{
                                                left: `${lineLeftPct}%`,
                                                width: `${Math.max(0.6, lineRightPct - lineLeftPct)}%`,
                                              }}
                                              title={`ช่วงใช้งาน: ${formatDateDMY(
                                                ad.first_seen.slice(0, 10)
                                              )} – ${formatDateDMY(ad.last_seen.slice(0, 10))}`}
                                            />
                                          )}

                                          {/* Overflow hints when active outside zoomed span */}
                                          {minDiff < -span && (
                                            <span
                                              className="absolute left-0.5 top-1/2 -translate-y-1/2 text-[9px] text-sky-300 font-bold"
                                              title={`มีประวัติใช้งานก่อนหน้า ${formatDateDMY(
                                                ad.first_seen.slice(0, 10)
                                              )}`}
                                            >
                                              ◀
                                            </span>
                                          )}
                                          {maxDiff > span && (
                                            <span
                                              className="absolute right-0.5 top-1/2 -translate-y-1/2 text-[9px] text-sky-300 font-bold"
                                              title={`มีประวัติใช้งานหลังจาก ${formatDateDMY(
                                                ad.last_seen.slice(0, 10)
                                              )}`}
                                            >
                                              ▶
                                            </span>
                                          )}

                                          {/* Dots for each active day */}
                                          {visibleDots.map((d) => {
                                            const dotPct = pctOf(d.diff);
                                            const dotCls =
                                              d.highlight === "reported_day"
                                                ? "w-3 h-3 bg-rose-400 border-2 border-white shadow-[0_0_8px_rgba(251,113,133,0.9)] z-20"
                                                : d.highlight === "window_7d"
                                                ? "w-2.5 h-2.5 bg-amber-400 border border-[#05112b] shadow-[0_0_6px_rgba(251,191,36,0.7)] z-10"
                                                : "w-2 h-2 bg-sky-400/80 border border-[#05112b]";
                                            const statusTxt =
                                              d.highlight === "reported_day"
                                                ? "ตรงวันรับแจ้ง"
                                                : d.highlight === "window_7d"
                                                ? "ช่วงก่อเหตุ ±3 วัน"
                                                : "นอกช่วง 7 วัน";
                                            return (
                                              <span
                                                key={d.date}
                                                className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full cursor-pointer transition-transform hover:scale-125 ${dotCls}`}
                                                style={{ left: `${dotPct}%` }}
                                                title={`${ad.display_name}\n${formatDateDMY(d.date)} (${statusTxt})\n${fmt(
                                                  d.event_count
                                                )} รายการ · ${fmt(d.unique_ip_count)} IP ไม่ซ้ำ`}
                                              />
                                            );
                                          })}

                                          {!lineVisible && diffs.length > 0 && (
                                            <span className="absolute inset-y-0 left-2 flex items-center text-[10px] text-slate-400 italic">
                                              อยู่นอกช่วง ±{span} วัน ({formatDateDMY(ad.first_seen.slice(0, 10))} –{" "}
                                              {formatDateDMY(ad.last_seen.slice(0, 10))})
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>

                                {/* Legend */}
                                <div className="flex flex-wrap items-center gap-3 mt-2 text-[10px] text-slate-300 px-1">
                                  <span className="inline-flex items-center gap-1">
                                    <span className="w-2.5 h-2.5 rounded-full bg-rose-400 border border-white inline-block" />
                                    ตรงวันรับแจ้ง (Day 0)
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
                                    ช่วงก่อเหตุ 7 วัน (±3 วัน)
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <span className="w-2 h-2 rounded-full bg-sky-400/80 inline-block" />
                                    วันใช้งานอื่น
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <span className="w-4 h-1 rounded-full bg-amber-400/80 inline-block" />
                                    เส้นเชื่อมช่วงวันแรก–ล่าสุดของแอดมิน
                                  </span>
                                  <span className="text-slate-400 ml-auto">
                                    * ชี้เมาส์บนจุดเพื่อดูวันที่และจำนวน IP ได้ทันที
                                  </span>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      <div className="overflow-x-auto rounded-lg border border-[#1d3a78]">
                        <table className="w-full text-xs text-left border-collapse">
                          <thead className="bg-[#05112b] text-blue-200 text-[11px]">
                            <tr className="border-b border-[#1d3a78]">
                              <th className="px-2.5 py-2 text-center w-8">#</th>
                              <th className="px-3 py-2 min-w-[200px]">แอดมินเพจ / UID</th>
                              <th className="px-3 py-2 min-w-[165px]">สถานะยืนยันช่วงก่อเหตุ</th>
                              <th className="px-3 py-2 min-w-[155px]">ช่วงวันใช้งาน (แรก – ล่าสุด)</th>
                              <th className="px-2.5 py-2 text-center min-w-[125px]">IP ทั้งหมด / 7 วัน / วันแจ้ง</th>
                              <th className="px-3 py-2 min-w-[300px]">เส้นไทม์ไลน์วันที่เข้ามาใช้งาน (UTC+7)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#163066]">
                            {dossier.admins.map((ad, idx) => {
                              const inExact = ad.exact_day_events > 0;
                              const in7d = ad.window_7d_events > 0;
                              const rowCls = inExact
                                ? "bg-rose-950/30 hover:bg-rose-950/45"
                                : in7d
                                ? "bg-amber-950/20 hover:bg-amber-950/35"
                                : "bg-[#071638]/70 hover:bg-[#0d2252]";
                              const timelineDays = adminTimelineOnly7d
                                ? ad.daily_timeline.filter((d) => d.highlight !== null)
                                : ad.daily_timeline;
                              const winDays = timelineDays.filter((d) => d.highlight !== null);
                              const otherDays = timelineDays.filter((d) => d.highlight === null);
                              const visibleOtherDays = otherDays.slice(-8);
                              const hiddenOtherCount = Math.max(0, otherDays.length - visibleOtherDays.length);
                              const displayDays = [...winDays, ...visibleOtherDays].sort((a, b) =>
                                a.date.localeCompare(b.date)
                              );
                              return (
                                <tr key={ad.admin_key} className={rowCls}>
                                  <td className="px-2.5 py-2.5 text-center font-mono text-slate-400">{idx + 1}</td>
                                  <td className="px-3 py-2.5">
                                    <div className="font-bold text-white break-words">{ad.display_name}</div>
                                    {ad.other_pages.length > 0 && (
                                      <div className="text-[10px] text-rose-300 font-semibold mt-0.5">
                                        เชื่อมเพจ/คดีอื่น {fmt(ad.other_pages.length)} เพจ
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-3 py-2.5">
                                    {inExact ? (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-600/30 border border-rose-400/70 text-rose-100 font-bold text-[11px]">
                                        ยืนยัน: ตรงวันรับแจ้ง
                                      </span>
                                    ) : in7d ? (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/25 border border-amber-400/60 text-amber-200 font-bold text-[11px]">
                                        ยืนยัน: ช่วง 7 วัน (±3)
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-800/80 border border-slate-600/60 text-slate-300 text-[11px]">
                                        ไม่พบช่วงก่อเหตุ 7 วัน
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2.5 font-mono text-[11px] text-blue-100">
                                    {ad.first_seen ? (
                                      <>
                                        <div>
                                          {formatDateDMY(ad.first_seen.slice(0, 10))} –{" "}
                                          {formatDateDMY(ad.last_seen.slice(0, 10))}
                                        </div>
                                        <div className="text-[10px] text-blue-300">
                                          รวมใช้งาน {fmt(ad.active_days_count)} วัน
                                          {ad.window_7d_days_count > 0
                                            ? ` (ในช่วง 7 วัน: ${fmt(ad.window_7d_days_count)} วัน)`
                                            : ""}
                                        </div>
                                      </>
                                    ) : (
                                      "—"
                                    )}
                                  </td>
                                  <td className="px-2.5 py-2.5 text-center font-mono text-[11px]">
                                    <span className="text-white font-semibold">{fmt(ad.event_count)}</span>
                                    <span className="text-slate-400"> / </span>
                                    <span className={in7d ? "text-amber-300 font-bold" : "text-slate-400"}>
                                      {fmt(ad.window_7d_events)}
                                    </span>
                                    <span className="text-slate-400"> / </span>
                                    <span className={inExact ? "text-rose-300 font-bold" : "text-slate-400"}>
                                      {fmt(ad.exact_day_events)}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2.5">
                                    {displayDays.length === 0 ? (
                                      <span className="text-slate-400 text-[11px]">
                                        {adminTimelineOnly7d ? "ไม่มีวันที่ใช้งานอยู่ในช่วง 7 วัน" : "ไม่มีข้อมูลวันเวลา"}
                                      </span>
                                    ) : (
                                      <div className="flex flex-wrap items-center gap-1">
                                        {hiddenOtherCount > 0 && (
                                          <span
                                            className="px-1.5 py-0.5 rounded bg-[#05112b] border border-[#244894] text-[10px] text-slate-300 font-mono"
                                            title={otherDays
                                              .map((d) => `${formatDateDMY(d.date)} (${d.event_count} IP)`)
                                              .join(", ")}
                                          >
                                            +{fmt(hiddenOtherCount)} วันอื่น
                                          </span>
                                        )}
                                        {displayDays.map((day) => {
                                          const chipCls =
                                            day.highlight === "reported_day"
                                              ? "bg-rose-600/35 border-rose-400/80 text-rose-100 font-bold"
                                              : day.highlight === "window_7d"
                                              ? "bg-amber-500/25 border-amber-400/70 text-amber-200 font-bold"
                                              : "bg-[#05112b] border-[#244894] text-blue-200";
                                          const label =
                                            day.highlight === "reported_day"
                                              ? "ตรงวันรับแจ้ง"
                                              : day.highlight === "window_7d"
                                              ? "ช่วง ±3 วัน"
                                              : "นอกช่วง 7 วัน";
                                          return (
                                            <span
                                              key={day.date}
                                              title={`${formatDateDMY(day.date)} (${label}) · ${fmt(
                                                day.event_count
                                              )} รายการ · ${fmt(day.unique_ip_count)} IP ไม่ซ้ำ`}
                                              className={`px-1.5 py-0.5 rounded border text-[10px] font-mono ${chipCls}`}
                                            >
                                              {formatDateDMY(day.date)} ({fmt(day.event_count)})
                                            </span>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })()}

                {/* 4. Cross-Case Shared Thai Subscriber IPs + Subpoena Letters */}
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                  {/* Cross-Case Shared Thai Subscriber IPs */}
                  <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-4 space-y-2.5">
                    <h3 className="text-sm font-bold text-amber-300 flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4" />
                      ความเชื่อมโยงข้ามคดีผ่าน IP มือถือ/เน็ตบ้านไทยเดียวกัน ({fmt(dossier.cross_case_ips.length)} จุด)
                    </h3>
                    {dossier.cross_case_ips.length === 0 ? (
                      <div className="rounded-lg bg-[#05112b] border border-[#1d3a78] py-6 text-center text-blue-300">
                        ไม่พบหมายเลข IP มือถือ/เน็ตบ้านไทยในคดีนี้ที่ซ้ำกับบัญชีอื่น
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                        {dossier.cross_case_ips.map((ci, idx) => (
                          <div
                            key={idx}
                            className="rounded-lg bg-[#05112b] border border-amber-500/40 p-2.5 flex flex-wrap items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold text-[#ffd000]">{ci.ip}</span>
                                <span className="text-[11px] text-blue-200">
                                  {ci.ip_category_label} · {ci.network}
                                </span>
                              </div>
                              <div className="text-[11px] text-white mt-0.5 truncate">
                                พบในบัญชีอื่น: <strong>{ci.other_account_name}</strong> ({ci.other_platform} ·{" "}
                                {fmt(ci.other_event_count)} IP)
                              </div>
                            </div>
                            {(ci.other_tpo_code || ci.other_inst_id) && (
                              <button
                                type="button"
                                onClick={() =>
                                  openCase(
                                    (ci.other_tpo_code || ci.other_inst_id).split("/")[0].trim()
                                  )
                                }
                                className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 font-mono font-bold text-amber-200 shrink-0"
                                title="คลิกเพื่อเปิดแฟ้มคดีที่เชื่อมโยง"
                              >
                                {ci.other_tpo_code || `INST ${ci.other_inst_id}`}
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Subpoena Letters Summary */}
                  <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-4 space-y-2.5">
                    <h3 className="text-sm font-bold text-violet-300 flex items-center gap-2">
                      <FileText className="w-4 h-4" />
                      สรุปหนังสือหมายเรียกพยานเอกสารในคดีนี้ ({fmt(dossier.subpoenas.length)} ฉบับ)
                    </h3>
                    {dossier.subpoenas.length === 0 ? (
                      <div className="rounded-lg bg-[#05112b] border border-[#1d3a78] py-6 text-center text-blue-300">
                        ยังไม่มีเลขหนังสือหมายเรียกที่บันทึกไว้ในคดีนี้ — สามารถติ๊กเลือก IP ด้านล่างเพื่อออกหมายได้ทันที
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                        {dossier.subpoenas.map((s) => (
                          <div
                            key={s.letter_number}
                            className="rounded-lg bg-[#05112b] border border-violet-500/40 p-2.5 flex flex-wrap items-center justify-between gap-2"
                          >
                            <div>
                              <div className="font-mono font-bold text-white">{s.letter_number}</div>
                              <div className="text-[11px] text-blue-200">
                                ISP: <strong className="text-[#ffd000]">{s.isp_names}</strong> ·{" "}
                                {fmt(s.unique_ip_count)} IP ({fmt(s.event_count)} รายการ)
                              </div>
                            </div>
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                                s.received_count > 0
                                  ? "bg-emerald-900/80 text-emerald-200 border border-emerald-400/50"
                                  : "bg-violet-900/70 text-violet-200 border border-violet-400/40"
                              }`}
                            >
                              {s.status_summary}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* 5. Key IP Events Table (Prioritized + Subpoena Action) */}
                <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] overflow-hidden">
                  <div className="px-4 py-3 bg-[#071638] border-b border-[#1d3a78] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-white mr-2">
                        รายการ IP สำคัญในคดี ({fmt(filteredKeyEvents.length)} รายการ):
                      </span>
                      {(
                        [
                          { id: "all", label: "ทั้งหมด" },
                          { id: "window_7d", label: "เฉพาะช่วงวันเกิดเหตุ ±3 วัน" },
                          { id: "thai_sub", label: "เฉพาะมือถือ + เน็ตบ้านไทย" },
                          { id: "requested", label: "เฉพาะที่ออกหมาย / มีผลตอบกลับ" },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setEvFilter(tab.id)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                            evFilter === tab.id
                              ? "bg-[#ffd000] text-[#05112b]"
                              : "bg-[#05112b] text-blue-200 border border-[#244894] hover:bg-[#10285e]"
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    {isAdmin && selectedKeys.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSubpoenaOpen(true)}
                        className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-bold flex items-center gap-1.5 shadow"
                      >
                        <FileText className="w-3.5 h-3.5" /> ออกหมายเรียกพยานเอกสาร ({selectedKeys.length} รายการ)
                      </button>
                    )}
                  </div>

                  <div className="overflow-x-auto max-h-[460px]">
                    <table className="w-full text-left text-xs border-collapse whitespace-nowrap">
                      <thead className="bg-[#05112b] text-blue-200 sticky top-0 z-10 border-b border-[#ffd000]/40">
                        <tr>
                          {isAdmin && (
                            <th className="px-2.5 py-2.5 text-center w-9">
                              <input
                                type="checkbox"
                                checked={
                                  filteredKeyEvents.length > 0 &&
                                  filteredKeyEvents.every((r) => selectedKeys.includes(r.record_key))
                                }
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedKeys(filteredKeyEvents.map((r) => r.record_key));
                                  } else {
                                    setSelectedKeys([]);
                                  }
                                }}
                                className="accent-[#ffd000] cursor-pointer"
                              />
                            </th>
                          )}
                          <th className="px-3 py-2.5">วัน-เวลา (UTC+7)</th>
                          <th className="px-3 py-2.5 text-[#ffd000]">IP Address</th>
                          <th className="px-2.5 py-2.5 text-center">Port</th>
                          <th className="px-3 py-2.5">กลุ่มประเภท IP</th>
                          <th className="px-3 py-2.5">เครือข่าย (ISP) / ประเทศ</th>
                          <th className="px-3 py-2.5">บัญชี / เหตุการณ์</th>
                          <th className="px-3 py-2.5">สถานะ / เลขหนังสือ</th>
                          <th className="px-3 py-2.5">ผู้จดทะเบียน / ผลลัพธ์</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#163066]">
                        {filteredKeyEvents.map((ev, idx) => {
                          const catMeta = IP_CATEGORY_META[ev.network_category] || IP_CATEGORY_META.UNKNOWN;
                          const rowCls =
                            ev.highlight === "reported_day"
                              ? "bg-[#4c1d2a] hover:bg-[#5f2434] border-l-4 border-l-rose-400"
                              : ev.highlight === "window_7d"
                              ? "bg-[#3d3312] hover:bg-[#4e4117] border-l-4 border-l-amber-400"
                              : idx % 2 === 0
                              ? "bg-[#0a1d45] hover:bg-[#122b63]/80"
                              : "bg-[#081738] hover:bg-[#122b63]/80";
                          return (
                            <tr key={ev.record_key} className={rowCls}>
                              {isAdmin && (
                                <td className="px-2.5 py-2 text-center">
                                  <input
                                    type="checkbox"
                                    checked={selectedKeys.includes(ev.record_key)}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setSelectedKeys((p) => [...p, ev.record_key]);
                                      } else {
                                        setSelectedKeys((p) => p.filter((k) => k !== ev.record_key));
                                      }
                                    }}
                                    className="accent-[#ffd000] cursor-pointer"
                                  />
                                </td>
                              )}
                              <td className="px-3 py-2 font-mono text-blue-100">
                                {formatDateTimeDMY(ev.local_time)}
                              </td>
                              <td className="px-3 py-2 font-mono font-bold text-[#ffd000]">
                                {ev.ip || "—"}
                              </td>
                              <td className="px-2.5 py-2 font-mono text-center text-blue-200">
                                {ev.port ?? "—"}
                              </td>
                              <td className="px-3 py-2">
                                {catMeta.code === "UNKNOWN" ? (
                                  "—"
                                ) : (
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${catMeta.badgeCls}`}
                                  >
                                    {catMeta.shortLabel}
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2 max-w-[190px] truncate" title={ev.network}>
                                <span className="text-white">{ev.isp_normalized || ev.network || "—"}</span>
                                {ev.country && (
                                  <span className="text-blue-300 text-[11px]"> · {ev.country}</span>
                                )}
                              </td>
                              <td className="px-3 py-2 max-w-[190px] truncate text-white" title={ev.account}>
                                {ev.account}{" "}
                                <span className="text-blue-300 text-[11px]">({ev.event_type})</span>
                              </td>
                              <td className="px-3 py-2">
                                <span className="font-semibold text-sky-200">{ev.status_label}</span>
                                {ev.letter_number && (
                                  <span className="ml-1.5 font-mono text-[#ffd000]">
                                    ({ev.letter_number})
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2 max-w-[220px] truncate">
                                {ev.entity_name ? (
                                  <span className="font-bold text-emerald-300">
                                    {ev.entity_name}
                                    {ev.entity_phone ? ` (${ev.entity_phone})` : ""}
                                  </span>
                                ) : (
                                  <span className="text-blue-200">{ev.result || "—"}</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                        {filteredKeyEvents.length === 0 && (
                          <tr>
                            <td colSpan={isAdmin ? 9 : 8} className="py-10 text-center text-blue-300">
                              ไม่มีรายการ IP ในหมวดย่อยที่เลือก
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )
          )}
        </>
      )}

      <SubpoenaBatchModal
        open={subpoenaOpen}
        recordKeys={selectedKeys}
        onClose={() => setSubpoenaOpen(false)}
        onCommitted={() => {
          setSelectedKeys([]);
          if (activeCaseId) loadDossier(activeCaseId);
        }}
      />
    </div>
  );

  if (mode === "modal") {
    return (
      <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-start justify-center overflow-y-auto p-2 sm:p-5">
        <div className="w-full max-w-7xl rounded-2xl bg-[#05112b] border-2 border-[#ffd000]/60 p-3 sm:p-5 shadow-2xl my-2">
          {dossierBody}
        </div>
      </div>
    );
  }

  return dossierBody;
}
