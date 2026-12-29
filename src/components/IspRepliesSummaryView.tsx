"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Building2,
  RefreshCw,
  Search,
  ChevronDown,
  ChevronRight,
  ArrowRight,
  Copy,
  Check,
  Download,
  Printer,
  AlertTriangle,
  Globe,
  ShieldCheck,
  FileText,
  Server,
  UserCheck,
} from "lucide-react";
import type {
  Hop2AccessItem,
  IspReplyProviderSummary,
} from "@/app/api/intelligence/isp-replies/route";
import { formatDateTimeDMY } from "@/lib/date-format";
import CaseIdLinks from "./CaseIdLinks";

interface ApiKpis {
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
  onOpenCaseDossier?: (caseId: string) => void;
  onJumpToSearch?: (q: string) => void;
}

function fmt(n?: number | null): string {
  return Number(n || 0).toLocaleString("th-TH");
}

function csvCell(v: unknown): string {
  return `"${String(v ?? "").replace(/"/g, '""')}"`;
}

export default function IspRepliesSummaryView({ onOpenCaseDossier, onJumpToSearch }: Props) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [kpis, setKpis] = useState<ApiKpis | null>(null);
  const [providers, setProviders] = useState<IspReplyProviderSummary[]>([]);
  const [hop2List, setHop2List] = useState<Hop2AccessItem[]>([]);

  const [subTab, setSubTab] = useState<"providers" | "hop2" | "brief">("providers");
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState<"all" | "datacenter" | "has_hop2" | "thai_hop2">("all");
  const [expandedIsps, setExpandedIsps] = useState<Record<string, boolean>>({});
  const [copiedBrief, setCopiedBrief] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/intelligence/isp-replies", { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error || `โหลดข้อมูลไม่สำเร็จ (${res.status})`);
        return;
      }
      setKpis(body.kpis || null);
      const provs = (body.providers || []) as IspReplyProviderSummary[];
      setProviders(provs);
      setHop2List((body.hop2_followups || []) as Hop2AccessItem[]);
      // Auto-expand Data Center providers & top 3 providers for immediate readability
      const initialExpand: Record<string, boolean> = {};
      provs.forEach((p, idx) => {
        if (p.is_datacenter || p.hop2_count > 0 || idx < 2) {
          initialExpand[p.isp_name] = true;
        }
      });
      setExpandedIsps(initialExpand);
    } catch {
      setError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredProviders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return providers
      .map((p) => {
        if (scope === "datacenter" && !p.is_datacenter) return null;
        if (scope === "has_hop2" && p.hop2_count === 0) return null;
        if (scope === "thai_hop2" && p.hop2_thai_count === 0) return null;

        if (!q) return p;

        const ispMatches = p.isp_name.toLowerCase().includes(q);
        if (ispMatches) return p;

        const matchedSubs = p.sub_lessors.filter((s) => {
          const hay = [
            s.entity_name,
            s.entity_user_id,
            s.entity_phone,
            s.entity_email,
            s.entity_address,
            s.entity_country,
            s.entity_payment,
            s.entity_account_no,
            s.unique_ips.join(" "),
            s.letters.join(" "),
            s.cases.join(" "),
            s.accounts.join(" "),
            s.results.join(" "),
            s.access_hops
              .map(
                (h) =>
                  `${h.access_ip} ${h.access_isp} ${h.access_network} ${h.access_ip_country} ${h.access_service}`
              )
              .join(" "),
          ]
            .join(" ")
            .toLowerCase();
          return hay.includes(q);
        });
        if (!matchedSubs.length) return null;
        return { ...p, sub_lessors: matchedSubs };
      })
      .filter((x): x is IspReplyProviderSummary => x !== null);
  }, [providers, search, scope]);

  const filteredHop2 = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hop2List.filter((h) => {
      if (scope === "datacenter" && !h.source_is_datacenter) return false;
      if (scope === "thai_hop2" && !h.is_thai_hop2) return false;
      if (!q) return true;
      return [
        h.source_isp,
        h.source_ip,
        h.entity_name,
        h.entity_user_id,
        h.entity_phone,
        h.entity_email,
        h.letter_number,
        h.tpo_code,
        h.account,
        h.access_ip,
        h.access_isp,
        h.access_network,
        h.access_ip_country,
        h.access_service,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [hop2List, search, scope]);

  const executiveBriefText = useMemo(() => {
    if (!kpis) return "";
    const lines: string[] = [];
    lines.push("สรุปรายงานผลการตอบกลับจากผู้ให้บริการอินเทอร์เน็ต (ISP / Data Center)");
    lines.push("=".repeat(56));
    lines.push(
      `• ผู้ให้บริการที่ตอบกลับแล้ว: ${fmt(kpis.total_providers)} แห่ง (กลุ่ม Data Center/IDC: ${fmt(
        kpis.datacenter_providers
      )} แห่ง)`
    );
    lines.push(
      `• รายการตอบกลับรวม: ${fmt(kpis.total_reply_events)} รายการ (${fmt(kpis.unique_ips)} IP ไม่ซ้ำ)`
    );
    lines.push(`• ผู้ใช้/ผู้เช่าช่วงที่ระบุตัวตนได้: ${fmt(kpis.total_identified_entities)} ราย`);
    lines.push(
      `• พบการเชื่อมต่อไปยัง Access IP ขั้นที่ 2 (Hop-2): ${fmt(
        kpis.total_hop2_records
      )} รายการ (ในไทย ${fmt(kpis.total_hop2_thai)} · ต่างประเทศ/อื่น ${fmt(
        kpis.total_hop2_foreign
      )})`
    );
    lines.push("");

    const dcProviders = providers.filter((p) => p.is_datacenter || p.hop2_count > 0);
    if (dcProviders.length > 0) {
      lines.push("1) กลุ่ม Data Center / ผู้ปล่อยเช่าช่วง และเครือข่ายเชื่อมโยง (Hop-2):");
      for (const p of dcProviders.slice(0, 15)) {
        lines.push(
          `  - ${p.isp_name} (${p.category_label}): ตอบกลับ ${fmt(p.reply_events)} รายการ · ผู้เช่าช่วง ${fmt(
            p.identified_entities_count
          )} ราย · Hop-2 ${fmt(p.hop2_count)} จุด (ไทย ${fmt(p.hop2_thai_count)})`
        );
        for (const s of p.sub_lessors.slice(0, 5)) {
          if (s.entity_key === "(ยังไม่ได้ระบุชื่อผู้ใช้)" && s.access_hops.length === 0) continue;
          const contactBits = [
            s.entity_user_id ? `ID:${s.entity_user_id}` : "",
            s.entity_phone ? `โทร:${s.entity_phone}` : "",
            s.entity_email ? `อีเมล:${s.entity_email}` : "",
          ]
            .filter(Boolean)
            .join(", ");
          lines.push(
            `      • ${s.entity_name}${contactBits ? ` (${contactBits})` : ""} [${fmt(s.event_count)} IP]`
          );
          for (const h of s.access_hops.slice(0, 4)) {
            lines.push(
              `          ↳ ต่อจาก ${h.source_ip} → Access IP: ${h.access_ip}${
                h.access_remote_port ? `:${h.access_remote_port}` : ""
              } (${h.access_isp || h.access_network || "ไม่ระบุ ISP"} · ${
                h.access_ip_country || "ไม่ระบุประเทศ"
              }${h.access_datetime_local ? ` · ${formatDateTimeDMY(h.access_datetime_local)}` : ""})${
                h.is_thai_hop2 ? " [แนะนำออกหมายไทยต่อ]" : ""
              }`
            );
          }
        }
      }
      lines.push("");
    }

    const otherProviders = providers.filter((p) => !p.is_datacenter && p.hop2_count === 0);
    if (otherProviders.length > 0) {
      lines.push("2) กลุ่ม ISP เน็ตบ้าน / มือถือที่ตอบกลับแล้ว:");
      for (const p of otherProviders.slice(0, 15)) {
        lines.push(
          `  - ${p.isp_name}: ตอบกลับ ${fmt(p.reply_events)} รายการ (${fmt(
            p.unique_ips
          )} IP ไม่ซ้ำ) · ระบุตัวตนได้ ${fmt(p.identified_entities_count)} ราย · ${fmt(
            p.case_count
          )} คดี`
        );
      }
      lines.push("");
    }

    lines.push("3) ข้อเสนอแนะขั้นตอนดำเนินการต่อ:");
    if (kpis.total_hop2_thai > 0) {
      lines.push(
        `  - เร่งออกหมายเรียกพยานเอกสารเพิ่มเติมในประเทศไทยสำหรับ Access IP ขั้นที่ 2 จำนวน ${fmt(
          kpis.total_hop2_thai
        )} รายการ เพื่อระบุตัวผู้ใช้ปลายทางที่แท้จริง`
      );
    }
    if (kpis.total_hop2_foreign > 0) {
      lines.push(
        `  - พิจารณาประสานความร่วมมือระหว่างประเทศ / MLAT สำหรับ Access IP ต่างประเทศจำนวน ${fmt(
          kpis.total_hop2_foreign
        )} รายการ`
      );
    }
    return lines.join("\n");
  }, [kpis, providers]);

  function copyBrief() {
    if (!executiveBriefText) return;
    navigator.clipboard.writeText(executiveBriefText).then(() => {
      setCopiedBrief(true);
      setTimeout(() => setCopiedBrief(false), 2000);
    });
  }

  function exportCsv() {
    const headers = [
      "ISP / ผู้ให้บริการ",
      "กลุ่มประเภท IP",
      "เป็น Data Center",
      "ผู้เช่าช่วง / ชื่อผู้ใช้",
      "User ID / เลขประจำตัว",
      "เบอร์โทร",
      "อีเมล",
      "ที่อยู่",
      "ประเทศผู้เช่าช่วง",
      "การชำระเงิน",
      "เลขที่บัญชี",
      "เลขหนังสือ",
      "Case ID",
      "บัญชีโซเชียล",
      "IP ต้นทาง (Hop-1)",
      "Access Service (Hop-2)",
      "Access วันเวลา UTC+7 (Hop-2)",
      "Access IP (Hop-2)",
      "Access Port (Hop-2)",
      "Access ประเทศ (Hop-2)",
      "Access Network (Hop-2)",
      "Access ISP (Hop-2)",
      "ข้อเสนอแนะดำเนินการต่อ",
    ];
    const rows: string[] = [headers.map(csvCell).join(",")];
    for (const p of filteredProviders) {
      for (const s of p.sub_lessors) {
        if (s.access_hops.length === 0) {
          rows.push(
            [
              p.isp_name,
              p.category_label,
              p.is_datacenter ? "ใช่" : "ไม่ใช่",
              s.entity_name,
              s.entity_user_id,
              s.entity_phone,
              s.entity_email,
              s.entity_address,
              s.entity_country,
              s.entity_payment,
              s.entity_account_no,
              s.letters.join(" / "),
              s.cases.join(" / "),
              s.accounts.join(" / "),
              s.unique_ips.join(" / "),
              "",
              "",
              "",
              "",
              "",
              "",
              "",
              s.entity_key === "(ยังไม่ได้ระบุชื่อผู้ใช้)" ? "รอระบุตัวตน" : "ได้ข้อมูลผู้ใช้แล้ว",
            ]
              .map(csvCell)
              .join(",")
          );
        } else {
          for (const h of s.access_hops) {
            rows.push(
              [
                p.isp_name,
                p.category_label,
                p.is_datacenter ? "ใช่" : "ไม่ใช่",
                s.entity_name,
                s.entity_user_id,
                s.entity_phone,
                s.entity_email,
                s.entity_address,
                s.entity_country,
                s.entity_payment,
                s.entity_account_no,
                h.letter_number || s.letters.join(" / "),
                h.tpo_code || s.cases.join(" / "),
                h.account || s.accounts.join(" / "),
                h.source_ip,
                h.access_service,
                h.access_datetime_local,
                h.access_ip,
                h.access_remote_port,
                h.access_ip_country,
                h.access_network,
                h.access_isp,
                h.next_action === "SUBPOENA_TH"
                  ? "ออกหมายเรียก ISP ไทยต่อ"
                  : h.next_action === "MLAT_FOREIGN"
                  ? "ประสานต่างประเทศ / MLAT"
                  : "ตรวจสอบเพิ่มเติม",
              ]
                .map(csvCell)
                .join(",")
            );
          }
        }
      }
    }
    const blob = new Blob(["\uFEFF" + rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ISP_Replies_Summary_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function renderNextActionBadge(action: Hop2AccessItem["next_action"]) {
    if (action === "SUBPOENA_TH") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/25 border border-amber-400/70 text-amber-200 text-[10px] font-bold">
          <AlertTriangle className="w-3 h-3" /> ออกหมาย ISP ไทยต่อ
        </span>
      );
    }
    if (action === "MLAT_FOREIGN") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-600/25 border border-sky-400/60 text-sky-200 text-[10px] font-bold">
          <Globe className="w-3 h-3" /> ต่างประเทศ / MLAT
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-700/80 border border-slate-500/60 text-slate-200 text-[10px]">
        ตรวจสอบต่อ
      </span>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="rounded-2xl bg-[#0a1d45] border border-[#1d3a78] p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="text-[10px] font-bold tracking-widest text-[#ffd000] uppercase">
              ISP REPLY INTELLIGENCE & SUB-LESSOR BRIEFING
            </div>
            <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
              <Building2 className="w-5 h-5 text-[#ffd000]" />
              สรุปวิเคราะห์ผลตอบกลับจาก ISP & ผู้เช่าช่วง (Data Center / Hop-2)
            </h2>
            <p className="text-xs text-blue-200">
              รวบรวมข้อมูลที่ได้รับตอบกลับจากแต่ละผู้ให้บริการ แยกผู้เช่าช่วง (Reseller/Sub-lessor) และไล่เส้นทาง{" "}
              <span className="font-semibold text-amber-300">IP ต้นทาง → ผู้เช่าช่วง → Access IP ขั้นที่ 2</span>{" "}
              สำหรับนำไปรายงานผู้บังคับบัญชาและออกหมายเรียกต่อ
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="px-3 py-1.5 rounded-lg bg-[#10285e] hover:bg-[#1a3a82] border border-[#244894] text-white font-semibold flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> รีเฟรช
            </button>
            <button
              type="button"
              onClick={copyBrief}
              disabled={!executiveBriefText}
              className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-bold flex items-center gap-1.5 shadow disabled:opacity-50"
            >
              {copiedBrief ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedBrief ? "คัดลอกแล้ว!" : "คัดลอกสรุปรายงาน"}
            </button>
            <button
              type="button"
              onClick={exportCsv}
              disabled={!filteredProviders.length}
              className="px-3 py-1.5 rounded-lg bg-[#ffd000] hover:bg-[#eab308] text-[#05112b] font-bold flex items-center gap-1.5 shadow disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3 py-1.5 rounded-lg bg-[#05112b] hover:bg-[#10285e] border border-[#244894] text-blue-100 font-semibold flex items-center gap-1.5 print:hidden"
            >
              <Printer className="w-3.5 h-3.5" /> พิมพ์ / PDF
            </button>
          </div>
        </div>

        {/* 6 Executive KPIs */}
        {kpis && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <div className="rounded-xl bg-[#05112b] border border-[#1d3a78] p-3">
              <div className="text-[11px] text-blue-300">ISP / IDC ที่ตอบกลับ</div>
              <div className="text-xl font-extrabold text-white font-mono mt-0.5">
                {fmt(kpis.total_providers)}
              </div>
              <div className="text-[10px] text-violet-300">
                Data Center: {fmt(kpis.datacenter_providers)} แห่ง
              </div>
            </div>
            <div className="rounded-xl bg-[#05112b] border border-[#1d3a78] p-3">
              <div className="text-[11px] text-blue-300">รายการตอบกลับรวม</div>
              <div className="text-xl font-extrabold text-sky-300 font-mono mt-0.5">
                {fmt(kpis.total_reply_events)}
              </div>
              <div className="text-[10px] text-blue-300/80">
                {fmt(kpis.unique_ips)} IP ไม่ซ้ำ
              </div>
            </div>
            <div className="rounded-xl bg-[#05112b] border border-emerald-500/40 p-3">
              <div className="text-[11px] text-emerald-300">ผู้ใช้ / ผู้เช่าช่วงที่ระบุได้</div>
              <div className="text-xl font-extrabold text-emerald-400 font-mono mt-0.5">
                {fmt(kpis.total_identified_entities)}
              </div>
              <div className="text-[10px] text-blue-300/80">
                {fmt(kpis.total_cases)} คดี · {fmt(kpis.total_accounts)} บัญชี
              </div>
            </div>
            <div className="rounded-xl bg-[#05112b] border border-violet-500/40 p-3">
              <div className="text-[11px] text-violet-300">กลุ่ม Data Center / IDC</div>
              <div className="text-xl font-extrabold text-violet-300 font-mono mt-0.5">
                {fmt(kpis.total_dc_events)}
              </div>
              <div className="text-[10px] text-violet-200/80">รายการปล่อยเช่าช่วง/คลาวด์</div>
            </div>
            <div className="rounded-xl bg-[#05112b] border border-sky-500/40 p-3">
              <div className="text-[11px] text-sky-300">Access IP ขั้นที่ 2 (Hop-2)</div>
              <div className="text-xl font-extrabold text-sky-300 font-mono mt-0.5">
                {fmt(kpis.total_hop2_records)}
              </div>
              <div className="text-[10px] text-blue-300/80">
                ต่างประเทศ/อื่น: {fmt(kpis.total_hop2_foreign)}
              </div>
            </div>
            <div className="rounded-xl bg-[#05112b] border border-amber-400/60 p-3">
              <div className="text-[11px] text-amber-300">ต้องขอต่อ (Hop-2 ไทย)</div>
              <div className="text-xl font-extrabold text-[#ffd000] font-mono mt-0.5">
                {fmt(kpis.total_hop2_thai)}
              </div>
              <div className="text-[10px] text-amber-200/90 font-semibold">ออกหมายเรียกในไทยได้</div>
            </div>
          </div>
        )}

        {/* Sub-Tabs & Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5 bg-[#05112b] p-1 rounded-xl border border-[#1d3a78]">
            <button
              type="button"
              onClick={() => setSubTab("providers")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                subTab === "providers"
                  ? "bg-[#ffd000] text-[#05112b]"
                  : "text-blue-200 hover:bg-[#10285e]"
              }`}
            >
              <Server className="w-3.5 h-3.5" /> สรุปราย ISP / Data Center ({fmt(filteredProviders.length)})
            </button>
            <button
              type="button"
              onClick={() => setSubTab("hop2")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                subTab === "hop2"
                  ? "bg-[#ffd000] text-[#05112b]"
                  : "text-sky-200 hover:bg-[#10285e]"
              }`}
            >
              <ArrowRight className="w-3.5 h-3.5" /> ติดตาม Access IP ขั้นที่ 2 ({fmt(filteredHop2.length)})
            </button>
            <button
              type="button"
              onClick={() => setSubTab("brief")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                subTab === "brief"
                  ? "bg-[#ffd000] text-[#05112b]"
                  : "text-emerald-200 hover:bg-[#10285e]"
              }`}
            >
              <FileText className="w-3.5 h-3.5" /> รายงานผู้บังคับบัญชา
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-blue-300 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ค้นหา ISP, ผู้เช่าช่วง, IP, Access IP, เลขหนังสือ..."
                className="pl-8 pr-3 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-white text-xs w-64 focus:border-[#ffd000] focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  { id: "all", label: "ทั้งหมด" },
                  { id: "datacenter", label: "Data Center / IDC" },
                  { id: "has_hop2", label: "มี Hop-2" },
                  { id: "thai_hop2", label: "ต้องขอต่อ (ไทย)" },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setScope(pill.id)}
                  className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold ${
                    scope === pill.id
                      ? "bg-[#ffd000] border-[#ffd000] text-[#05112b]"
                      : "bg-[#05112b] border-[#244894] text-blue-200 hover:border-[#ffd000]"
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-950/60 border border-rose-500/50 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-12 text-center text-blue-200">
          กำลังสรุปข้อมูลตอบกลับจาก ISP และวิเคราะห์เส้นทางผู้เช่าช่วง...
        </div>
      ) : subTab === "providers" ? (
        /* ==================== TAB 1: BY ISP / DATA CENTER ==================== */
        filteredProviders.length === 0 ? (
          <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-10 text-center text-blue-300 text-sm">
            ไม่พบข้อมูลตอบกลับจาก ISP ตามเงื่อนไขที่กรองอยู่
          </div>
        ) : (
          <div className="space-y-3">
            {filteredProviders.map((prov) => {
              const isOpen = Boolean(expandedIsps[prov.isp_name]);
              return (
                <div
                  key={prov.isp_name}
                  className={`rounded-xl border overflow-hidden ${
                    prov.is_datacenter
                      ? "bg-[#0a1d45] border-violet-500/55"
                      : "bg-[#0a1d45] border-[#1d3a78]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedIsps((prev) => ({ ...prev, [prov.isp_name]: !prev[prov.isp_name] }))
                    }
                    className="w-full px-4 py-3 bg-[#071638] hover:bg-[#0d2252] flex flex-wrap items-center justify-between gap-2 text-left transition"
                  >
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      {isOpen ? (
                        <ChevronDown className="w-4 h-4 text-[#ffd000] shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-blue-300 shrink-0" />
                      )}
                      <span className="text-sm font-extrabold text-white">{prov.isp_name}</span>
                      {prov.is_datacenter ? (
                        <span className="px-2 py-0.5 rounded-full bg-violet-600/30 border border-violet-400/60 text-violet-200 text-[10px] font-bold">
                          Data Center / IDC (ปล่อยเช่าช่วง)
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-[#133273] border border-[#244894] text-blue-200 text-[10px]">
                          {prov.category_label}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                      <span className="text-blue-200">
                        ตอบกลับ <strong className="text-white">{fmt(prov.reply_events)}</strong> ({fmt(prov.unique_ips)} IP)
                      </span>
                      <span className="px-2 py-0.5 rounded bg-emerald-950/70 border border-emerald-500/40 text-emerald-300">
                        ผู้เช่าช่วง/ผู้ใช้: {fmt(prov.identified_entities_count)}
                      </span>
                      {prov.hop2_count > 0 && (
                        <span className="px-2 py-0.5 rounded bg-sky-950/70 border border-sky-400/50 text-sky-200">
                          Hop-2: {fmt(prov.hop2_count)}
                        </span>
                      )}
                      {prov.hop2_thai_count > 0 && (
                        <span className="px-2 py-0.5 rounded bg-amber-500/25 border border-amber-400/60 text-amber-200 font-bold">
                          ต้องขอต่อ (ไทย): {fmt(prov.hop2_thai_count)}
                        </span>
                      )}
                    </div>
                  </button>

                  {isOpen && (
                    <div className="p-3 space-y-2.5">
                      {prov.sub_lessors.map((sub) => (
                        <div
                          key={sub.entity_key}
                          className={`rounded-lg p-3 border space-y-2 ${
                            sub.has_thai_hop2
                              ? "bg-amber-950/15 border-amber-400/50"
                              : "bg-[#05112b] border-[#1d3a78]"
                          }`}
                        >
                          {/* Sub-lessor / Entity Header */}
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <UserCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                                <span className="text-sm font-bold text-white break-words">
                                  {sub.entity_name}
                                </span>
                                {sub.entity_user_id && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#0a1d45] border border-[#244894] font-mono text-[10px] text-sky-200">
                                    ID: {sub.entity_user_id}
                                  </span>
                                )}
                                {sub.has_thai_hop2 && (
                                  <span className="px-2 py-0.5 rounded-full bg-amber-500/25 border border-amber-400/70 text-amber-200 text-[10px] font-bold">
                                    มี Access IP ไทยให้ขอต่อ
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-blue-200">
                                {sub.entity_phone && (
                                  <span>
                                    โทร: <strong className="font-mono text-white">{sub.entity_phone}</strong>
                                  </span>
                                )}
                                {sub.entity_email && (
                                  <span>
                                    อีเมล: <strong className="font-mono text-sky-200">{sub.entity_email}</strong>
                                  </span>
                                )}
                                {sub.entity_country && (
                                  <span>
                                    ประเทศ: <strong className="text-white">{sub.entity_country}</strong>
                                  </span>
                                )}
                                {sub.entity_payment && (
                                  <span>
                                    ชำระเงิน: <strong className="text-emerald-300">{sub.entity_payment}</strong>
                                  </span>
                                )}
                                {sub.entity_account_no && (
                                  <span>
                                    เลขบัญชี: <strong className="font-mono text-amber-200">{sub.entity_account_no}</strong>
                                  </span>
                                )}
                              </div>
                              {sub.entity_address && (
                                <div className="text-[11px] text-slate-300">ที่อยู่: {sub.entity_address}</div>
                              )}
                              {sub.raw_variants && sub.raw_variants.length > 0 && (
                                <div className="text-[10px] text-slate-400/90 leading-relaxed">
                                  รายละเอียดต้นฉบับที่รวมแล้ว ({fmt(sub.raw_variants.length)} รูปแบบ):{" "}
                                  <span className="text-slate-300">
                                    {sub.raw_variants.slice(0, 3).join(" | ")}
                                    {sub.raw_variants.length > 3 ? ` (+${sub.raw_variants.length - 3})` : ""}
                                  </span>
                                </div>
                              )}
                            </div>

                            <div className="text-right text-[11px] space-y-1 shrink-0">
                              <div className="font-mono text-[#ffd000] font-bold">
                                {fmt(sub.event_count)} รายการ · {fmt(sub.unique_ips.length)} IP
                              </div>
                              {sub.letters.length > 0 && (
                                <div className="text-[10px] text-blue-300 font-mono max-w-[220px] truncate" title={sub.letters.join(", ")}>
                                  หมาย: {sub.letters.slice(0, 2).join(", ")}
                                  {sub.letters.length > 2 ? ` +${sub.letters.length - 2}` : ""}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Linked Cases & Source IPs */}
                          <div className="flex flex-wrap items-center gap-2 text-[11px] pt-1 border-t border-[#163066]">
                            {sub.cases.length > 0 && (
                              <span className="inline-flex flex-wrap items-center gap-1 text-slate-300">
                                Case ID:{" "}
                                <CaseIdLinks value={sub.cases.join(" / ")} onOpen={onOpenCaseDossier} />
                              </span>
                            )}
                            {sub.unique_ips.length > 0 && (
                              <span className="text-slate-400">
                                | IP ต้นทาง:{" "}
                                {sub.unique_ips.slice(0, 5).map((ip) => (
                                  <button
                                    key={ip}
                                    type="button"
                                    onClick={() => onJumpToSearch?.(ip)}
                                    className="mr-1.5 font-mono text-[#ffd000] hover:underline"
                                    title="คลิกเพื่อค้นหา IP นี้ในตารางหลัก"
                                  >
                                    {ip}
                                  </button>
                                ))}
                                {sub.unique_ips.length > 5 ? `+${sub.unique_ips.length - 5}` : ""}
                              </span>
                            )}
                          </div>

                          {/* Hop-2 Access IP Chain Visualization */}
                          {sub.access_hops.length > 0 && (
                            <div className="rounded-lg bg-[#071638] border border-sky-500/35 p-2.5 space-y-1.5">
                              <div className="text-[11px] font-bold text-sky-300 flex items-center gap-1.5">
                                <ArrowRight className="w-3.5 h-3.5" />
                                เส้นทางเชื่อมต่อ Access IP ขั้นที่ 2 ({fmt(sub.access_hops.length)} จุด) — พบการเชื่อมต่อไปยัง:
                              </div>
                              <div className="space-y-1.5">
                                {sub.access_hops.map((h, hi) => (
                                  <div
                                    key={`${h.record_key}-${hi}`}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded bg-[#05112b] border border-[#1d3a78] px-2.5 py-1.5 text-[11px]"
                                  >
                                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                      <span className="font-mono text-violet-300">{h.source_ip}</span>
                                      <ArrowRight className="w-3 h-3 text-slate-400" />
                                      <span className="font-mono font-bold text-[#ffd000]">
                                        {h.access_ip}
                                        {h.access_remote_port ? `:${h.access_remote_port}` : ""}
                                      </span>
                                      <span className="text-sky-200">
                                        ({h.access_isp || h.access_network || "ไม่ระบุ ISP"} ·{" "}
                                        {h.access_ip_country || "ไม่ระบุประเทศ"})
                                      </span>
                                      {h.access_datetime_local && (
                                        <span className="font-mono text-emerald-300">
                                          · {formatDateTimeDMY(h.access_datetime_local)}
                                        </span>
                                      )}
                                      {h.access_service && (
                                        <span className="px-1.5 py-0.5 rounded bg-[#0a1d45] text-[10px] text-slate-300">
                                          {h.access_service}
                                        </span>
                                      )}
                                    </div>
                                    {renderNextActionBadge(h.next_action)}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {sub.results.length > 0 && (
                            <div className="text-[11px] text-slate-300/90 italic">
                              หมายเหตุจากไฟล์ตอบกลับ: {sub.results.slice(0, 3).join(" | ")}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : subTab === "hop2" ? (
        /* ==================== TAB 2: HOP-2 FOLLOW-UP TABLE ==================== */
        <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] overflow-hidden">
          <div className="px-4 py-3 bg-[#071638] border-b border-[#1d3a78] flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-sky-300 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4" />
              ตารางติดตาม Access IP ขั้นที่ 2 เพื่อนำไปขอข้อมูลต่อ ({fmt(filteredHop2.length)} รายการ)
            </h3>
            <span className="text-[11px] text-blue-200">
              เรียงรายการที่เป็น <strong>IP ในประเทศไทย</strong> ขึ้นก่อน เพื่อให้ทีมสืบสวนออกหมายเรียกต่อได้ทันที
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-[#05112b] text-blue-200 text-[11px]">
                <tr className="border-b border-[#1d3a78]">
                  <th className="px-2.5 py-2 text-center w-8">#</th>
                  <th className="px-3 py-2 min-w-[155px]">ISP ต้นทาง / IP (Hop-1)</th>
                  <th className="px-3 py-2 min-w-[175px]">ผู้เช่าช่วง / ผู้ใช้บริการ</th>
                  <th className="px-3 py-2 min-w-[145px]">Access IP : Port (Hop-2)</th>
                  <th className="px-3 py-2 min-w-[150px]">วันเวลาใช้งาน (UTC+7)</th>
                  <th className="px-3 py-2 min-w-[170px]">ผู้ให้บริการ / ประเทศ (Hop-2)</th>
                  <th className="px-3 py-2 min-w-[130px]">Case ID / หมาย</th>
                  <th className="px-3 py-2 min-w-[150px]">ข้อเสนอแนะต่อ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#163066]">
                {filteredHop2.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-blue-300">
                      ไม่พบรายการ Access IP ขั้นที่ 2 ตามเงื่อนไขที่กรอง
                    </td>
                  </tr>
                ) : (
                  filteredHop2.map((h, idx) => (
                    <tr
                      key={`${h.record_key}-${idx}`}
                      className={
                        h.is_thai_hop2
                          ? "bg-amber-950/20 hover:bg-amber-950/35"
                          : "bg-[#071638]/60 hover:bg-[#0d2252]"
                      }
                    >
                      <td className="px-2.5 py-2 text-center font-mono text-slate-400">{idx + 1}</td>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-white">{h.source_isp}</div>
                        <div className="font-mono text-[11px] text-violet-300">
                          {h.source_ip}
                          {h.source_port ? `:${h.source_port}` : ""}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-emerald-200">{h.entity_name}</div>
                        <div className="text-[10px] text-slate-300 font-mono">
                          {[h.entity_phone, h.entity_email].filter(Boolean).join(" · ") || "—"}
                        </div>
                      </td>
                      <td className="px-3 py-2 font-mono">
                        <div className="font-bold text-[#ffd000]">
                          {h.access_ip}
                          {h.access_remote_port ? `:${h.access_remote_port}` : ""}
                        </div>
                        {h.access_service && (
                          <div className="text-[10px] text-slate-400 font-sans">{h.access_service}</div>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-emerald-300">
                        {h.access_datetime_local ? formatDateTimeDMY(h.access_datetime_local) : "—"}
                      </td>
                      <td className="px-3 py-2">
                        <div className="text-white">{h.access_isp || h.access_network || "—"}</div>
                        <div className="text-[10px] text-sky-300">{h.access_ip_country || "ไม่ระบุประเทศ"}</div>
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px]">
                        {h.tpo_code ? (
                          <CaseIdLinks value={h.tpo_code} onOpen={onOpenCaseDossier} />
                        ) : (
                          "—"
                        )}
                        {h.letter_number && (
                          <div className="text-[10px] text-slate-400 truncate max-w-[140px]">
                            {h.letter_number}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2">{renderNextActionBadge(h.next_action)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* ==================== TAB 3: EXECUTIVE BRIEF ==================== */
        <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1d3a78] pb-3">
            <div>
              <h3 className="text-base font-extrabold text-[#ffd000]">
                โครงสร้างบทสรุปสำหรับรายงานผู้บังคับบัญชา
              </h3>
              <p className="text-xs text-blue-200">
                สามารถกดปุ่ม <strong>“คัดลอกสรุปรายงาน”</strong> ด้านบนเพื่อส่งต่อทาง LINE / อีเมล หรือกด{" "}
                <strong>“พิมพ์ / PDF”</strong> เพื่อแนบแฟ้มคดีได้ทันที
              </p>
            </div>
          </div>
          <pre className="rounded-xl bg-[#05112b] border border-[#1d3a78] p-4 text-xs sm:text-sm text-slate-100 whitespace-pre-wrap font-sans leading-relaxed overflow-x-auto">
            {executiveBriefText}
          </pre>
        </div>
      )}
    </div>
  );
}
