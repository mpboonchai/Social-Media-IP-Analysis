"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Search,
  RefreshCw,
  Download,
  UserCheck,
  Wifi,
  Router,
  ExternalLink,
  Phone,
  MapPin,
  ChevronDown,
  ChevronRight,
  Network,
} from "lucide-react";
import type {
  AccessIpInfo,
  EntityClusterItem,
  KnownEntityDetail,
  SharedIpClusterItem,
  SharedIpv6SubnetItem,
} from "@/app/api/intelligence/cross-case/route";
import { formatDateDMY, formatDateTimeDMY } from "@/lib/date-format";
import { IP_CATEGORY_META } from "@/lib/ip-category";
import CaseIdLinks from "./CaseIdLinks";
import LinkChartCanvas, { type ChartScopeMode } from "./LinkChartCanvas";

interface CrossCaseKpis {
  shared_ips_total: number;
  cross_case_ips_total: number;
  shared_ipv6_subnets_total: number;
  identified_entities_total: number;
  repeat_entities_total: number;
}

interface Props {
  onOpenCaseDossier?: (caseId: string) => void;
  onJumpToSearch?: (searchQuery: string) => void;
}

function fmt(n?: number | null): string {
  return Number(n || 0).toLocaleString("th-TH");
}

function csvEscape(v: unknown): string {
  const s = String(v ?? "");
  return `"${s.replace(/"/g, '""')}"`;
}

function formatAccessIpText(a: AccessIpInfo): string {
  const base = `${a.ip} (${a.isp}, ${a.country})`;
  return a.datetimes && a.datetimes.length > 0
    ? `${base} [${a.datetimes.join(", ")}]`
    : base;
}

function formatKnownEntitiesCsv(entities: KnownEntityDetail[]): string {
  if (!entities.length) return "";
  return entities
    .map((e) => {
      const parts = [e.display_name];
      if (e.user_ids.length) parts.push(`ID: ${e.user_ids.join("/")}`);
      if (e.phones.length) parts.push(`Tel: ${e.phones.join("/")}`);
      if (e.addresses.length) parts.push(`Addr: ${e.addresses.join("/")}`);
      if (e.access_ips.length) {
        parts.push(`Access IP: ${e.access_ips.map(formatAccessIpText).join(" / ")}`);
      }
      return parts.join(" | ");
    })
    .join(" ; ");
}

