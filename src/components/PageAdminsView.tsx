"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Users,
  Search,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  ShieldAlert,
  Network,
  UserCheck,
} from "lucide-react";
import type { AccountAdminSummary, SharedAdminSummary } from "@/app/api/admins/route";
import { formatDateDMY } from "@/lib/date-format";
import CaseIdLinks from "./CaseIdLinks";

interface AdminKpis {
  total_accounts: number;
  pages_only_count: number;
  accounts_with_admins: number;
  unique_admins_total: number;
  shared_admins_count: number;
  max_admins_per_account: number;
  avg_admins_with_data: number;
}

interface Props {
  onJumpToAccount?: (accountName: string) => void;
  onOpenCaseDossier?: (caseId: string) => void;
}

function fmt(n?: number | null): string {
  return Number(n || 0).toLocaleString("th-TH");
}

function csvEscape(v: unknown): string {
  const s = String(v ?? "");
  return `"${s.replace(/"/g, '""')}"`;
}

export default function PageAdminsView({ onJumpToAccount, onOpenCaseDossier }: Props) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [kpis, setKpis] = useState<AdminKpis | null>(null);
  const [accounts, setAccounts] = useState<AccountAdminSummary[]>([]);
  const [sharedAdmins, setSharedAdmins] = useState<SharedAdminSummary[]>([]);

  const [subTab, setSubTab] = useState<"pages" | "shared">("pages");
  const [search, setSearch] = useState("");
  const [platformFilter, setPlatformFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [adminBucket, setAdminBucket] = useState<"all" | "has_admin" | "multi" | "five_plus" | "none">("has_admin");
  const [scammerOnly, setScammerOnly] = useState(false);
  const [sortBy, setSortBy] = useState<"admin_desc" | "admin_asc" | "events_desc" | "name_asc">("admin_desc");
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [pageLimit, setPageLimit] = useState(100);

  async function loadData(refresh = false) {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/admins${refresh ? "?refresh=1" : ""}`, { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error || `โหลดข้อมูลไม่สำเร็จ (${res.status})`);
        return;
      }
      setKpis(body.kpis || null);
      setAccounts(body.accounts || []);
      setSharedAdmins(body.shared_admins || []);
    } catch {
      setError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData(false);
  }, []);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = accounts.filter((a) => {
      if (platformFilter && a.platform !== platformFilter) return false;
      if (typeFilter) {
        const t = a.meta_account_type || "(ไม่ระบุ)";
        if (t !== typeFilter) return false;
      }
      if (scammerOnly && !a.scammer_case) return false;
      if (adminBucket === "has_admin" && a.admin_count < 1) return false;
      if (adminBucket === "multi" && a.admin_count < 2) return false;
      if (adminBucket === "five_plus" && a.admin_count < 5) return false;
      if (adminBucket === "none" && a.admin_count > 0) return false;

      if (q) {
        const inAcc =
          a.account_name.toLowerCase().includes(q) ||
          a.account_identifier.toLowerCase().includes(q) ||
          a.target_id.toLowerCase().includes(q) ||
          a.inst_id.toLowerCase().includes(q) ||
          a.tpo_code.toLowerCase().includes(q) ||
          a.team.toLowerCase().includes(q) ||
          a.source_files.toLowerCase().includes(q);
        const inAdmins = a.admins.some(
          (ad) => ad.display_name.toLowerCase().includes(q) || ad.uid.toLowerCase().includes(q)
        );
        if (!inAcc && !inAdmins) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === "admin_desc") return b.admin_count - a.admin_count || b.total_events - a.total_events;
      if (sortBy === "admin_asc") return a.admin_count - b.admin_count || b.total_events - a.total_events;
      if (sortBy === "events_desc") return b.total_events - a.total_events || b.admin_count - a.admin_count;
      return a.account_name.localeCompare(b.account_name);
    });
    return sorted;
  }, [accounts, search, platformFilter, typeFilter, adminBucket, scammerOnly, sortBy]);

  const filteredShared = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sharedAdmins.filter((ad) => {
      if (scammerOnly && ad.scammer_pages_count === 0) return false;
      if (q) {
        const hitSelf = ad.display_name.toLowerCase().includes(q) || ad.uid.toLowerCase().includes(q);
        const hitPage = ad.pages.some(
          (p) =>
            p.account_name.toLowerCase().includes(q) ||
            p.target_id.toLowerCase().includes(q) ||
            p.inst_id.toLowerCase().includes(q) ||
            p.tpo_code.toLowerCase().includes(q) ||
            p.source_files.toLowerCase().includes(q)
        );
        if (!hitSelf && !hitPage) return false;
      }
      return true;
    });
  }, [sharedAdmins, search, scammerOnly]);

  function toggleExpand(key: string) {
    setExpandedIds((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function exportCsv() {
    if (subTab === "shared") {
      const headers = [
        "ชื่อแอดมิน",
        "UID",
        "จำนวนเพจที่ดูแลร่วม",
        "จำนวนเพจ Scammer",
        "รวม IP Events",
        "รายละเอียดเพจทั้งหมดที่เกี่ยวข้อง",
      ];
      const rows = filteredShared.map((ad) => [
        ad.display_name,
        ad.uid,
        ad.pages_count,
        ad.scammer_pages_count,
        ad.total_events,
        ad.pages
          .map(
            (p) =>
              `${p.account_name} [${p.platform}${p.tpo_code ? ` | Case ID: ${p.tpo_code}` : ""}${
                p.inst_id ? ` | INST: ${p.inst_id}` : ""
              } | ${p.event_count} IP]`
          )
          .join(" ; "),
      ]);
      const csv = "\ufeff" + [headers, ...rows].map((r) => r.map(csvEscape).join(",")).join("\r\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Shared_Admins_Summary_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      return;
    }

    const headers = [
      "แพลตฟอร์ม",
      "ประเภทบัญชี",
      "เพจ / บัญชี",
      "ชื่อไฟล์",
      "Target ID",
      "เลข Case ID (TPO)",
      "INST ID",
      "Scammer",
      "Team",
      "จำนวนแอดมิน (คน)",
      "จำนวน IP Events",
      "รายชื่อแอดมินทั้งหมด",
    ];
    const rows = filteredAccounts.map((a) => [
      a.platform,
      a.meta_account_type || "",
      a.account_name,
      a.source_files,
      a.target_id,
      a.tpo_code,
      a.inst_id,
      a.scammer_case,
      a.team,
      a.admin_count,
      a.total_events,
      a.admins.map((ad) => `${ad.display_name} (${ad.event_count} IP)`).join(" ; "),
    ]);
    const csv = "\ufeff" + [headers, ...rows].map((r) => r.map(csvEscape).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Page_Admins_Summary_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const maxVisibleAdmins = useMemo(
    () => Math.max(1, ...filteredAccounts.slice(0, pageLimit).map((a) => a.admin_count)),
    [filteredAccounts, pageLimit]
  );

  return (
    <div className="space-y-4">
      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-3.5">
          <div className="text-[11px] text-blue-300">เพจ / บัญชีทั้งหมด</div>
          <div className="text-2xl font-extrabold text-white mt-1 font-mono">{fmt(kpis?.total_accounts)}</div>
          <div className="text-[11px] text-blue-200/80 mt-0.5">
            เป็น Page/Group {fmt(kpis?.pages_only_count)} รายการ
          </div>
        </div>
        <div className="rounded-xl bg-[#0a1d45] border border-[#ffd000]/40 p-3.5">
          <div className="text-[11px] text-[#ffd000]">เพจ/บัญชีที่พบแอดมิน</div>
          <div className="text-2xl font-extrabold text-[#ffd000] mt-1 font-mono">{fmt(kpis?.accounts_with_admins)}</div>
          <div className="text-[11px] text-blue-200/80 mt-0.5">
            เฉลี่ย {kpis?.avg_admins_with_data ?? 0} คน / เพจ
          </div>
        </div>
        <div className="rounded-xl bg-[#0a1d45] border border-sky-500/40 p-3.5">
          <div className="text-[11px] text-sky-300">จำนวนแอดมินทั้งหมด (ไม่ซ้ำ)</div>
          <div className="text-2xl font-extrabold text-sky-300 mt-1 font-mono">{fmt(kpis?.unique_admins_total)}</div>
          <div className="text-[11px] text-blue-200/80 mt-0.5">แยกตาม UID / ชื่อแอดมิน</div>
        </div>
        <div className="rounded-xl bg-[#0a1d45] border border-rose-500/40 p-3.5">
          <div className="text-[11px] text-rose-300">แอดมินดูแลร่วมหลายเพจ (≥ 2)</div>
          <div className="text-2xl font-extrabold text-rose-300 mt-1 font-mono">{fmt(kpis?.shared_admins_count)}</div>
          <div className="text-[11px] text-blue-200/80 mt-0.5">เชื่อมโยงข้ามเพจ / เครือข่าย</div>
        </div>
        <div className="rounded-xl bg-[#0a1d45] border border-emerald-500/40 p-3.5 col-span-2 md:col-span-1">
          <div className="text-[11px] text-emerald-300">จำนวนแอดมินสูงสุดต่อเพจ</div>
          <div className="text-2xl font-extrabold text-emerald-300 mt-1 font-mono">
            {fmt(kpis?.max_admins_per_account)} <span className="text-sm font-normal">คน</span>
          </div>
          <div className="text-[11px] text-blue-200/80 mt-0.5">นับไม่ซ้ำต่อเพจ</div>
        </div>
      </div>

      {/* Mode Switch + Search / Filters */}
      <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-3.5 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSubTab("pages")}
              className={`px-3.5 py-2 rounded-lg font-bold flex items-center gap-1.5 transition-colors ${
                subTab === "pages"
                  ? "bg-[#ffd000] text-[#05112b]"
                  : "bg-[#05112b] text-blue-200 border border-[#244894] hover:bg-[#10285e]"
              }`}
            >
              <Users className="w-4 h-4" /> รายเพจ / บัญชี ({fmt(filteredAccounts.length)})
            </button>
            <button
              type="button"
              onClick={() => setSubTab("shared")}
              className={`px-3.5 py-2 rounded-lg font-bold flex items-center gap-1.5 transition-colors ${
                subTab === "shared"
                  ? "bg-rose-500 text-white"
                  : "bg-[#05112b] text-rose-200 border border-rose-500/40 hover:bg-rose-950/60"
              }`}
            >
              <Network className="w-4 h-4" /> แอดมินดูแลหลายเพจ ({fmt(filteredShared.length)} คน)
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => loadData(true)}
              disabled={loading}
              className="px-3 py-1.5 rounded-lg bg-[#10285e] hover:bg-[#17367d] border border-[#274b9c] text-blue-100 flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#ffd000] ${loading ? "animate-spin" : ""}`} /> รีเฟรช
            </button>
            <button
              type="button"
              onClick={exportCsv}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> ส่งออก CSV (
              {fmt(subTab === "pages" ? filteredAccounts.length : filteredShared.length)})
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
          <div className="relative lg:col-span-2">
            <Search className="w-3.5 h-3.5 text-blue-300 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหาชื่อเพจ, URL, Target ID, Case ID, ชื่อหรือ UID แอดมิน..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-white placeholder-blue-300/60"
            />
          </div>

          {subTab === "pages" && (
            <>
              <select
                value={platformFilter}
                onChange={(e) => setPlatformFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-white"
              >
                <option value="">ทุกแพลตฟอร์ม</option>
                <option value="Facebook">Facebook</option>
                <option value="Instagram">Instagram</option>
                <option value="TikTok">TikTok</option>
              </select>

              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-white"
              >
                <option value="">ทุกประเภทบัญชี</option>
                <option value="Page">Page (เพจ)</option>
                <option value="Group">Group (กลุ่ม)</option>
                <option value="User">User (บัญชีผู้ใช้)</option>
                <option value="InstagramUser">InstagramUser</option>
                <option value="Unknown">Unknown</option>
              </select>

              <select
                value={adminBucket}
                onChange={(e) => setAdminBucket(e.target.value as typeof adminBucket)}
                className="px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-[#ffd000]/50 text-[#ffd000] font-semibold"
              >
                <option value="has_admin">เฉพาะที่พบแอดมิน (≥ 1 คน)</option>
                <option value="multi">มีแอดมินหลายคน (≥ 2 คน)</option>
                <option value="five_plus">มีแอดมินจำนวนมาก (≥ 5 คน)</option>
                <option value="all">แสดงทุกเพจ/บัญชี (รวม 0 คน)</option>
                <option value="none">ไม่พบข้อมูลแอดมิน (0 คน)</option>
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-white"
              >
                <option value="admin_desc">เรียง: แอดมิน มาก → น้อย</option>
                <option value="admin_asc">เรียง: แอดมิน น้อย → มาก</option>
                <option value="events_desc">เรียง: IP Events มาก → น้อย</option>
                <option value="name_asc">เรียง: ชื่อบัญชี A → Z</option>
              </select>
            </>
          )}
        </div>

        <label className="inline-flex items-center gap-2 text-rose-200 font-semibold cursor-pointer">
          <input
            type="checkbox"
            checked={scammerOnly}
            onChange={(e) => setScammerOnly(e.target.checked)}
            className="accent-rose-400 w-3.5 h-3.5"
          />
          <ShieldAlert className="w-3.5 h-3.5 text-rose-400" /> แสดงเฉพาะเคส Scammer
        </label>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-950/80 border border-rose-500/60 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] py-16 text-center text-sm text-blue-200">
          กำลังรวบรวมข้อมูลจำนวนแอดมินของแต่ละเพจและบัญชี...
        </div>
      ) : subTab === "pages" ? (
        /* Table 1: Per Page / Account Admin Counts */
        <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-[#05112b] text-blue-200 border-b border-[#ffd000]/40">
                <tr>
                  <th className="px-3 py-3 w-10 text-center">#</th>
                  <th className="px-3 py-3 min-w-[240px]">เพจ / บัญชีโซเชียล</th>
                  <th className="px-3 py-3 min-w-[170px]">ชื่อไฟล์</th>
                  <th className="px-3 py-3">แพลตฟอร์ม / ประเภท</th>
                  <th className="px-3 py-3 min-w-[145px]">เลข Case ID</th>
                  <th className="px-3 py-3">INST / Scammer</th>
                  <th className="px-3 py-3 text-center min-w-[155px] text-[#ffd000]">จำนวนแอดมิน (คน)</th>
                  <th className="px-3 py-3 text-right">IP Events</th>
                  <th className="px-3 py-3">ช่วงวันที่พบ IP</th>
                  <th className="px-3 py-3 text-center">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#163066]">
                {filteredAccounts.slice(0, pageLimit).map((acc, idx) => {
                  const isOpen = Boolean(expandedIds[`acc-${acc.account_id}`]);
                  const barPct = Math.min(100, Math.round((acc.admin_count / maxVisibleAdmins) * 100));
                  const badgeCls =
                    acc.admin_count >= 10
                      ? "bg-rose-600/90 text-white border border-rose-400"
                      : acc.admin_count >= 5
                      ? "bg-amber-500/90 text-[#05112b] font-extrabold"
                      : acc.admin_count >= 2
                      ? "bg-[#ffd000] text-[#05112b] font-bold"
                      : acc.admin_count === 1
                      ? "bg-sky-600/80 text-white"
                      : "bg-slate-700/70 text-slate-300";

                  return (
                    <React.Fragment key={acc.account_id}>
                      <tr
                        className={`${
                          idx % 2 === 0 ? "bg-[#0a1d45]" : "bg-[#081738]"
                        } hover:bg-[#122b63]/80 transition-colors`}
                      >
                        <td className="px-3 py-2.5 text-center font-mono text-blue-300">{idx + 1}</td>
                        <td className="px-3 py-2.5 max-w-[300px]">
                          <div className="font-semibold text-white truncate" title={acc.account_name}>
                            {acc.account_name}
                          </div>
                          {acc.target_id && (
                            <div className="text-[11px] font-mono text-blue-300/80">ID: {acc.target_id}</div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 max-w-[210px] font-mono text-[11px] text-sky-200 truncate" title={acc.source_files || ""}>
                          {acc.source_files || "—"}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded bg-[#133273] text-[#ffd000] font-semibold mr-1.5">
                            {acc.platform}
                          </span>
                          {acc.meta_account_type && (
                            <span className="px-2 py-0.5 rounded bg-[#05112b] border border-[#244894] text-blue-200">
                              {acc.meta_account_type}
                            </span>
                          )}
                        </td>
                        <td
                          className="px-3 py-2.5 max-w-[200px] font-mono text-[11px] text-amber-200"
                          title={acc.tpo_code || ""}
                        >
                          <CaseIdLinks value={acc.tpo_code} onOpen={onOpenCaseDossier} />
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {acc.scammer_case && (
                              <span className="px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/40 font-semibold">
                                Scammer
                              </span>
                            )}
                            {acc.inst_id ? (
                              <CaseIdLinks
                                value={acc.inst_id}
                                onOpen={onOpenCaseDossier}
                                className="text-slate-200 hover:text-[#ffd000]"
                              />
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </div>
                          {acc.team && <div className="text-[11px] text-blue-300/80">{acc.team}</div>}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center justify-center gap-2">
                            <span className={`px-2.5 py-0.5 rounded-full font-mono text-xs ${badgeCls}`}>
                              {fmt(acc.admin_count)} คน
                            </span>
                          </div>
                          {acc.admin_count > 0 && (
                            <div className="mt-1.5 h-1.5 w-full rounded-full bg-[#05112b] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-[#ffd000] to-amber-400"
                                style={{ width: `${barPct}%` }}
                              />
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-blue-100 whitespace-nowrap">
                          {fmt(acc.total_events)}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-blue-200 whitespace-nowrap">
                          {acc.first_seen ? `${formatDateDMY(acc.first_seen)} – ${formatDateDMY(acc.last_seen)}` : "—"}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-center">
                          <div className="inline-flex items-center gap-1.5">
                            {acc.admin_count > 0 && (
                              <button
                                type="button"
                                onClick={() => toggleExpand(`acc-${acc.account_id}`)}
                                className="px-2.5 py-1 rounded-lg bg-[#133273] hover:bg-[#1a4399] border border-[#ffd000]/40 text-[#ffd000] font-semibold inline-flex items-center gap-1"
                              >
                                {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                                รายชื่อ ({acc.admin_count})
                              </button>
                            )}
                            {onJumpToAccount && (
                              <button
                                type="button"
                                onClick={() => onJumpToAccount(acc.account_name)}
                                className="px-2 py-1 rounded-lg bg-[#0f2454] hover:bg-[#1a3a82] border border-[#244894] text-blue-200 inline-flex items-center gap-1"
                                title="เปิดดูรายการ IP ของบัญชีนี้ในหน้าแดชบอร์ด"
                              >
                                <ExternalLink className="w-3 h-3" /> ดู IP
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {isOpen && acc.admins.length > 0 && (
                        <tr className="bg-[#05112b]">
                          <td colSpan={10} className="px-5 py-3 border-l-4 border-l-[#ffd000]">
                            <div className="text-[11px] font-bold text-[#ffd000] mb-2 flex items-center gap-1.5">
                              <UserCheck className="w-3.5 h-3.5" /> รายชื่อแอดมินทั้งหมดของเพจนี้ ({acc.admins.length} คน)
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                              {acc.admins.map((ad, aIdx) => (
                                <div
                                  key={ad.admin_key}
                                  className="rounded-lg bg-[#0a1d45] border border-[#1d3a78] px-3 py-2 flex items-start justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <div className="font-semibold text-white truncate" title={ad.display_name}>
                                      {aIdx + 1}. {ad.display_name}
                                    </div>
                                    <div className="text-[11px] text-blue-300/80 font-mono mt-0.5">
                                      {fmt(ad.event_count)} IP · {ad.first_seen ? `${formatDateDMY(ad.first_seen)} – ${formatDateDMY(ad.last_seen)}` : "—"}
                                    </div>
                                  </div>
                                  {ad.shared_pages_count >= 2 && (
                                    <span className="px-2 py-0.5 rounded-full bg-rose-950 text-rose-300 border border-rose-500/50 text-[10px] font-bold shrink-0">
                                      ดูแลร่วม {ad.shared_pages_count} เพจ
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
                {filteredAccounts.length === 0 && (
                  <tr>
                    <td colSpan={10} className="py-10 text-center text-blue-300">
                      ไม่พบเพจหรือบัญชีที่ตรงกับเงื่อนไขการค้นหา
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {filteredAccounts.length > pageLimit && (
            <div className="p-3 bg-[#05112b] border-t border-[#1d3a78] text-center">
              <button
                type="button"
                onClick={() => setPageLimit((p) => p + 150)}
                className="px-4 py-1.5 rounded-lg bg-[#133273] hover:bg-[#1a4399] border border-[#ffd000]/40 text-[#ffd000] font-bold text-xs"
              >
                แสดงเพิ่มอีก ({fmt(filteredAccounts.length - pageLimit)} รายการที่เหลือ)
              </button>
            </div>
          )}
        </div>
      ) : (
        /* Table 2: Shared Admins managing >= 2 pages */
        <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-[#05112b] text-blue-200 border-b border-rose-400/40">
                <tr>
                  <th className="px-3 py-3 w-10 text-center">#</th>
                  <th className="px-3 py-3">ชื่อแอดมิน / UID</th>
                  <th className="px-3 py-3 text-center text-rose-300">ดูแลร่วมกี่เพจ</th>
                  <th className="px-3 py-3 text-center text-amber-300">เพจ Scammer</th>
                  <th className="px-3 py-3 text-right">รวม IP Events</th>
                  <th className="px-3 py-3 text-center">ดูเพจที่เกี่ยวข้อง</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#163066]">
                {filteredShared.slice(0, 200).map((ad, idx) => {
                  const isOpen = Boolean(expandedIds[`sh-${ad.admin_key}`]);
                  return (
                    <React.Fragment key={ad.admin_key}>
                      <tr className={`${idx % 2 === 0 ? "bg-[#0a1d45]" : "bg-[#081738]"} hover:bg-[#122b63]/80`}>
                        <td className="px-3 py-2.5 text-center font-mono text-blue-300">{idx + 1}</td>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-white">{ad.display_name}</div>
                          {ad.uid && <div className="text-[11px] font-mono text-blue-300">UID: {ad.uid}</div>}
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <span className="px-2.5 py-0.5 rounded-full bg-rose-600 text-white font-bold font-mono">
                            {fmt(ad.pages_count)} เพจ
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono text-amber-300 font-bold">
                          {ad.scammer_pages_count > 0 ? `${fmt(ad.scammer_pages_count)} เพจ` : "—"}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-blue-100">{fmt(ad.total_events)}</td>
                        <td className="px-3 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => toggleExpand(`sh-${ad.admin_key}`)}
                            className="px-2.5 py-1 rounded-lg bg-[#133273] hover:bg-[#1a4399] border border-rose-400/40 text-rose-200 font-semibold inline-flex items-center gap-1"
                          >
                            {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                            ดู {ad.pages_count} เพจ
                          </button>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-[#05112b]">
                          <td colSpan={6} className="px-5 py-3 border-l-4 border-l-rose-400">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                              {ad.pages.map((p) => (
                                <div
                                  key={p.account_id}
                                  className="rounded-lg bg-[#0a1d45] border border-[#1d3a78] px-3 py-2 flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <div className="font-semibold text-white truncate" title={p.account_name}>
                                      {p.account_name}
                                    </div>
                                    <div className="text-[11px] text-blue-300 font-mono">
                                      {p.platform} · {fmt(p.event_count)} IP
                                      {p.tpo_code ? ` · Case ID: ${p.tpo_code}` : ""}
                                      {p.inst_id ? ` · INST: ${p.inst_id}` : ""}
                                      {p.scammer_case ? " · Scammer" : ""}
                                    </div>
                                    {p.source_files && (
                                      <div className="text-[10px] text-sky-200/80 font-mono truncate mt-0.5" title={p.source_files}>
                                        ไฟล์: {p.source_files}
                                      </div>
                                    )}
                                  </div>
                                  {onJumpToAccount && (
                                    <button
                                      type="button"
                                      onClick={() => onJumpToAccount(p.account_name)}
                                      className="px-2 py-1 rounded bg-[#133273] hover:bg-[#1a4399] text-[#ffd000] text-[11px] font-semibold shrink-0"
                                    >
                                      ดู IP
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
                {filteredShared.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-blue-300">
                      ไม่พบแอดมินที่ดูแลร่วมหลายเพจตามเงื่อนไขที่เลือก
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
