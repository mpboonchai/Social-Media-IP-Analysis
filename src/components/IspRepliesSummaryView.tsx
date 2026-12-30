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
  Table2,
} from "lucide-react";
import type {
  Hop2AccessItem,
  IspReplyProviderSummary,
} from "@/app/api/intelligence/isp-replies/route";
import { formatDateTimeDMY } from "@/lib/date-format";
import CaseIdLinks from "./CaseIdLinks";
import IspRepliesSlideDeck from "./IspRepliesSlideDeck";
import Hop2ExcelManagerView from "./Hop2ExcelManagerView";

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
  isAdmin?: boolean;
  onOpenCaseDossier?: (caseId: string) => void;
  onJumpToSearch?: (q: string) => void;
}

function fmt(n?: number | null): string {
  return Number(n || 0).toLocaleString("th-TH");
}

function csvCell(v: unknown): string {
  return `"${String(v ?? "").replace(/"/g, '""')}"`;
}

export default function IspRepliesSummaryView({ isAdmin = false, onOpenCaseDossier, onJumpToSearch }: Props) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [kpis, setKpis] = useState<ApiKpis | null>(null);
  const [providers, setProviders] = useState<IspReplyProviderSummary[]>([]);
  const [hop2List, setHop2List] = useState<Hop2AccessItem[]>([]);

  const [subTab, setSubTab] = useState<"providers" | "hop2" | "hop2_excel" | "brief">("providers");
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState<"all" | "datacenter" | "has_hop2" | "thai_hop2">("all");
  const [expandedIsps, setExpandedIsps] = useState<Record<string, boolean>>({});
  const [expandedEntities, setExpandedEntities] = useState<Record<string, boolean>>({});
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
      // Auto-expand only the top 2 providers so the page stays clean and scannable
      const initialExpand: Record<string, boolean> = {};
      provs.slice(0, 2).forEach((p) => {
        initialExpand[p.isp_name] = true;
      });
      setExpandedIsps(initialExpand);
      setExpandedEntities({});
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
          const repText =
            s.entity_representatives && s.entity_representatives.length > 0
              ? ` | บุคคลดำเนินการแทน: ${s.entity_representatives.join(", ")}`
              : "";
          lines.push(
            `      • ${s.entity_name}${repText}${contactBits ? ` (${contactBits})` : ""} [${fmt(s.event_count)} IP]`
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
      "บุคคลดำเนินการแทน / ผู้ดูแล",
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
        const repJoined = (s.entity_representatives || []).join(", ");
        if (s.access_hops.length === 0) {
          rows.push(
            [
              p.isp_name,
              p.category_label,
              p.is_datacenter ? "ใช่" : "ไม่ใช่",
              s.entity_name,
              repJoined,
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
                repJoined,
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
              onClick={() => setSubTab("hop2_excel")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                subTab === "hop2_excel"
                  ? "bg-[#ffd000] text-[#05112b]"
                  : "text-amber-200 hover:bg-[#10285e]"
              }`}
            >
              <Table2 className="w-3.5 h-3.5" /> จัดการขอข้อมูลต่อ (Excel)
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
              <FileText className="w-3.5 h-3.5" /> สไลด์รายงาน ผบ.ชา (ภาพ 70%)
            </button>
          </div>

          {subTab !== "hop2_excel" && (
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
          )}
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
            {/* Compact Expand / Collapse Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-blue-200 px-1">
              <span>
                แสดง <strong className="text-white">{fmt(filteredProviders.length)}</strong> ผู้ให้บริการ ·
                คลิกที่แถวผู้เช่าช่วงเพื่อดูรายละเอียดครบทุกช่องและเส้นทาง Access IP ขั้นที่ 2
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const all: Record<string, boolean> = {};
                    filteredProviders.forEach((p) => {
                      all[p.isp_name] = true;
                    });
                    setExpandedIsps(all);
                  }}
                  className="px-2.5 py-1 rounded-md bg-[#0a1d45] hover:bg-[#133273] border border-[#244894] text-blue-100 font-semibold"
                >
                  ขยายทุก ISP
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExpandedIsps({});
                    setExpandedEntities({});
                  }}
                  className="px-2.5 py-1 rounded-md bg-[#0a1d45] hover:bg-[#133273] border border-[#244894] text-slate-300 font-semibold"
                >
                  ย่อทั้งหมด
                </button>
              </div>
            </div>

            {filteredProviders.map((prov) => {
              const isOpen = Boolean(expandedIsps[prov.isp_name]);
              return (
                <div
                  key={prov.isp_name}
                  className={`rounded-xl border overflow-hidden transition-colors ${
                    prov.is_datacenter
                      ? "bg-[#0a1d45] border-violet-500/50"
                      : "bg-[#0a1d45] border-[#1d3a78]"
                  }`}
                >
                  {/* Clean ISP Header Bar */}
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedIsps((prev) => ({ ...prev, [prov.isp_name]: !prev[prov.isp_name] }))
                    }
                    className="w-full px-4 py-3 bg-[#071638] hover:bg-[#0d2252] flex flex-wrap items-center justify-between gap-3 text-left transition"
                  >
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      {isOpen ? (
                        <ChevronDown className="w-4 h-4 text-[#ffd000] shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-blue-300 shrink-0" />
                      )}
                      <span className="text-sm font-extrabold text-white">{prov.isp_name}</span>
                      {prov.is_datacenter ? (
                        <span className="px-2 py-0.5 rounded-full bg-violet-600/25 border border-violet-400/50 text-violet-200 text-[10px] font-bold">
                          Data Center / IDC
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-[#133273] text-blue-200 text-[10px]">
                          {prov.category_label}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
                      <span className="text-slate-300">
                        <strong className="text-white">{fmt(prov.unique_ips)}</strong> IP
                      </span>
                      <span className="text-emerald-300">
                        ผู้ใช้/เช่าช่วง <strong>{fmt(prov.identified_entities_count)}</strong> ราย
                      </span>
                      {prov.hop2_count > 0 && (
                        <span className="text-sky-300">
                          Hop-2 <strong>{fmt(prov.hop2_count)}</strong>
                        </span>
                      )}
                      {prov.hop2_thai_count > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/60 text-amber-200 font-bold">
                          ขอไทยต่อ {fmt(prov.hop2_thai_count)}
                        </span>
                      )}
                    </div>
                  </button>

                  {/* Scannable Compact Table + Click-to-Expand Full Details */}
                  {isOpen && (
                    <div className="overflow-x-auto border-t border-[#163066]">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead className="bg-[#05112b] text-blue-300/90 text-[11px]">
                          <tr className="border-b border-[#163066]">
                            <th className="px-3 py-2 w-8"></th>
                            <th className="px-3 py-2 min-w-[230px]">ชื่อผู้เช่าช่วง / ผู้ใช้บริการ</th>
                            <th className="px-3 py-2 min-w-[190px]">ติดต่อหลัก (โทร / อีเมล)</th>
                            <th className="px-3 py-2 min-w-[120px] text-center">IP / คดี</th>
                            <th className="px-3 py-2 min-w-[175px]">Access IP ขั้นที่ 2 (Hop-2)</th>
                            <th className="px-3 py-2 w-24 text-right">รายละเอียด</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#163066]/80">
                          {prov.sub_lessors.map((sub) => {
                            const rowId = `${prov.isp_name}::${sub.entity_key}`;
                            const isRowOpen = Boolean(expandedEntities[rowId]);
                            const thaiHopCount = sub.access_hops.filter((h) => h.is_thai_hop2).length;
                            const foreignHopCount = sub.access_hops.length - thaiHopCount;

                            return (
                              <React.Fragment key={sub.entity_key}>
                                <tr
                                  onClick={() =>
                                    setExpandedEntities((prev) => ({
                                      ...prev,
                                      [rowId]: !prev[rowId],
                                    }))
                                  }
                                  className={`cursor-pointer transition-colors ${
                                    isRowOpen
                                      ? "bg-[#10285e]/75"
                                      : sub.has_thai_hop2
                                      ? "bg-amber-950/15 hover:bg-amber-950/30"
                                      : "bg-[#071638]/40 hover:bg-[#0d2252]/70"
                                  }`}
                                >
                                  <td className="px-3 py-2.5 text-center text-blue-300">
                                    {isRowOpen ? (
                                      <ChevronDown className="w-3.5 h-3.5 text-[#ffd000] mx-auto" />
                                    ) : (
                                      <ChevronRight className="w-3.5 h-3.5 mx-auto" />
                                    )}
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <div className="flex items-center gap-2">
                                      <UserCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                      <span className="font-bold text-white leading-snug">
                                        {sub.entity_name}
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5 mt-0.5 pl-5 text-[10px] text-slate-400">
                                      {sub.entity_user_id && (
                                        <span className="font-mono text-sky-300">ID: {sub.entity_user_id}</span>
                                      )}
                                      {sub.entity_country && <span>· {sub.entity_country}</span>}
                                    </div>
                                  </td>
                                  <td className="px-3 py-2.5 text-[11px]">
                                    {sub.entity_phone || sub.entity_email ? (
                                      <div className="space-y-0.5">
                                        {sub.entity_phone && (
                                          <div className="font-mono text-white truncate max-w-[200px]" title={sub.entity_phone}>
                                            {sub.entity_phone}
                                          </div>
                                        )}
                                        {sub.entity_email && (
                                          <div className="font-mono text-sky-300 truncate max-w-[200px]" title={sub.entity_email}>
                                            {sub.entity_email}
                                          </div>
                                        )}
                                      </div>
                                    ) : (
                                      <span className="text-slate-500">—</span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2.5 text-center font-mono text-[11px]">
                                    <span className="text-[#ffd000] font-bold">{fmt(sub.unique_ips.length)}</span>
                                    <span className="text-slate-400"> IP</span>
                                    <span className="text-slate-600 mx-1">·</span>
                                    <span className="text-blue-200">{fmt(sub.cases.length)}</span>
                                    <span className="text-slate-400"> คดี</span>
                                  </td>
                                  <td className="px-3 py-2.5">
                                    {sub.access_hops.length === 0 ? (
                                      <span className="text-slate-500 text-[11px]">—</span>
                                    ) : (
                                      <div className="flex flex-wrap items-center gap-1">
                                        {thaiHopCount > 0 && (
                                          <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/60 text-amber-200 text-[10px] font-bold">
                                            ขอไทยต่อ {fmt(thaiHopCount)} จุด
                                          </span>
                                        )}
                                        {foreignHopCount > 0 && (
                                          <span className="px-2 py-0.5 rounded-full bg-sky-600/20 border border-sky-400/50 text-sky-200 text-[10px] font-semibold">
                                            ตปท./อื่น {fmt(foreignHopCount)} จุด
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-3 py-2.5 text-right">
                                    <span className="text-[11px] font-semibold text-[#ffd000]">
                                      {isRowOpen ? "ซ่อน" : "ดูทั้งหมด"}
                                    </span>
                                  </td>
                                </tr>

                                {/* Expanded Structured 2-Column Detail Drawer */}
                                {isRowOpen && (
                                  <tr className="bg-[#05112b]">
                                    <td colSpan={6} className="p-4">
                                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                        {/* Left Column: Complete Identity & Case Metadata */}
                                        <div className="rounded-lg bg-[#071638] border border-[#1d3a78] p-3.5 space-y-2.5">
                                          <div className="text-[11px] font-bold text-emerald-300 uppercase tracking-wide border-b border-[#163066] pb-1.5">
                                            ข้อมูลผู้เช่าช่วง / ผู้จดทะเบียน ({fmt(sub.event_count)} รายการ)
                                          </div>
                                          <dl className="grid grid-cols-[105px_1fr] gap-y-1.5 gap-x-2 text-[11px]">
                                            {sub.entity_address && (
                                              <>
                                                <dt className="text-slate-400">ที่อยู่</dt>
                                                <dd className="text-slate-100 leading-relaxed">{sub.entity_address}</dd>
                                              </>
                                            )}
                                            {sub.entity_payment && (
                                              <>
                                                <dt className="text-slate-400">การชำระเงิน</dt>
                                                <dd className="text-emerald-300 font-medium">{sub.entity_payment}</dd>
                                              </>
                                            )}
                                            {sub.entity_account_no && (
                                              <>
                                                <dt className="text-slate-400">เลขที่บัญชี</dt>
                                                <dd className="font-mono text-amber-200">{sub.entity_account_no}</dd>
                                              </>
                                            )}
                                            {sub.letters.length > 0 && (
                                              <>
                                                <dt className="text-slate-400">เลขหนังสือ</dt>
                                                <dd className="font-mono text-blue-200">{sub.letters.join(", ")}</dd>
                                              </>
                                            )}
                                            {sub.cases.length > 0 && (
                                              <>
                                                <dt className="text-slate-400">Case ID</dt>
                                                <dd>
                                                  <CaseIdLinks value={sub.cases.join(" / ")} onOpen={onOpenCaseDossier} />
                                                </dd>
                                              </>
                                            )}
                                            {sub.unique_ips.length > 0 && (
                                              <>
                                                <dt className="text-slate-400">IP ต้นทาง</dt>
                                                <dd className="flex flex-wrap gap-1.5">
                                                  {sub.unique_ips.map((ip) => (
                                                    <button
                                                      key={ip}
                                                      type="button"
                                                      onClick={(e) => {
                                                        e.stopPropagation();
                                                        onJumpToSearch?.(ip);
                                                      }}
                                                      className="px-1.5 py-0.5 rounded bg-[#05112b] border border-[#244894] font-mono text-[10px] text-[#ffd000] hover:border-[#ffd000]"
                                                      title="คลิกเพื่อค้นหา IP นี้ในตารางหลัก"
                                                    >
                                                      {ip}
                                                    </button>
                                                  ))}
                                                </dd>
                                              </>
                                            )}
                                            {sub.results.length > 0 && (
                                              <>
                                                <dt className="text-slate-400">หมายเหตุ</dt>
                                                <dd className="text-slate-200 italic">{sub.results.join(" | ")}</dd>
                                              </>
                                            )}
                                          </dl>
                                          {sub.raw_variants && sub.raw_variants.length > 0 && (
                                            <div className="pt-2 border-t border-[#163066] text-[10px] text-slate-400 leading-relaxed">
                                              <span className="font-semibold text-slate-300">ข้อความต้นฉบับที่รวมแล้ว: </span>
                                              {sub.raw_variants.join(" | ")}
                                            </div>
                                          )}
                                        </div>

                                        {/* Right Column: Hop-2 Access IP Chain */}
                                        <div className="rounded-lg bg-[#071638] border border-sky-500/35 p-3.5 space-y-2.5">
                                          <div className="text-[11px] font-bold text-sky-300 uppercase tracking-wide border-b border-[#163066] pb-1.5 flex items-center justify-between">
                                            <span>เส้นทาง Access IP ขั้นที่ 2 ({fmt(sub.access_hops.length)} จุด)</span>
                                            {thaiHopCount > 0 && (
                                              <span className="text-[10px] text-amber-300 normal-case">
                                                ในไทย {fmt(thaiHopCount)} จุด
                                              </span>
                                            )}
                                          </div>
                                          {sub.access_hops.length === 0 ? (
                                            <div className="py-6 text-center text-[11px] text-slate-400">
                                              ไม่มีรายการ Access IP ขั้นที่ 2 (สิ้นสุดที่ผู้ใช้รายนี้)
                                            </div>
                                          ) : (
                                            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                                              {sub.access_hops.map((h, hi) => (
                                                <div
                                                  key={`${h.record_key}-${hi}`}
                                                  className="rounded-md bg-[#05112b] border border-[#1d3a78] p-2.5 space-y-1 text-[11px]"
                                                >
                                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <div className="flex items-center gap-1.5 font-mono">
                                                      <span className="text-violet-300">{h.source_ip}</span>
                                                      <ArrowRight className="w-3 h-3 text-slate-500" />
                                                      <span className="font-bold text-[#ffd000]">
                                                        {h.access_ip}
                                                        {h.access_remote_port ? `:${h.access_remote_port}` : ""}
                                                      </span>
                                                    </div>
                                                    {renderNextActionBadge(h.next_action)}
                                                  </div>
                                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-slate-300">
                                                    <span className="text-sky-200 font-medium">
                                                      {h.access_isp || h.access_network || "ไม่ระบุ ISP"} ·{" "}
                                                      {h.access_ip_country || "ไม่ระบุประเทศ"}
                                                    </span>
                                                    {h.access_datetime_local && (
                                                      <span className="font-mono text-emerald-300">
                                                        {formatDateTimeDMY(h.access_datetime_local)}
                                                      </span>
                                                    )}
                                                    {h.access_service && (
                                                      <span className="text-slate-400">({h.access_service})</span>
                                                    )}
                                                  </div>
                                                </div>
                                              ))}
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </React.Fragment>
                            );
                          })}
                        </tbody>
                      </table>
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
                        {h.entity_representatives && h.entity_representatives.length > 0 && (
                          <div className="text-[10px] text-cyan-200 font-semibold mt-0.5">
                            ดำเนินการแทน: <span className="text-white">{h.entity_representatives.join(", ")}</span>
                          </div>
                        )}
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
      ) : subTab === "hop2_excel" ? (
        /* ==================== TAB 3: HOP-2 EXCEL MANAGER ==================== */
        <Hop2ExcelManagerView
          isAdmin={Boolean(isAdmin)}
          onOpenCaseDossier={onOpenCaseDossier}
          onSaved={loadData}
        />
      ) : kpis ? (
        /* ==================== TAB 4: VISUAL EXECUTIVE SLIDE DECK (70% VISUAL / 30% TEXT) ==================== */
        <IspRepliesSlideDeck
          kpis={kpis}
          providers={providers}
          hop2List={hop2List}
          executiveBriefText={executiveBriefText}
        />
      ) : null}
    </div>
  );
}