function KnownEntitiesCell({
  entities,
  requestedEvents,
  letterNumbers,
}: {
  entities: KnownEntityDetail[];
  requestedEvents: number;
  letterNumbers: string[];
}) {
  if (!entities.length) {
    if (requestedEvents > 0) {
      return (
        <span className="text-sky-300">
          ออกหมายแล้ว ({letterNumbers.join(", ") || "รอดำเนินการ"})
        </span>
      );
    }
    return <span className="text-slate-400">ยังไม่ขอข้อมูล</span>;
  }

  return (
    <div className="space-y-1.5 whitespace-normal min-w-[270px] max-w-[380px]">
      {entities.map((ent) => (
        <div
          key={ent.cluster_key}
          className="rounded-lg bg-emerald-950/70 border border-emerald-400/50 px-2.5 py-1.5 space-y-0.5 text-[11px]"
        >
          <div className="font-extrabold text-emerald-200 flex items-center gap-1">
            <span>✅ {ent.display_name}</span>
          </div>
          {ent.user_ids.length > 0 && (
            <div className="font-mono text-emerald-300/90">
              เลขบัตร/ID: {ent.user_ids.join(" , ")}
            </div>
          )}
          {ent.phones.length > 0 && (
            <div className="font-mono font-bold text-[#ffd000] flex items-center gap-1">
              <Phone className="w-3 h-3 shrink-0" />
              <span>{ent.phones.join(" , ")}</span>
            </div>
          )}
          {ent.emails.length > 0 && (
            <div className="font-mono text-sky-200 break-all">
              อีเมล: {ent.emails.join(" , ")}
            </div>
          )}
          {ent.addresses.length > 0 && (
            <div className="text-slate-200 flex items-start gap-1 leading-snug">
              <MapPin className="w-3 h-3 text-rose-300 shrink-0 mt-0.5" />
              <span>{ent.addresses.join(" | ")}</span>
            </div>
          )}
          {ent.access_ips.length > 0 && (
            <div className="font-mono text-violet-200 pt-0.5 leading-snug space-y-0.5">
              <span className="text-violet-300 font-semibold">Access IP ชั้นที่ 2: </span>
              {ent.access_ips.map((a, idx) => (
                <span key={a.ip}>
                  {idx > 0 ? " , " : ""}
                  <span className="text-white font-bold">{a.ip}</span>{" "}
                  <span className="text-violet-300">
                    ({a.isp}, {a.country})
                  </span>
                  {a.datetimes && a.datetimes.length > 0 && (
                    <span className="text-sky-200">
                      {" "}· ใช้งานเมื่อ {a.datetimes.join(", ")}
                    </span>
                  )}
                </span>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export default function CrossCaseGraphView({
  onOpenCaseDossier,
  onJumpToSearch,
}: Props) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [kpis, setKpis] = useState<CrossCaseKpis | null>(null);
  const [sharedIps, setSharedIps] = useState<SharedIpClusterItem[]>([]);
  const [sharedSubnets, setSharedSubnets] = useState<SharedIpv6SubnetItem[]>([]);
  const [entities, setEntities] = useState<EntityClusterItem[]>([]);

  const [subTab, setSubTab] = useState<"ips" | "ipv6" | "entities" | "chart">("ips");
  const [chartScope, setChartScope] = useState<ChartScopeMode>("entities");
  const [chartFocusId, setChartFocusId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [crossCaseOnly, setCrossCaseOnly] = useState(false);
  const [catFilter, setCatFilter] = useState<"" | "HOME_TH" | "MOBILE_TH">("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  function openOnChart(scope: ChartScopeMode, focusNodeId?: string | null) {
    setChartScope(scope);
    setChartFocusId(focusNodeId || null);
    setSubTab("chart");
  }

  const loadGraph = useCallback(async (refresh = false) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/intelligence/cross-case${refresh ? "?refresh=1" : ""}`, {
        cache: "no-store",
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error || `โหลดกราฟสืบโยงข้ามเคสไม่สำเร็จ (${res.status})`);
        return;
      }
      setKpis(body.kpis || null);
      setSharedIps(body.shared_ips || []);
      setSharedSubnets(body.shared_ipv6_subnets || []);
      setEntities(body.entities || []);
    } catch {
      setError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGraph(false);
  }, [loadGraph]);

  const entityMatchesSearch = (ent: KnownEntityDetail, q: string) =>
    ent.display_name.toLowerCase().includes(q) ||
    ent.user_ids.some((u) => u.toLowerCase().includes(q)) ||
    ent.phones.some((p) => p.toLowerCase().includes(q)) ||
    ent.addresses.some((a) => a.toLowerCase().includes(q)) ||
    ent.access_ips.some(
      (a) =>
        a.ip.toLowerCase().includes(q) ||
        a.isp.toLowerCase().includes(q) ||
        a.country.toLowerCase().includes(q)
    );

  const filteredIps = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sharedIps.filter((item) => {
      if (crossCaseOnly && item.case_count < 2) return false;
      if (catFilter && item.network_category !== catFilter) return false;
      if (q) {
        const hit =
          item.ip.toLowerCase().includes(q) ||
          item.isp_normalized.toLowerCase().includes(q) ||
          item.network.toLowerCase().includes(q) ||
          item.known_entity_names.some((n) => n.toLowerCase().includes(q)) ||
          item.known_entities.some((e) => entityMatchesSearch(e, q)) ||
          item.case_ids.some((c) => c.toLowerCase().includes(q)) ||
          item.inst_ids.some((ins) => ins.toLowerCase().includes(q)) ||
          item.accounts.some((a) => a.account_name.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }, [sharedIps, search, crossCaseOnly, catFilter]);

  const filteredSubnets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sharedSubnets.filter((item) => {
      if (crossCaseOnly && item.case_count < 2) return false;
      if (catFilter && item.network_category !== catFilter) return false;
      if (q) {
        const hit =
          item.subnet_prefix.toLowerCase().includes(q) ||
          item.sample_ip.toLowerCase().includes(q) ||
          item.isp_normalized.toLowerCase().includes(q) ||
          item.known_entities.some((e) => entityMatchesSearch(e, q)) ||
          item.case_ids.some((c) => c.toLowerCase().includes(q)) ||
          item.accounts.some((a) => a.account_name.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }, [sharedSubnets, search, crossCaseOnly, catFilter]);

  const filteredEntities = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entities.filter((item) => {
      if (crossCaseOnly && item.case_count < 2 && item.account_count < 2) return false;
      if (q) {
        const hit =
          item.display_name.toLowerCase().includes(q) ||
          item.user_ids.some((u) => u.toLowerCase().includes(q)) ||
          item.phones.some((p) => p.toLowerCase().includes(q)) ||
          item.addresses.some((a) => a.toLowerCase().includes(q)) ||
          item.access_ip_details.some(
            (a) =>
              a.ip.toLowerCase().includes(q) ||
              a.isp.toLowerCase().includes(q) ||
              a.country.toLowerCase().includes(q)
          ) ||
          item.case_ids.some((c) => c.toLowerCase().includes(q)) ||
          item.accounts.some((a) => a.account_name.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }, [entities, search, crossCaseOnly]);

  function exportCsv() {
    if (subTab === "entities") {
      const headers = [
        "ชื่อผู้จดทะเบียน / ตัวตน",
        "เลขบัตร / User ID",
        "เบอร์โทรศัพท์",
        "ที่อยู่",
        "Access IP ชั้นที่ 2 (ผู้ให้บริการ, ประเทศ)",
        "จำนวนคดีที่พบ",
        "จำนวนเพจ/บัญชีที่พบ",
        "เลข Case ID ที่เกี่ยวข้อง",
        "เลขหนังสือหมายเรียก",
      ];
      const rows = filteredEntities.map((e) => [
        e.display_name,
        e.user_ids.join(" / "),
        e.phones.join(" / "),
        e.addresses.join(" | "),
        e.access_ip_details.map(formatAccessIpText).join(" / "),
        e.case_count,
        e.account_count,
        e.case_ids.join(" / "),
        e.letter_numbers.join(" / "),
      ]);
      const csv = "\ufeff" + [headers, ...rows].map((r) => r.map(csvEscape).join(",")).join("\r\n");
      downloadBlob(csv, `CrossCase_Subscriber_Entities_${new Date().toISOString().slice(0, 10)}.csv`);
      return;
    }

    if (subTab === "ipv6") {
      const headers = [
        "IPv6 Subnet /64",
        "กลุ่มประเภท IP",
        "ผู้ให้บริการ (ISP)",
        "จำนวน IP หมุนเวียนใน Subnet",
        "จำนวนบัญชีที่เชื่อมโยง",
        "จำนวน Case ID",
        "เลข Case ID ทั้งหมด",
        "ข้อมูลตัวตนผู้จดทะเบียนที่ทราบแล้ว",
        "รายชื่อเพจ / บัญชีที่เชื่อมโยง",
      ];
      const rows = filteredSubnets.map((s) => [
        s.subnet_prefix,
        s.ip_category_short,
        s.isp_normalized,
        s.distinct_ips_in_subnet,
        s.account_count,
        s.case_count,
        s.case_ids.join(" / "),
        formatKnownEntitiesCsv(s.known_entities),
        s.accounts.map((a) => `${a.account_name} (${a.event_count} IP)`).join(" ; "),
      ]);
      const csv = "\ufeff" + [headers, ...rows].map((r) => r.map(csvEscape).join(",")).join("\r\n");
      downloadBlob(csv, `CrossCase_IPv6_Subnets_${new Date().toISOString().slice(0, 10)}.csv`);
      return;
    }

    const headers = [
      "หมายเลข IP ร่วม",
      "กลุ่มประเภท IP",
      "ผู้ให้บริการ (ISP)",
      "จำนวนเพจ/บัญชีที่เชื่อมโยง",
      "จำนวน Case ID",
      "รวมเหตุการณ์ IP",
      "ข้อมูลตัวตนผู้จดทะเบียนที่ทราบแล้ว",
      "เลข Case ID ทั้งหมด",
      "รายชื่อเพจ / บัญชีทั้งหมด",
    ];
    const rows = filteredIps.map((i) => [
      i.ip,
      i.ip_category_short,
      i.isp_normalized,
      i.account_count,
      i.case_count,
      i.total_events,
      formatKnownEntitiesCsv(i.known_entities) || i.known_entity_names.join(" / "),
      i.case_ids.join(" / "),
      i.accounts.map((a) => `${a.account_name} (${a.event_count} IP)`).join(" ; "),
    ]);
    const csv = "\ufeff" + [headers, ...rows].map((r) => r.map(csvEscape).join(",")).join("\r\n");
    downloadBlob(csv, `CrossCase_Shared_Thai_IPs_${new Date().toISOString().slice(0, 10)}.csv`);
  }

  function downloadBlob(csv: string, filename: string) {
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4 text-xs">
      {/* 5 Clickable Intelligence KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => {
            setSubTab("ips");
            setCrossCaseOnly(false);
          }}
          className={`text-left rounded-xl bg-[#0a1d45] border p-3.5 transition ${
            subTab === "ips" && !crossCaseOnly
              ? "border-[#ffd000] ring-1 ring-[#ffd000]"
              : "border-[#1d3a78] hover:border-blue-400"
          }`}
        >
          <div className="text-[11px] text-blue-300">IP ไทยร่วมหลายเพจ/บัญชี (Top)</div>
          <div className="text-2xl font-extrabold text-white font-mono mt-1">
            {fmt(kpis?.shared_ips_total)}
          </div>
          <div className="text-[11px] text-blue-200/80 mt-0.5">เฉพาะมือถือ & เน็ตบ้านไทย (ตัด Cloud/VPN)</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSubTab("ips");
            setCrossCaseOnly(true);
          }}
          className={`text-left rounded-xl bg-[#0a1d45] border p-3.5 transition ${
            subTab === "ips" && crossCaseOnly
              ? "border-rose-400 ring-1 ring-rose-400"
              : "border-rose-500/50 hover:border-rose-400"
          }`}
        >
          <div className="text-[11px] text-rose-300 font-bold">🚨 IP ไทยเชื่อมข้ามหลายคดี (≥ 2 Case ID)</div>
          <div className="text-2xl font-extrabold text-rose-400 font-mono mt-1">
            {fmt(kpis?.cross_case_ips_total)}
          </div>
          <div className="text-[11px] text-rose-200/80 mt-0.5">เชื่อมแก๊งเดียวกันต่างเลขเคส</div>
        </button>

        <button
          type="button"
          onClick={() => setSubTab("ipv6")}
          className={`text-left rounded-xl bg-[#0a1d45] border p-3.5 transition ${
            subTab === "ipv6"
              ? "border-sky-400 ring-1 ring-sky-400"
              : "border-sky-500/40 hover:border-sky-400"
          }`}
        >
          <div className="text-[11px] text-sky-300 font-bold">📡 เราเตอร์/ซิม IPv6 /64 เดียวกัน</div>
          <div className="text-2xl font-extrabold text-sky-300 font-mono mt-1">
            {fmt(kpis?.shared_ipv6_subnets_total)}
          </div>
          <div className="text-[11px] text-blue-200/80 mt-0.5">จับคู่ได้แม้ IP ต่อท้ายหมุนเวียน</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSubTab("entities");
            setCrossCaseOnly(false);
          }}
          className={`text-left rounded-xl bg-[#0a1d45] border p-3.5 transition ${
            subTab === "entities" && !crossCaseOnly
              ? "border-emerald-400 ring-1 ring-emerald-400"
              : "border-emerald-500/40 hover:border-emerald-400"
          }`}
        >
          <div className="text-[11px] text-emerald-300 font-bold">👤 สมุดตัวตนผู้จดทะเบียนจาก ISP</div>
          <div className="text-2xl font-extrabold text-emerald-400 font-mono mt-1">
            {fmt(kpis?.identified_entities_total)}
          </div>
          <div className="text-[11px] text-blue-200/80 mt-0.5">จัดกลุ่มตามเลขบัตร / เบอร์ / ชื่อ</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSubTab("entities");
            setCrossCaseOnly(true);
          }}
          className={`col-span-2 sm:col-span-1 text-left rounded-xl bg-[#0a1d45] border p-3.5 transition ${
            subTab === "entities" && crossCaseOnly
              ? "border-amber-400 ring-1 ring-amber-400"
              : "border-amber-500/50 hover:border-amber-400"
          }`}
        >
          <div className="text-[11px] text-amber-300 font-bold">🎯 ผู้จดทะเบียนโผล่ซ้ำหลายบัญชี/คดี</div>
          <div className="text-2xl font-extrabold text-amber-300 font-mono mt-1">
            {fmt(kpis?.repeat_entities_total)}
          </div>
          <div className="text-[11px] text-amber-200/80 mt-0.5">เป้าหมายสำคัญระดับเครือข่าย</div>
        </button>
      </div>

      {/* Sub-tab Switcher & Filters */}
      <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSubTab("ips")}
              className={`px-3.5 py-2 rounded-lg font-bold flex items-center gap-1.5 transition ${
                subTab === "ips"
                  ? "bg-[#ffd000] text-[#05112b]"
                  : "bg-[#05112b] text-blue-200 border border-[#244894] hover:bg-[#10285e]"
              }`}
            >
              <Wifi className="w-4 h-4" /> IP มือถือ/เน็ตบ้านไทยร่วม ({fmt(filteredIps.length)})
            </button>
            <button
              type="button"
              onClick={() => setSubTab("ipv6")}
              className={`px-3.5 py-2 rounded-lg font-bold flex items-center gap-1.5 transition ${
                subTab === "ipv6"
                  ? "bg-sky-400 text-[#05112b]"
                  : "bg-[#05112b] text-sky-200 border border-sky-500/40 hover:bg-[#10285e]"
              }`}
            >
              <Router className="w-4 h-4" /> เราเตอร์/ซิม IPv6 /64 ร่วม ({fmt(filteredSubnets.length)})
            </button>
            <button
              type="button"
              onClick={() => setSubTab("entities")}
              className={`px-3.5 py-2 rounded-lg font-bold flex items-center gap-1.5 transition ${
                subTab === "entities"
                  ? "bg-emerald-400 text-[#05112b]"
                  : "bg-[#05112b] text-emerald-200 border border-emerald-500/40 hover:bg-[#10285e]"
              }`}
            >
              <UserCheck className="w-4 h-4" /> ตัวตนผู้จดทะเบียน ISP ({fmt(filteredEntities.length)})
            </button>
            <button
              type="button"
              onClick={() => {
                setChartFocusId(null);
                setSubTab("chart");
              }}
              className={`px-3.5 py-2 rounded-lg font-bold flex items-center gap-1.5 transition ${
                subTab === "chart"
                  ? "bg-violet-400 text-[#05112b] shadow"
                  : "bg-[#05112b] text-violet-200 border border-violet-400/50 hover:bg-[#10285e]"
              }`}
            >
              <Network className="w-4 h-4" /> ชาร์ทความเชื่อมโยง (i2 Analysis)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => loadGraph(true)}
              disabled={loading}
              className="px-3 py-1.5 rounded-lg bg-[#10285e] hover:bg-[#17367d] border border-[#274b9c] text-blue-100 flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#ffd000] ${loading ? "animate-spin" : ""}`} />
              ประมวลผลใหม่
            </button>
            {subTab !== "chart" && (
              <button
                type="button"
                onClick={exportCsv}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> ส่งออก CSV
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-blue-300 absolute left-3 top-2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหา IP, Subnet /64, ชื่อเพจ/บัญชี, เลข Case ID, ชื่อ-สกุล/เบอร์โทรผู้จดทะเบียน..."
              className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-white placeholder-blue-300/60 focus:outline-none focus:border-[#ffd000]"
            />
          </div>

          {subTab !== "entities" && subTab !== "chart" && (
            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value as typeof catFilter)}
              className="px-3 py-1.5 rounded-lg bg-[#05112b] border border-[#ffd000]/50 text-[#ffd000] font-semibold"
            >
              <option value="">มือถือ + เน็ตบ้านไทยทั้งหมด</option>
              <option value="HOME_TH">🏠 เฉพาะเน็ตบ้าน/ไฟเบอร์ไทย (แม่นยำสูงสุด)</option>
              <option value="MOBILE_TH">📱 เฉพาะมือถือไทย</option>
            </select>
          )}

          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-950/60 border border-rose-400/50 text-rose-200 font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={crossCaseOnly}
              onChange={(e) => setCrossCaseOnly(e.target.checked)}
              className="accent-rose-400"
            />
            <span>เฉพาะที่เชื่อมข้าม ≥ 2 คดี (Case ID)</span>
          </label>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-950/80 border border-rose-500/60 px-4 py-3 text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] py-16 text-center text-sm text-blue-200">
          กำลังวิเคราะห์กราฟความเชื่อมโยง IP ร่วม, IPv6 /64 และตัวตนผู้จดทะเบียนข้ามคดี...
        </div>
      ) : subTab === "chart" ? (
        <LinkChartCanvas
          sharedIps={sharedIps}
          sharedSubnets={sharedSubnets}
          entities={entities}
          search={search}
          crossCaseOnly={crossCaseOnly}
          initialScope={chartScope}
          initialFocusId={chartFocusId}
          onOpenCaseDossier={onOpenCaseDossier}
          onJumpToSearch={onJumpToSearch}
        />
      ) : subTab === "ips" ? (
        /* ==================== SUB-TAB 1: SHARED EXACT THAI SUBSCRIBER IPS ==================== */
        <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse whitespace-nowrap">
              <thead className="bg-[#05112b] text-blue-200 border-b border-[#ffd000]/40">
                <tr>
                  <th className="px-3 py-3 text-center w-10">#</th>
                  <th className="px-3 py-3 text-[#ffd000]">หมายเลข IP ร่วม</th>
                  <th className="px-3 py-3">ประเภท / ผู้ให้บริการ ISP</th>
                  <th className="px-3 py-3 text-center">เชื่อมกี่บัญชี</th>
                  <th className="px-3 py-3 text-center text-rose-300">เชื่อมกี่คดี</th>
                  <th className="px-3 py-3">เลข Case ID ที่เชื่อมโยง</th>
                  <th className="px-3 py-3">ผู้จดทะเบียนที่ทราบแล้ว</th>
                  <th className="px-3 py-3 text-center">ดูบัญชีที่เชื่อมกัน</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#163066]">
                {filteredIps.map((item, idx) => {
                  const isOpen = Boolean(expanded[`ip-${item.ip}`]);
                  const catMeta = IP_CATEGORY_META[item.network_category] || IP_CATEGORY_META.UNKNOWN;
                  return (
                    <React.Fragment key={item.ip}>
                      <tr
                        className={`${
                          idx % 2 === 0 ? "bg-[#0a1d45]" : "bg-[#081738]"
                        } hover:bg-[#122b63]/80`}
                      >
                        <td className="px-3 py-2.5 text-center font-mono text-blue-300">{idx + 1}</td>
                        <td className="px-3 py-2.5 font-mono font-bold text-[#ffd000]">
                          {item.ip}
                          <div className="text-[10px] text-blue-300 font-normal">
                            รวม {fmt(item.total_events)} IP Events
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold mr-1.5 ${catMeta.badgeCls}`}>
                            {catMeta.shortLabel}
                          </span>
                          <span className="text-white font-semibold">{item.isp_normalized}</span>
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <span className="px-2.5 py-0.5 rounded-full bg-[#133273] text-[#ffd000] font-bold font-mono">
                            {fmt(item.account_count)} บัญชี
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          {item.case_count >= 2 ? (
                            <span className="px-2.5 py-0.5 rounded-full bg-rose-600 text-white font-extrabold font-mono">
                              {fmt(item.case_count)} คดี
                            </span>
                          ) : (
                            <span className="font-mono text-blue-200">{fmt(item.case_count)} คดี</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 max-w-[240px] truncate">
                          <CaseIdLinks
                            value={(item.case_ids.length ? item.case_ids : item.inst_ids).join(" / ")}
                            onOpen={onOpenCaseDossier}
                          />
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <KnownEntitiesCell
                            entities={item.known_entities}
                            requestedEvents={item.requested_events}
                            letterNumbers={item.letter_numbers}
                          />
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setExpanded((p) => ({ ...p, [`ip-${item.ip}`]: !p[`ip-${item.ip}`] }))
                              }
                              className="px-2.5 py-1 rounded-lg bg-[#133273] hover:bg-[#1a4399] border border-[#ffd000]/40 text-[#ffd000] font-bold inline-flex items-center gap-1"
                            >
                              {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                              ดู {item.account_count} บัญชี
                            </button>
                            <button
                              type="button"
                              onClick={() => openOnChart("ips", `ip:${item.ip}`)}
                              className="px-2 py-1 rounded-lg bg-violet-900/70 hover:bg-violet-700 border border-violet-400/50 text-violet-200 font-bold inline-flex items-center gap-1"
                              title="ดูแผนผังความเชื่อมโยง i2 เฉพาะ IP นี้"
                            >
                              <Network className="w-3.5 h-3.5" /> i2
                            </button>
                            {onJumpToSearch && (
                              <button
                                type="button"
                                onClick={() => onJumpToSearch(item.ip)}
                                className="p-1.5 rounded-lg bg-[#0f2454] hover:bg-[#163475] text-blue-200"
                                title="กรองดู IP นี้ในหน้าแดชบอร์ด"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-[#05112b]">
                          <td colSpan={8} className="px-5 py-3 border-l-4 border-l-[#ffd000]">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                              {item.accounts.map((acc) => (
                                <div
                                  key={acc.account_id}
                                  className="rounded-lg bg-[#0a1d45] border border-[#1d3a78] px-3 py-2 flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <div className="font-bold text-white truncate" title={acc.account_name}>
                                      <span className="text-[#ffd000] mr-1.5">[{acc.platform}]</span>
                                      {acc.account_name}
                                    </div>
                                    <div className="text-[11px] text-blue-200 font-mono mt-0.5">
                                      {fmt(acc.event_count)} IP ·{" "}
                                      {acc.first_seen ? `${formatDateDMY(acc.first_seen.slice(0, 10))} – ${formatDateDMY(acc.last_seen.slice(0, 10))}` : ""}
                                    </div>
                                  </div>
                                  <div className="shrink-0">
                                    <CaseIdLinks
                                      value={acc.tpo_code || acc.inst_id}
                                      onOpen={onOpenCaseDossier}
                                    />
                                  </div>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
                {filteredIps.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-blue-300">
                      ไม่พบกลุ่ม IP ร่วมที่ตรงกับตัวกรอง
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : subTab === "ipv6" ? (
        /* ==================== SUB-TAB 2: SHARED IPV6 /64 SUBNETS ==================== */
        <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse whitespace-nowrap">
              <thead className="bg-[#05112b] text-blue-200 border-b border-sky-400/40">
                <tr>
                  <th className="px-3 py-3 text-center w-10">#</th>
                  <th className="px-3 py-3 text-sky-300">วงแลน / เราเตอร์ IPv6 Subnet (/64)</th>
                  <th className="px-3 py-3">ผู้ให้บริการ ISP</th>
                  <th className="px-3 py-3 text-center">IP หมุนเวียน</th>
                  <th className="px-3 py-3 text-center">เชื่อมกี่บัญชี</th>
                  <th className="px-3 py-3">เลข Case ID ที่เชื่อมโยง</th>
                  <th className="px-3 py-3">ผู้จดทะเบียนที่ทราบแล้ว</th>
                  <th className="px-3 py-3 text-center">ดูบัญชีในวง /64 นี้</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#163066]">
                {filteredSubnets.map((sub, idx) => {
                  const isOpen = Boolean(expanded[`sub-${sub.subnet_prefix}`]);
                  const catMeta = IP_CATEGORY_META[sub.network_category] || IP_CATEGORY_META.UNKNOWN;
                  return (
                    <React.Fragment key={sub.subnet_prefix}>
                      <tr className={`${idx % 2 === 0 ? "bg-[#0a1d45]" : "bg-[#081738]"} hover:bg-[#122b63]/80`}>
                        <td className="px-3 py-2.5 text-center font-mono text-blue-300">{idx + 1}</td>
                        <td className="px-3 py-2.5 font-mono font-bold text-sky-300">
                          {sub.subnet_prefix}
                          <div className="text-[10px] text-blue-300 font-normal">
                            ตัวอย่าง: {sub.sample_ip}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold mr-1.5 ${catMeta.badgeCls}`}>
                            {catMeta.shortLabel}
                          </span>
                          <span className="text-white font-semibold">{sub.isp_normalized}</span>
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono text-blue-100">
                          {fmt(sub.distinct_ips_in_subnet)} IP
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <span className="px-2.5 py-0.5 rounded-full bg-sky-700 text-white font-bold font-mono">
                            {fmt(sub.account_count)} บัญชี
                          </span>
                        </td>
                        <td className="px-3 py-2.5 max-w-[260px] truncate">
                          <CaseIdLinks
                            value={(sub.case_ids.length ? sub.case_ids : sub.inst_ids).join(" / ")}
                            onOpen={onOpenCaseDossier}
                          />
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <KnownEntitiesCell
                            entities={sub.known_entities}
                            requestedEvents={sub.requested_events}
                            letterNumbers={sub.letter_numbers}
                          />
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setExpanded((p) => ({
                                  ...p,
                                  [`sub-${sub.subnet_prefix}`]: !p[`sub-${sub.subnet_prefix}`],
                                }))
                              }
                              className="px-2.5 py-1 rounded-lg bg-[#133273] hover:bg-[#1a4399] border border-sky-400/40 text-sky-200 font-bold inline-flex items-center gap-1"
                            >
                              {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                              ดู {sub.account_count} บัญชี
                            </button>
                            <button
                              type="button"
                              onClick={() => openOnChart("ipv6", `sub:${sub.subnet_prefix}`)}
                              className="px-2 py-1 rounded-lg bg-violet-900/70 hover:bg-violet-700 border border-violet-400/50 text-violet-200 font-bold inline-flex items-center gap-1"
                              title="ดูแผนผังความเชื่อมโยง i2 เฉพาะ Subnet /64 นี้"
                            >
                              <Network className="w-3.5 h-3.5" /> i2
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-[#05112b]">
                          <td colSpan={8} className="px-5 py-3 border-l-4 border-l-sky-400">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                              {sub.accounts.map((acc, aIdx) => (
                                <div
                                  key={aIdx}
                                  className="rounded-lg bg-[#0a1d45] border border-[#1d3a78] px-3 py-2 flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <div className="font-bold text-white truncate">
                                      <span className="text-[#ffd000] mr-1.5">[{acc.platform}]</span>
                                      {acc.account_name}
                                    </div>
                                    <div className="text-[11px] font-mono text-blue-300">
                                      {fmt(acc.event_count)} เหตุการณ์ในวง /64 นี้
                                    </div>
                                  </div>
                                  <CaseIdLinks
                                    value={acc.tpo_code || acc.inst_id}
                                    onOpen={onOpenCaseDossier}
                                  />
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
                {filteredSubnets.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-blue-300">
                      ไม่พบวง IPv6 /64 ร่วมตามเงื่อนไขที่เลือก
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* ==================== SUB-TAB 3: IDENTIFIED SUBSCRIBER ENTITIES ==================== */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {filteredEntities.length === 0 ? (
            <div className="lg:col-span-2 rounded-xl bg-[#0a1d45] border border-[#1d3a78] py-12 text-center text-blue-300">
              ไม่พบข้อมูลตัวตนผู้จดทะเบียนที่ตรงกับเงื่อนไขการค้นหา
            </div>
          ) : (
            filteredEntities.map((ent) => {
              const isRepeat = ent.case_count >= 2 || ent.account_count >= 2;
              return (
                <div
                  key={ent.cluster_key}
                  className={`rounded-xl p-4 space-y-2.5 border ${
                    isRepeat
                      ? "bg-rose-950/30 border-rose-400/60"
                      : "bg-[#0a1d45] border-emerald-500/40"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-extrabold text-white flex items-center gap-2">
                        <span>{ent.display_name}</span>
                        {isRepeat && (
                          <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold">
                            พบซ้ำ {ent.case_count} คดี / {ent.account_count} บัญชี
                          </span>
                        )}
                      </div>
                      {ent.user_ids.length > 0 && (
                        <div className="text-[11px] font-mono text-emerald-300 mt-0.5">
                          เลขบัตร / User ID: {ent.user_ids.join(" , ")}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openOnChart("entities", `ent:${ent.cluster_key}`)}
                        className="px-2 py-0.5 rounded bg-violet-900/70 hover:bg-violet-700 border border-violet-400/50 text-violet-200 font-bold text-[11px] inline-flex items-center gap-1"
                        title="ดูแผนผังความเชื่อมโยง i2 เฉพาะบุคคล/กลุ่มนี้"
                      >
                        <Network className="w-3 h-3" /> ชาร์ท i2
                      </button>
                      <span className="px-2 py-0.5 rounded bg-[#05112b] border border-[#244894] font-mono text-[11px] text-[#ffd000]">
                        {fmt(ent.event_count)} IP
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1 text-[11px] text-blue-100">
                    {ent.phones.length > 0 && (
                      <div className="flex items-center gap-1.5 font-mono font-bold text-[#ffd000]">
                        <Phone className="w-3.5 h-3.5" /> {ent.phones.join(" , ")}
                      </div>
                    )}
                    {ent.addresses.length > 0 && (
                      <div className="flex items-start gap-1.5 text-slate-200">
                        <MapPin className="w-3.5 h-3.5 text-rose-300 shrink-0 mt-0.5" />
                        <span>{ent.addresses.join(" | ")}</span>
                      </div>
                    )}
                    {ent.access_ip_details.length > 0 && (
                      <div className="font-mono text-violet-200 leading-snug">
                        <span className="text-violet-300 font-semibold">Access IP ชั้นที่ 2: </span>
                        {ent.access_ip_details.map((a, idx) => (
                          <span key={a.ip}>
                            {idx > 0 ? " , " : ""}
                            <span className="text-white font-bold">{a.ip}</span>{" "}
                            <span className="text-violet-300">
                              ({a.isp}, {a.country})
                            </span>
                            {a.datetimes && a.datetimes.length > 0 && (
                              <span className="text-sky-200">
                                {" "}· ใช้งานเมื่อ {a.datetimes.join(", ")}
                              </span>
                            )}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="pt-2 border-t border-[#1d3a78] space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-blue-300 font-semibold">เชื่อมโยงคดี:</span>
                      <CaseIdLinks
                        value={(ent.case_ids.length ? ent.case_ids : ent.inst_ids).join(" / ")}
                        onOpen={onOpenCaseDossier}
                      />
                    </div>
                    <div className="space-y-1 max-h-28 overflow-y-auto">
                      {ent.accounts.slice(0, 6).map((a, i) => (
                        <div
                          key={i}
                          className="text-[11px] font-mono text-blue-200 bg-[#05112b] px-2.5 py-1 rounded border border-[#163066] flex items-center justify-between gap-2"
                        >
                          <span className="truncate">
                            <strong className="text-white">{a.account_name}</strong> · {a.ip}
                          </span>
                          <span className="text-blue-300 shrink-0">
                            {formatDateTimeDMY(a.local_time)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
