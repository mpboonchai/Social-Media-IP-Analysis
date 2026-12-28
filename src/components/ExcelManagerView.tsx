"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Save, Copy, CheckSquare, ArrowUpDown, RotateCcw, Download, FileSpreadsheet, Upload, FileText } from "lucide-react";
import ColumnFilterPopover from "./ColumnFilterPopover";
import SubpoenaBatchModal from "./SubpoenaBatchModal";
import CaseIdLinks from "./CaseIdLinks";
import { formatDateDMY, formatDateTimeDMY, getCaseWindowHighlight, isTrueDtacOver20dResult } from "@/lib/date-format";
import { resolveIpCategoryMeta } from "@/lib/ip-category";

export interface ExcelEventRow {
  record_key: string;
  platform: string;
  event_type: string;
  local_time: string | null;
  utc_at: string | null;
  ip: string | null;
  port: number | null;
  ip_type: string;
  it_no: string;
  inst_id: string;
  tpo_code: string;
  scammer_case: string;
  reported_date: string;
  team: string;
  case_window_match: number;
  source_zip: string;
  source_pdf?: string;
  source_no?: number;
  tiktok_country?: string;
  account: string;
  account_identifier: string;
  target_id?: string;
  meta_account_type: string;
  page_admin?: string;
  meta_actor_display: string;
  country: string;
  network: string;
  owner: string;
  network_category?: string;
  from_ip?: string;
  to_ip?: string;
  no_ip_data: number;
  unavailable: number;
  requested: number;
  replied: number;
  received: number;
  no_ip_request_needed: number;
  letter_number: string;
  result: string;
  entity_user_id?: string;
  entity_name?: string;
  entity_country?: string;
  entity_address?: string;
  entity_email?: string;
  entity_phone?: string;
  entity_payment?: string;
  entity_account_no?: string;
  access_service?: string;
  access_datetime_local?: string;
  access_ip?: string;
  access_remote_port?: string;
  access_ip_country?: string;
  access_network?: string;
  access_isp?: string;
  updated_by?: string;
  updated_at?: string;
}

export type ColFilterKey =
  | "local_date"
  | "platform"
  | "it_no"
  | "target_id"
  | "inst_id"
  | "tpo_code"
  | "scammer_case"
  | "reported_date"
  | "team"
  | "account"
  | "meta_type"
  | "ip"
  | "ip_category"
  | "network"
  | "country"
  | "letter";

export type AllColFilters = Record<ColFilterKey, string[]>;

interface RowDraft {
  unavailable: boolean;
  requested: boolean;
  replied: boolean;
  received: boolean;
  no_ip_request_needed: boolean;
  letter_number: string;
  result: string;
  entity_user_id: string;
  entity_name: string;
  entity_country: string;
  entity_address: string;
  entity_email: string;
  entity_phone: string;
  entity_payment: string;
  entity_account_no: string;
  access_service: string;
  access_datetime_local: string;
  access_ip: string;
  access_remote_port: string;
  access_ip_country: string;
  access_network: string;
  access_isp: string;
}

interface ExcelManagerViewProps {
  records: ExcelEventRow[];
  totalFilteredCount?: number;
  filterQuery?: string;
  isAdmin: boolean;
  sortBy: string;
  sortDir: "asc" | "desc";
  onSort: (col: string) => void;
  colFilters: AllColFilters;
  onColFilterChange: (key: ColFilterKey, vals: string[]) => void;
  onSaved: () => void;
  onExportCsv: () => void;
  onExportExcel: () => void;
  onOpenCaseDossier?: (caseId: string) => void;
}

const uniq = (arr: Array<string | null | undefined>) =>
  Array.from(new Set(arr.map((v) => String(v || "").trim() || "(ว่าง)"))).sort();

const AUTOCOMPLETE_FIELDS = [
  "letter_number",
  "result",
  "entity_user_id",
  "entity_name",
  "entity_country",
  "entity_address",
  "entity_email",
  "entity_phone",
  "entity_payment",
  "entity_account_no",
  "access_service",
  "access_datetime_local",
  "access_ip",
  "access_remote_port",
  "access_ip_country",
  "access_network",
  "access_isp",
] as const;

type AutocompleteField = (typeof AUTOCOMPLETE_FIELDS)[number];
const FIELD_HISTORY_STORAGE_KEY = "smip_excel_field_history_v1";
const MAX_SUGGESTIONS_PER_FIELD = 200;

export default function ExcelManagerView({
  records,
  totalFilteredCount,
  filterQuery,
  isAdmin,
  sortBy,
  sortDir,
  onSort,
  colFilters,
  onColFilterChange,
  onSaved,
  onExportCsv,
  onExportExcel,
  onOpenCaseDossier,
}: ExcelManagerViewProps) {
  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({});
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [subpoenaOpen, setSubpoenaOpen] = useState(false);
  const [subpoenaUseAllFiltered, setSubpoenaUseAllFiltered] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [fieldHistory, setFieldHistory] = useState<Partial<Record<AutocompleteField, string[]>>>({});

  const [bulkStatus, setBulkStatus] = useState<
    "" | "requested" | "replied" | "received" | "unavailable" | "no_ip_request_needed"
  >("");
  const [bulkLetter, setBulkLetter] = useState("");
  const [bulkResult, setBulkResult] = useState("");

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(FIELD_HISTORY_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<Record<AutocompleteField, unknown>>;
      const clean: Partial<Record<AutocompleteField, string[]>> = {};
      for (const f of AUTOCOMPLETE_FIELDS) {
        if (Array.isArray(parsed?.[f])) {
          clean[f] = parsed[f]
            .map((v) => String(v || "").trim())
            .filter(Boolean)
            .slice(0, MAX_SUGGESTIONS_PER_FIELD);
        }
      }
      setFieldHistory(clean);
    } catch {
      // Ignore storage errors (private mode / quota)
    }
  }, []);

  function rememberSavedDrafts(updates: Array<RowDraft & { record_key: string }>) {
    setFieldHistory((prev) => {
      const next: Partial<Record<AutocompleteField, string[]>> = { ...prev };
      let changed = false;
      for (const f of AUTOCOMPLETE_FIELDS) {
        const existing = next[f] ? [...next[f]] : [];
        const seen = new Set(existing);
        let fieldChanged = false;
        for (const u of updates) {
          const val = String(u[f] || "").trim();
          if (val && !seen.has(val)) {
            existing.unshift(val);
            seen.add(val);
            fieldChanged = true;
            changed = true;
          }
        }
        if (fieldChanged) {
          next[f] = existing.slice(0, MAX_SUGGESTIONS_PER_FIELD);
        }
      }
      if (changed) {
        try {
          window.localStorage.setItem(FIELD_HISTORY_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore quota errors
        }
        return next;
      }
      return prev;
    });
  }

  const suggestionsByField = useMemo(() => {
    const out = {} as Record<AutocompleteField, string[]>;
    const draftValues = Object.values(drafts);
    for (const f of AUTOCOMPLETE_FIELDS) {
      const seen = new Set<string>();
      const list: string[] = [];
      const push = (raw?: string | null) => {
        const v = String(raw || "").trim();
        if (!v || seen.has(v)) return;
        seen.add(v);
        list.push(v);
      };
      // Prioritize values already saved in localStorage history, then current drafts, then loaded DB rows
      for (const v of fieldHistory[f] || []) push(v);
      for (const d of draftValues) push(d[f]);
      for (const r of records) push(r[f]);
      out[f] = list.slice(0, MAX_SUGGESTIONS_PER_FIELD);
    }
    return out;
  }, [records, drafts, fieldHistory]);

  function getRowDraft(row: ExcelEventRow): RowDraft {
    if (drafts[row.record_key]) return drafts[row.record_key];
    return {
      unavailable: Boolean(row.unavailable),
      requested: Boolean(row.requested),
      replied: Boolean(row.replied),
      received: Boolean(row.received),
      no_ip_request_needed: Boolean(row.no_ip_request_needed),
      letter_number: row.letter_number || "",
      result: row.result || "",
      entity_user_id: row.entity_user_id || "",
      entity_name: row.entity_name || "",
      entity_country: row.entity_country || "",
      entity_address: row.entity_address || "",
      entity_email: row.entity_email || "",
      entity_phone: row.entity_phone || "",
      entity_payment: row.entity_payment || "",
      entity_account_no: row.entity_account_no || "",
      access_service: row.access_service || "",
      access_datetime_local: row.access_datetime_local || "",
      access_ip: row.access_ip || "",
      access_remote_port: row.access_remote_port || "",
      access_ip_country: row.access_ip_country || "",
      access_network: row.access_network || "",
      access_isp: row.access_isp || "",
    };
  }

  function updateCell<K extends keyof RowDraft>(row: ExcelEventRow, field: K, value: RowDraft[K]) {
    const current = getRowDraft(row);
    setDrafts((prev) => ({
      ...prev,
      [row.record_key]: { ...current, [field]: value },
    }));
  }

  function toggleSelectAll() {
    if (selectedKeys.length === records.length) setSelectedKeys([]);
    else setSelectedKeys(records.map((r) => r.record_key));
  }

  function toggleRow(key: string) {
    setSelectedKeys((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  }

  function applyBulkToSelected() {
    if (!selectedKeys.length) return;
    const nextDrafts = { ...drafts };
    for (const row of records) {
      if (!selectedKeys.includes(row.record_key)) continue;
      const cur = nextDrafts[row.record_key] || getRowDraft(row);
      const updated = { ...cur };
      if (bulkStatus) updated[bulkStatus] = true;
      if (bulkLetter.trim()) updated.letter_number = bulkLetter.trim();
      if (bulkResult.trim()) updated.result = bulkResult.trim();
      nextDrafts[row.record_key] = updated;
    }
    setDrafts(nextDrafts);
    setStatusMsg(`กำหนดค่าในตารางแล้ว ${selectedKeys.length} แถว — กด "บันทึกทั้งหมด" เพื่อบันทึกลงฐานข้อมูล`);
  }

  async function saveAllChanges() {
    const dirtyKeys = Object.keys(drafts);
    if (!dirtyKeys.length) return;
    setSaving(true);
    setStatusMsg("กำลังบันทึกลงฐานข้อมูล TiDB Cloud...");
    try {
      const updates = dirtyKeys.map((record_key) => ({ record_key, ...drafts[record_key] }));
      const res = await fetch("/api/events/bulk", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ updates }),
      });
      const body = await res.json();
      if (!res.ok) {
        setStatusMsg(`บันทึกไม่สำเร็จ: ${body.error || res.status}`);
        return;
      }
      rememberSavedDrafts(updates);
      setDrafts({});
      setSelectedKeys([]);
      setStatusMsg(`บันทึกสำเร็จ ${body.updated} แถวเรียบร้อยแล้ว`);
      onSaved();
    } catch {
      setStatusMsg("บันทึกไม่สำเร็จ: ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่อีกครั้ง");
    } finally {
      setSaving(false);
    }
  }

  async function handleImportExcelFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setStatusMsg(`กำลังอ่านไฟล์ ${file.name} และอัปเดตฐานข้อมูลอัตโนมัติ...`);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/events/import-excel", { method: "POST", body: fd });
      const body = await res.json();
      if (!res.ok) {
        setStatusMsg(`นำเข้าไม่สำเร็จ: ${body.error || res.status}`);
        return;
      }
      setStatusMsg(
        `นำเข้าและอัปเดตอัตโนมัติสำเร็จ! ตรวจสอบ ${Number(body.scanned || 0).toLocaleString("th-TH")} แถว · อัปเดตลงฐานข้อมูล ${Number(body.updated || 0).toLocaleString("th-TH")} แถว`
      );
      onSaved();
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function copyVisibleAsTsv() {
    const headers = [
      "record_key", "เวลา UTC+7", "เวลา UTC", "แพลตฟอร์ม", "IT No.", "Target ID", "INST ID", "TPO code",
      "เคส Scammer", "วันที่รับแจ้ง", "ทีม", "บัญชี", "ประเภท Meta", "Page Admin", "IP", "Port", "IP Type",
      "กลุ่มประเภท IP", "เครือข่าย", "Owner", "ประเทศ", "From IP", "To IP", "Source ZIP", "Source PDF",
      "ขอไม่ได้", "ขอแล้ว", "ตอบกลับ", "ได้รับ", "ไม่ต้องขอ", "เลขหนังสือ", "ผลลัพธ์",
      "User ID (Entity)", "ชื่อผู้จดทะเบียน", "ประเทศผู้จดทะเบียน", "ที่อยู่", "อีเมล", "เบอร์โทร",
      "การชำระเงิน (Payment)", "เลขที่บัญชี (Account No.)",
      "Access Service", "Access วันเวลา (UTC+7)", "Access IP", "Access Port",
      "Access ประเทศ", "Access Network", "Access ISP"
    ];
    const lines = [headers.join("\t")];
    for (const r of records) {
      const d = getRowDraft(r);
      const catMeta = resolveIpCategoryMeta({
        network_category: r.network_category,
        no_ip_data: r.no_ip_data,
        country: r.country,
        network: r.network,
        owner: r.owner,
        ip_type: r.ip_type,
      });
      lines.push([
        r.record_key, r.local_time || "", r.utc_at || "", r.platform, r.it_no || "", r.target_id || "", r.inst_id || "", r.tpo_code || "",
        r.scammer_case || "", r.reported_date || "", r.team || "", r.account, r.meta_account_type || "", r.page_admin || "",
        r.ip || "", r.port ?? "", r.ip_type || "", catMeta.exportLabel, r.network || "", r.owner || "", r.country || "", r.from_ip || "", r.to_ip || "",
        r.source_zip || "", r.source_pdf || "",
        d.unavailable ? "1" : "0", d.requested ? "1" : "0", d.replied ? "1" : "0", d.received ? "1" : "0", d.no_ip_request_needed ? "1" : "0",
        d.letter_number, d.result,
        d.entity_user_id, d.entity_name, d.entity_country, d.entity_address, d.entity_email, d.entity_phone,
        d.entity_payment, d.entity_account_no,
        d.access_service, d.access_datetime_local, d.access_ip, d.access_remote_port,
        d.access_ip_country, d.access_network, d.access_isp
      ].join("\t"));
    }
    navigator.clipboard.writeText(lines.join("\n"));
    setStatusMsg(`คัดลอก ${records.length} แถว (ครบทุกคอลัมน์) แล้ว — กด Ctrl+V วางลง Microsoft Excel ได้ทันที!`);
  }

  const dirtyCount = Object.keys(drafts).length;
  const sortIndicator = (col: string) => (sortBy === col ? (sortDir === "asc" ? " ▲" : " ▼") : "");

  // Distinct values from loaded rows for every column's Excel filter popover
  const opts = {
    local_date: uniq(records.map((r) => r.local_time?.slice(0, 10))),
    platform: ["TikTok", "Facebook", "Instagram"],
    it_no: uniq(records.map((r) => r.it_no)),
    target_id: uniq(records.map((r) => r.target_id)),
    inst_id: uniq(records.map((r) => r.inst_id)),
    tpo_code: uniq(records.map((r) => r.tpo_code)),
    scammer_case: ["Scammer", "(ว่าง)"],
    reported_date: uniq(records.map((r) => r.reported_date)).reverse(),
    team: uniq(records.map((r) => r.team)),
    account: uniq(records.map((r) => r.account)),
    meta_type: uniq(records.map((r) => r.meta_account_type)),
    ip: uniq(records.map((r) => r.ip)),
    ip_category: [
      "มือถือไทย (Mobile)",
      "เน็ตบ้าน/องค์กรไทย (Home/Broadband)",
      "IDC / Cloud / VPN",
      "เน็ต/มือถือต่างประเทศ (Foreign ISP)",
      "ไม่ระบุ",
    ],
    network: uniq(records.map((r) => r.network)),
    country: uniq(records.map((r) => r.country)),
    letter: uniq(records.map((r) => r.letter_number)),
  };

  return (
    <div className="space-y-3">
      {/* Excel Toolbar */}
      <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="px-2.5 py-1 rounded-lg bg-[#ffd000]/15 border border-[#ffd000]/50 text-[#ffd000] font-bold">
            โหมดตาราง Excel (ครบทุกคอลัมน์ + กรองทุกคอลัมน์)
          </span>
          {isAdmin && (totalFilteredCount ?? records.length) > 0 && (
            <button
              type="button"
              onClick={() => {
                setSubpoenaUseAllFiltered(Boolean(filterQuery));
                setSubpoenaOpen(true);
              }}
              title="ออกหนังสือหมายเรียกทั้งหมดตามตัวกรองปัจจุบัน (แยก 1 บัญชี / 1 ISP / ไม่เกิน 5 IP ต่อฉบับ + ตัดรายการที่เคยขอแล้วอัตโนมัติ)"
              className="px-3 py-1.5 rounded-lg bg-fuchsia-700 hover:bg-fuchsia-600 border border-fuchsia-400/50 text-white font-bold flex items-center gap-1.5 shadow"
            >
              <FileText className="w-3.5 h-3.5" /> ออกหมายทั้งหมดที่กรอง ({(totalFilteredCount ?? records.length).toLocaleString("th-TH")})
            </button>
          )}
          <button
            type="button"
            onClick={onExportExcel}
            title="ส่งออกข้อมูลที่กรองอยู่ทั้งหมดทุกหน้าเป็นไฟล์ Excel (.xlsx) โดยไม่จำกัดจำนวนแถว"
            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> ส่งออก Excel ที่กรอง ({(totalFilteredCount ?? records.length).toLocaleString("th-TH")})
          </button>
          {isAdmin && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx"
                onChange={handleImportExcelFile}
                className="hidden"
              />
              <button
                type="button"
                disabled={importing}
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1.5 rounded-lg bg-[#133273] hover:bg-[#1a4399] border border-[#ffd000]/50 text-[#ffd000] font-bold flex items-center gap-1.5 disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                {importing ? "กำลังอัปเดต..." : "นำเข้า Excel อัปเดตอัตโนมัติ (.xlsx)"}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={copyVisibleAsTsv}
            className="px-3 py-1.5 rounded-lg bg-[#10285e] hover:bg-[#17367d] border border-[#274b9c] text-blue-100 flex items-center gap-1.5"
          >
            <Copy className="w-3.5 h-3.5" /> คัดลอกหน้านี้ (Ctrl+V)
          </button>
          <button
            type="button"
            onClick={onExportCsv}
            title="ส่งออกข้อมูลที่กรองอยู่ทั้งหมดทุกหน้าเป็นไฟล์ CSV 3 ชุด (.zip) โดยไม่จำกัดจำนวนแถว"
            className="px-3 py-1.5 rounded-lg bg-[#10285e] hover:bg-[#17367d] border border-[#274b9c] text-blue-100 flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> CSV 3 ชุด ({(totalFilteredCount ?? records.length).toLocaleString("th-TH")})
          </button>
        </div>

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            {dirtyCount > 0 && (
              <button
                type="button"
                onClick={() => { setDrafts({}); setStatusMsg(""); }}
                className="px-3 py-1.5 rounded-lg bg-[#071533] hover:bg-[#0e2454] border border-[#274b9c] text-slate-300 flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" /> ยกเลิก ({dirtyCount})
              </button>
            )}
            <button
              type="button"
              disabled={dirtyCount === 0 || saving}
              onClick={saveAllChanges}
              className="px-4 py-1.5 rounded-lg bg-[#ffd000] hover:bg-[#eab308] text-[#05112b] font-bold flex items-center gap-1.5 disabled:opacity-40"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? "กำลังบันทึก..." : `บันทึกทั้งหมด (${dirtyCount} แถว)`}
            </button>
          </div>
        )}
      </div>

      {/* Bulk Action Bar */}
      {isAdmin && selectedKeys.length > 0 && (
        <div className="rounded-xl bg-[#10285e] border border-[#ffd000]/60 p-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-bold text-[#ffd000] flex items-center gap-1.5">
            <CheckSquare className="w-4 h-4" /> เลือกอยู่ {selectedKeys.length} แถว:
          </span>
          <select
            value={bulkStatus}
            onChange={(e) => setBulkStatus(e.target.value as typeof bulkStatus)}
            className="rounded-lg bg-[#05112b] border border-[#274b9c] px-2.5 py-1.5 text-white"
          >
            <option value="">-- กำหนดสถานะพร้อมกัน --</option>
            <option value="requested">ติ๊ก: ขอข้อมูลแล้ว</option>
            <option value="replied">ติ๊ก: ตอบกลับแล้ว</option>
            <option value="received">ติ๊ก: ได้รับข้อมูลแล้ว</option>
            <option value="unavailable">ติ๊ก: ขอข้อมูลไม่ได้</option>
            <option value="no_ip_request_needed">ติ๊ก: ไม่ต้องขอ IP</option>
          </select>
          <input
            type="text"
            placeholder="ใส่เลขหนังสือทั้งชุด..."
            value={bulkLetter}
            onChange={(e) => setBulkLetter(e.target.value)}
            className="rounded-lg bg-[#05112b] border border-[#274b9c] px-2.5 py-1.5 text-white w-44"
          />
          <input
            type="text"
            placeholder="ใส่ผลลัพธ์/หมายเหตุทั้งชุด..."
            value={bulkResult}
            onChange={(e) => setBulkResult(e.target.value)}
            className="rounded-lg bg-[#05112b] border border-[#274b9c] px-2.5 py-1.5 text-white w-52"
          />
          <button
            type="button"
            onClick={applyBulkToSelected}
            className="px-3 py-1.5 rounded-lg bg-[#ffd000] hover:bg-[#eab308] text-[#05112b] font-bold"
          >
            ใช้กับแถวที่เลือก
          </button>
          <button
            type="button"
            onClick={() => {
              setSubpoenaUseAllFiltered(false);
              setSubpoenaOpen(true);
            }}
            className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-bold flex items-center gap-1.5 shadow"
          >
            <FileText className="w-3.5 h-3.5" /> ออกหมายที่ติ๊ก ({selectedKeys.length} รายการ)
          </button>
        </div>
      )}

      {statusMsg && (
        <div className="rounded-lg bg-[#0e2454] border border-[#ffd000]/50 px-3 py-2 text-xs text-[#ffd000] font-medium">
          {statusMsg}
        </div>
      )}

      {/* Spreadsheet Grid — ALL Columns + Filter Popover on EVERY Column */}
      <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] overflow-hidden">
        <div className="px-3 py-1.5 border-b border-[#163066] bg-[#061533] flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-blue-200">
          <span className="text-blue-300/80 font-medium">สีไฮไลท์:</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-[#4c1d2a] border border-rose-400 inline-block" />
            ตรงวันรับแจ้ง (สีแดงอ่อน)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-[#3d3312] border border-amber-400 inline-block" />
            ช่วงวันก่อเหตุ 7 วัน / ±3 วัน (สีเหลือง)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-[#0d3559] border border-sky-400 inline-block" />
            TRUE/DTAC ข้อมูลเกิน 20 วัน (สีฟ้า)
          </span>
        </div>
        <div className="overflow-x-auto max-h-[68vh]">
          <table className="w-full text-left text-xs border-collapse whitespace-nowrap">
            <thead className="bg-[#05112b] text-blue-200 sticky top-0 z-20 border-b border-[#ffd000]/40">
              <tr>
                {isAdmin && (
                  <th
                    className="sticky left-0 z-30 bg-[#05112b] px-2 py-2.5 border-r border-[#1a346e] text-center min-w-[40px] w-[40px]"
                    title="เลือกทั้งหมดเพื่อออกหมายเรียกขอข้อมูล / กำหนดสถานะพร้อมกัน"
                  >
                    <input
                      type="checkbox"
                      checked={records.length > 0 && selectedKeys.length === records.length}
                      onChange={toggleSelectAll}
                      className="accent-[#ffd000] w-3.5 h-3.5 cursor-pointer"
                    />
                  </th>
                )}
                <th className={`sticky ${isAdmin ? "left-[40px]" : "left-0"} z-30 bg-[#05112b] px-2.5 py-2.5 border-r border-[#1a346e] min-w-[156px] w-[156px]`}>
                  <div className="inline-flex items-center gap-1">
                    <span className="cursor-pointer hover:text-[#ffd000] inline-flex items-center gap-1" onClick={() => onSort("local_time")}>
                      เวลา UTC+7 <ArrowUpDown className="w-3 h-3" />{sortIndicator("local_time")}
                    </span>
                    <ColumnFilterPopover columnKey="local_date" title="วันที่ (UTC+7)" options={opts.local_date} selected={colFilters.local_date} onApply={(v) => onColFilterChange("local_date", v)} />
                  </div>
                </th>
                <th className={`sticky ${isAdmin ? "left-[196px]" : "left-[156px]"} z-30 bg-[#05112b] px-2.5 py-2.5 border-r border-[#1a346e] min-w-[148px] w-[148px]`}>
                  <div className="inline-flex items-center gap-1">
                    <span className="text-[#ffd000]">IP</span>
                    <ColumnFilterPopover columnKey="ip" title="IP" options={opts.ip} selected={colFilters.ip} onApply={(v) => onColFilterChange("ip", v)} />
                  </div>
                </th>
                <th className={`sticky ${isAdmin ? "left-[344px]" : "left-[304px]"} z-30 bg-[#05112b] px-2 py-2.5 border-r-2 border-r-[#ffd000]/60 min-w-[68px] w-[68px] text-center text-[#ffd000]`}>
                  Port
                </th>
                <th className="px-2 py-2.5 border-r border-[#1a346e] text-slate-400 text-center w-10">#</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e]">เวลา UTC</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e]">
                  <div className="inline-flex items-center gap-1">
                    <span className="cursor-pointer hover:text-[#ffd000]" onClick={() => onSort("platform")}>แพลตฟอร์ม{sortIndicator("platform")}</span>
                    <ColumnFilterPopover columnKey="platform" title="แพลตฟอร์ม" options={opts.platform} selected={colFilters.platform} onApply={(v) => onColFilterChange("platform", v)} />
                  </div>
                </th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e]">
                  <div className="inline-flex items-center gap-1">
                    <span className="cursor-pointer hover:text-[#ffd000]" onClick={() => onSort("it_no")}>IT No.{sortIndicator("it_no")}</span>
                    <ColumnFilterPopover columnKey="it_no" title="IT No." options={opts.it_no} selected={colFilters.it_no} onApply={(v) => onColFilterChange("it_no", v)} />
                  </div>
                </th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e]">
                  <div className="inline-flex items-center gap-1">
                    <span className="cursor-pointer hover:text-[#ffd000]" onClick={() => onSort("target_id")}>Target ID{sortIndicator("target_id")}</span>
                    <ColumnFilterPopover columnKey="target_id" title="Target ID" options={opts.target_id} selected={colFilters.target_id} onApply={(v) => onColFilterChange("target_id", v)} />
                  </div>
                </th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e]">
                  <div className="inline-flex items-center gap-1">
                    <span className="cursor-pointer hover:text-[#ffd000]" onClick={() => onSort("inst_id")}>INST ID{sortIndicator("inst_id")}</span>
                    <ColumnFilterPopover columnKey="inst_id" title="INST ID" options={opts.inst_id} selected={colFilters.inst_id} onApply={(v) => onColFilterChange("inst_id", v)} />
                  </div>
                </th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e]">
                  <div className="inline-flex items-center gap-1">
                    <span className="cursor-pointer hover:text-[#ffd000]" onClick={() => onSort("tpo_code")}>TPO code{sortIndicator("tpo_code")}</span>
                    <ColumnFilterPopover columnKey="tpo_code" title="TPO code" options={opts.tpo_code} selected={colFilters.tpo_code} onApply={(v) => onColFilterChange("tpo_code", v)} />
                  </div>
                </th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e]">
                  <div className="inline-flex items-center gap-1">
                    <span>เคส</span>
                    <ColumnFilterPopover columnKey="scammer_case" title="เคส Scammer" options={opts.scammer_case} selected={colFilters.scammer_case} onApply={(v) => onColFilterChange("scammer_case", v)} />
                  </div>
                </th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e]">
                  <div className="inline-flex items-center gap-1">
                    <span>วันที่รับแจ้ง</span>
                    <ColumnFilterPopover columnKey="reported_date" title="วันที่รับแจ้ง" options={opts.reported_date} selected={colFilters.reported_date} onApply={(v) => onColFilterChange("reported_date", v)} />
                  </div>
                </th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e]">
                  <div className="inline-flex items-center gap-1">
                    <span>ทีม</span>
                    <ColumnFilterPopover columnKey="team" title="ทีม" options={opts.team} selected={colFilters.team} onApply={(v) => onColFilterChange("team", v)} />
                  </div>
                </th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e]">
                  <div className="inline-flex items-center gap-1">
                    <span className="cursor-pointer hover:text-[#ffd000]" onClick={() => onSort("account")}>บัญชี{sortIndicator("account")}</span>
                    <ColumnFilterPopover columnKey="account" title="บัญชี" options={opts.account} selected={colFilters.account} onApply={(v) => onColFilterChange("account", v)} />
                  </div>
                </th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e]">
                  <div className="inline-flex items-center gap-1">
                    <span>ประเภท Meta</span>
                    <ColumnFilterPopover columnKey="meta_type" title="ประเภทบัญชี Meta" options={opts.meta_type} selected={colFilters.meta_type} onApply={(v) => onColFilterChange("meta_type", v)} />
                  </div>
                </th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e]">Page Admin</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e]">Meta Actor</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e]">IP Type</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e]">
                  <div className="inline-flex items-center gap-1">
                    <span className="text-[#ffd000]">กลุ่มประเภท IP</span>
                    <ColumnFilterPopover
                      columnKey="ip_category"
                      title="กลุ่มประเภท IP"
                      options={opts.ip_category}
                      selected={colFilters.ip_category}
                      onApply={(v) => onColFilterChange("ip_category", v)}
                    />
                  </div>
                </th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e]">
                  <div className="inline-flex items-center gap-1">
                    <span>เครือข่าย (ISP)</span>
                    <ColumnFilterPopover columnKey="network" title="เครือข่าย" options={opts.network} selected={colFilters.network} onApply={(v) => onColFilterChange("network", v)} />
                  </div>
                </th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e]">Owner (RDAP)</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e]">
                  <div className="inline-flex items-center gap-1">
                    <span>ประเทศ</span>
                    <ColumnFilterPopover columnKey="country" title="ประเทศ" options={opts.country} selected={colFilters.country} onApply={(v) => onColFilterChange("country", v)} />
                  </div>
                </th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e]">From – To IP</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e]">Source ZIP / PDF</th>
                <th className="px-2 py-2.5 border-r border-[#1a346e] text-center text-slate-300">ไม่มีข้อมูล IP</th>
                <th className="px-2 py-2.5 border-r border-[#1a346e] text-center text-rose-300">ขอข้อมูลไม่ได้</th>
                <th className="px-2 py-2.5 border-r border-[#1a346e] text-center text-[#ffd000]">ขอข้อมูลแล้ว</th>
                <th className="px-2 py-2.5 border-r border-[#1a346e] text-center text-sky-300">ตอบกลับแล้ว</th>
                <th className="px-2 py-2.5 border-r border-[#1a346e] text-center text-emerald-300">ได้รับข้อมูลแล้ว</th>
                <th className="px-2 py-2.5 border-r border-[#1a346e] text-center text-teal-300">ไม่ต้องขอข้อมูล IP</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] min-w-[140px]">
                  <div className="inline-flex items-center gap-1">
                    <span>เลขหนังสือ</span>
                    <ColumnFilterPopover columnKey="letter" title="เลขหนังสือ" options={opts.letter} selected={colFilters.letter} onApply={(v) => onColFilterChange("letter", v)} />
                  </div>
                </th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] min-w-[180px]">ผลลัพธ์ / หมายเหตุ</th>
                {/* ข้อมูลตัวตนผู้จดทะเบียนที่ได้รับตอบกลับ (Entity) */}
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] bg-emerald-950/40 text-emerald-200 min-w-[140px]">User ID / เลขประจำตัว</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] bg-emerald-950/40 text-emerald-200 min-w-[170px]">ชื่อผู้จดทะเบียน / Entity</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] bg-emerald-950/40 text-emerald-200 min-w-[120px]">ประเทศผู้จดทะเบียน</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] bg-emerald-950/40 text-emerald-200 min-w-[220px]">ที่อยู่ผู้จดทะเบียน</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] bg-emerald-950/40 text-emerald-200 min-w-[170px]">อีเมล</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] bg-emerald-950/40 text-emerald-200 min-w-[130px]">เบอร์โทร</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] bg-emerald-950/40 text-emerald-200 min-w-[160px]">การชำระเงิน (Payment)</th>
                <th className="px-2.5 py-2.5 border-r-2 border-r-emerald-500/40 bg-emerald-950/40 text-emerald-200 min-w-[160px]">เลขที่บัญชี (Account No.)</th>
                {/* ข้อมูล Access IP ขั้นที่ 2 */}
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] bg-sky-950/40 text-sky-200 min-w-[130px]">Access Service</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] bg-sky-950/40 text-sky-200 min-w-[165px]">Access วันเวลา (UTC+7)</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] bg-sky-950/40 text-sky-200 min-w-[145px]">Access IP</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] bg-sky-950/40 text-sky-200 min-w-[95px]">Access Port</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] bg-sky-950/40 text-sky-200 min-w-[115px]">Access ประเทศ</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] bg-sky-950/40 text-sky-200 min-w-[165px]">Access Network</th>
                <th className="px-2.5 py-2.5 bg-sky-950/40 text-sky-200 min-w-[165px]">Access ISP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#163066]">
              {records.map((row, idx) => {
                const d = getRowDraft(row);
                const isDirty = Boolean(drafts[row.record_key]);
                const isSelected = selectedKeys.includes(row.record_key);
                const isBlue20d = isTrueDtacOver20dResult(d.result);
                const hl = getCaseWindowHighlight(row.local_time, row.reported_date, row.case_window_match);
                const stickyBg = isDirty
                  ? "bg-[#24210f]"
                  : isSelected
                  ? "bg-[#15316e]"
                  : isBlue20d
                  ? "bg-[#0d3559]"
                  : hl === "reported_day"
                  ? "bg-[#4c1d2a]"
                  : hl === "window_7d"
                  ? "bg-[#3d3312]"
                  : idx % 2 === 0
                  ? "bg-[#0a1d45]"
                  : "bg-[#081738]";
                const rowBg = isDirty
                  ? "bg-[#ffd000]/10 hover:bg-[#122b63]/80"
                  : isSelected
                  ? "bg-[#1a3a82]/50 hover:bg-[#122b63]/80"
                  : isBlue20d
                  ? "bg-[#0d3559] hover:bg-[#124573]"
                  : hl === "reported_day"
                  ? "bg-[#4c1d2a] hover:bg-[#5f2434]"
                  : hl === "window_7d"
                  ? "bg-[#3d3312] hover:bg-[#4e4117]"
                  : idx % 2 === 0
                  ? "bg-[#0a1d45] hover:bg-[#122b63]/80"
                  : "bg-[#081738] hover:bg-[#122b63]/80";
                const leftAccent = isDirty
                  ? "border-l-2 border-l-[#ffd000]"
                  : isBlue20d
                  ? "border-l-4 border-l-sky-400"
                  : hl === "reported_day"
                  ? "border-l-4 border-l-rose-400"
                  : hl === "window_7d"
                  ? "border-l-4 border-l-amber-400"
                  : "";
                return (
                  <tr key={row.record_key} className={`${rowBg} transition-colors`}>
                    {isAdmin && (
                      <td className={`sticky left-0 z-10 ${stickyBg} ${leftAccent} px-2 py-1.5 border-r border-[#163066] text-center min-w-[40px] w-[40px]`}>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleRow(row.record_key)}
                          className="accent-[#ffd000] w-3.5 h-3.5 cursor-pointer"
                        />
                      </td>
                    )}
                    <td className={`sticky ${isAdmin ? "left-[40px]" : "left-0"} z-10 ${stickyBg} ${!isAdmin ? leftAccent : ""} px-2.5 py-1.5 border-r border-[#163066] font-mono text-blue-100 min-w-[156px] w-[156px]`}>
                      {formatDateTimeDMY(row.local_time)}
                    </td>
                    <td className={`sticky ${isAdmin ? "left-[196px]" : "left-[156px]"} z-10 ${stickyBg} px-2.5 py-1.5 border-r border-[#163066] font-mono text-[#ffd000] font-semibold min-w-[148px] w-[148px] max-w-[148px] truncate`} title={row.ip || ""}>
                      {row.ip || "—"}
                    </td>
                    <td className={`sticky ${isAdmin ? "left-[344px]" : "left-[304px]"} z-10 ${stickyBg} px-2 py-1.5 border-r-2 border-r-[#ffd000]/60 font-mono text-blue-200 text-center min-w-[68px] w-[68px]`}>
                      {row.port ?? "—"}
                    </td>
                    <td className="px-2 py-1.5 border-r border-[#163066] text-center font-mono text-slate-400">{idx + 1}</td>
                    <td className="px-2.5 py-1.5 border-r border-[#163066] font-mono text-slate-400">{formatDateTimeDMY(row.utc_at)}</td>
                    <td className="px-2.5 py-1.5 border-r border-[#163066]">
                      <span className="px-2 py-0.5 rounded bg-[#133273] text-[#ffd000] font-medium">{row.platform}</span>
                    </td>
                    <td className="px-2.5 py-1.5 border-r border-[#163066] font-mono text-slate-200">{row.it_no || "—"}</td>
                    <td className="px-2.5 py-1.5 border-r border-[#163066] font-mono text-slate-300">{row.target_id || "—"}</td>
                    <td className="px-2.5 py-1.5 border-r border-[#163066] font-mono text-slate-200">
                      <CaseIdLinks value={row.inst_id} onOpen={onOpenCaseDossier} className="text-slate-200 hover:text-[#ffd000]" />
                    </td>
                    <td className="px-2.5 py-1.5 border-r border-[#163066] font-mono text-amber-200">
                      <CaseIdLinks value={row.tpo_code} onOpen={onOpenCaseDossier} />
                    </td>
                    <td className="px-2.5 py-1.5 border-r border-[#163066]">
                      {row.scammer_case ? (
                        <span className="px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/40">{row.scammer_case}</span>
                      ) : "—"}
                    </td>
                    <td className="px-2.5 py-1.5 border-r border-[#163066] font-mono text-slate-300">{formatDateDMY(row.reported_date)}</td>
                    <td className="px-2.5 py-1.5 border-r border-[#163066] text-slate-300">{row.team || "—"}</td>
                    <td className="px-2.5 py-1.5 border-r border-[#163066] max-w-[200px] truncate text-white" title={row.account}>{row.account}</td>
                    <td className="px-2.5 py-1.5 border-r border-[#163066] text-blue-200">{row.meta_account_type || "—"}</td>
                    <td className="px-2.5 py-1.5 border-r border-[#163066] max-w-[160px] truncate text-blue-200" title={row.page_admin || ""}>{row.page_admin || "—"}</td>
                    <td className="px-2.5 py-1.5 border-r border-[#163066] max-w-[160px] truncate text-slate-300" title={row.meta_actor_display || ""}>{row.meta_actor_display || "—"}</td>
                    <td className="px-2.5 py-1.5 border-r border-[#163066] text-slate-300">{row.ip_type || "—"}</td>
                    <td className="px-2.5 py-1.5 border-r border-[#163066]">
                      {(() => {
                        const catMeta = resolveIpCategoryMeta({
                          network_category: row.network_category,
                          no_ip_data: row.no_ip_data,
                          country: row.country,
                          network: row.network,
                          owner: row.owner,
                          ip_type: row.ip_type,
                        });
                        return catMeta.code === "UNKNOWN" ? (
                          <span className="text-slate-500">—</span>
                        ) : (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold inline-block ${catMeta.badgeCls}`}
                            title={catMeta.tooltip}
                          >
                            {catMeta.shortLabel}
                          </span>
                        );
                      })()}
                    </td>
                    <td className="px-2.5 py-1.5 border-r border-[#163066] max-w-[180px] truncate text-slate-100" title={row.network}>{row.network || "—"}</td>
                    <td className="px-2.5 py-1.5 border-r border-[#163066] max-w-[180px] truncate text-slate-300" title={row.owner}>{row.owner || "—"}</td>
                    <td className="px-2.5 py-1.5 border-r border-[#163066] text-blue-200">{row.country || "—"}</td>
                    <td className="px-2.5 py-1.5 border-r border-[#163066] font-mono text-[11px] text-slate-400">
                      {row.from_ip ? `${row.from_ip} – ${row.to_ip || ""}` : "—"}
                    </td>
                    <td className="px-2.5 py-1.5 border-r border-[#163066] max-w-[190px] truncate text-[11px] text-slate-400" title={`${row.source_zip} / ${row.source_pdf || ""}`}>
                      {row.source_zip || "—"}
                    </td>

                    <td className="px-2 py-1.5 border-r border-[#163066] text-center">
                      <input
                        type="checkbox"
                        disabled
                        checked={Boolean(row.no_ip_data)}
                        className="accent-slate-400 w-3.5 h-3.5"
                      />
                    </td>
                    {(["unavailable", "requested", "replied", "received", "no_ip_request_needed"] as const).map((field) => (
                      <td key={field} className="px-2 py-1.5 border-r border-[#163066] text-center">
                        <input
                          type="checkbox"
                          disabled={!isAdmin}
                          checked={d[field]}
                          onChange={(e) => updateCell(row, field, e.target.checked)}
                          className="accent-[#ffd000] w-3.5 h-3.5 cursor-pointer disabled:cursor-not-allowed"
                        />
                      </td>
                    ))}

                    <td className="px-1.5 py-1 border-r border-[#163066]">
                      <input
                        type="text"
                        list="excel-suggest-letter_number"
                        autoComplete="off"
                        disabled={!isAdmin}
                        value={d.letter_number}
                        onChange={(e) => updateCell(row, "letter_number", e.target.value)}
                        placeholder="ตช 0026..."
                        className="w-full bg-[#05112b] border border-transparent focus:border-[#ffd000] rounded px-2 py-1 text-white font-mono text-xs focus:outline-none disabled:opacity-60"
                      />
                    </td>
                    <td className="px-1.5 py-1 border-r border-[#163066]">
                      <input
                        type="text"
                        list="excel-suggest-result"
                        autoComplete="off"
                        disabled={!isAdmin}
                        value={d.result}
                        onChange={(e) => updateCell(row, "result", e.target.value)}
                        placeholder="หมายเหตุ..."
                        className="w-full bg-[#05112b] border border-transparent focus:border-[#ffd000] rounded px-2 py-1 text-white text-xs focus:outline-none disabled:opacity-60"
                      />
                    </td>
                    {/* ข้อมูลตัวตนผู้จดทะเบียนที่ได้รับตอบกลับ (Entity) */}
                    <td className="px-1.5 py-1 border-r border-[#163066]">
                      <input
                        type="text"
                        list="excel-suggest-entity_user_id"
                        autoComplete="off"
                        disabled={!isAdmin}
                        value={d.entity_user_id}
                        onChange={(e) => updateCell(row, "entity_user_id", e.target.value)}
                        placeholder="User ID / เลขบัตร..."
                        className="w-full bg-[#05112b] border border-transparent focus:border-emerald-400 rounded px-2 py-1 text-white font-mono text-xs focus:outline-none disabled:opacity-60"
                      />
                    </td>
                    <td className="px-1.5 py-1 border-r border-[#163066]">
                      <input
                        type="text"
                        list="excel-suggest-entity_name"
                        autoComplete="off"
                        disabled={!isAdmin}
                        value={d.entity_name}
                        onChange={(e) => updateCell(row, "entity_name", e.target.value)}
                        placeholder="ชื่อ-สกุล / บริษัท..."
                        className="w-full bg-[#05112b] border border-transparent focus:border-emerald-400 rounded px-2 py-1 text-white text-xs focus:outline-none disabled:opacity-60"
                      />
                    </td>
                    <td className="px-1.5 py-1 border-r border-[#163066]">
                      <input
                        type="text"
                        list="excel-suggest-entity_country"
                        autoComplete="off"
                        disabled={!isAdmin}
                        value={d.entity_country}
                        onChange={(e) => updateCell(row, "entity_country", e.target.value)}
                        placeholder="ประเทศ..."
                        className="w-full bg-[#05112b] border border-transparent focus:border-emerald-400 rounded px-2 py-1 text-white text-xs focus:outline-none disabled:opacity-60"
                      />
                    </td>
                    <td className="px-1.5 py-1 border-r border-[#163066]">
                      <input
                        type="text"
                        list="excel-suggest-entity_address"
                        autoComplete="off"
                        disabled={!isAdmin}
                        value={d.entity_address}
                        onChange={(e) => updateCell(row, "entity_address", e.target.value)}
                        placeholder="ที่อยู่..."
                        className="w-full bg-[#05112b] border border-transparent focus:border-emerald-400 rounded px-2 py-1 text-white text-xs focus:outline-none disabled:opacity-60"
                      />
                    </td>
                    <td className="px-1.5 py-1 border-r border-[#163066]">
                      <input
                        type="text"
                        list="excel-suggest-entity_email"
                        autoComplete="off"
                        disabled={!isAdmin}
                        value={d.entity_email}
                        onChange={(e) => updateCell(row, "entity_email", e.target.value)}
                        placeholder="email@domain..."
                        className="w-full bg-[#05112b] border border-transparent focus:border-emerald-400 rounded px-2 py-1 text-white font-mono text-xs focus:outline-none disabled:opacity-60"
                      />
                    </td>
                    <td className="px-1.5 py-1 border-r border-[#163066]">
                      <input
                        type="text"
                        list="excel-suggest-entity_phone"
                        autoComplete="off"
                        disabled={!isAdmin}
                        value={d.entity_phone}
                        onChange={(e) => updateCell(row, "entity_phone", e.target.value)}
                        placeholder="08x-xxx-xxxx"
                        className="w-full bg-[#05112b] border border-transparent focus:border-emerald-400 rounded px-2 py-1 text-white font-mono text-xs focus:outline-none disabled:opacity-60"
                      />
                    </td>
                    <td className="px-1.5 py-1 border-r border-[#163066]">
                      <input
                        type="text"
                        list="excel-suggest-entity_payment"
                        autoComplete="off"
                        disabled={!isAdmin}
                        value={d.entity_payment}
                        onChange={(e) => updateCell(row, "entity_payment", e.target.value)}
                        placeholder="ช่องทางชำระเงิน..."
                        className="w-full bg-[#05112b] border border-transparent focus:border-emerald-400 rounded px-2 py-1 text-white text-xs focus:outline-none disabled:opacity-60"
                      />
                    </td>
                    <td className="px-1.5 py-1 border-r-2 border-r-emerald-500/40">
                      <input
                        type="text"
                        list="excel-suggest-entity_account_no"
                        autoComplete="off"
                        disabled={!isAdmin}
                        value={d.entity_account_no}
                        onChange={(e) => updateCell(row, "entity_account_no", e.target.value)}
                        placeholder="เลขที่บัญชี..."
                        className="w-full bg-[#05112b] border border-transparent focus:border-emerald-400 rounded px-2 py-1 text-white font-mono text-xs focus:outline-none disabled:opacity-60"
                      />
                    </td>
                    {/* ข้อมูล Access IP ขั้นที่ 2 */}
                    <td className="px-1.5 py-1 border-r border-[#163066]">
                      <input
                        type="text"
                        list="excel-suggest-access_service"
                        autoComplete="off"
                        disabled={!isAdmin}
                        value={d.access_service}
                        onChange={(e) => updateCell(row, "access_service", e.target.value)}
                        placeholder="บริการ/Service..."
                        className="w-full bg-[#05112b] border border-transparent focus:border-sky-400 rounded px-2 py-1 text-white text-xs focus:outline-none disabled:opacity-60"
                      />
                    </td>
                    <td className="px-1.5 py-1 border-r border-[#163066]">
                      <input
                        type="text"
                        list="excel-suggest-access_datetime_local"
                        autoComplete="off"
                        disabled={!isAdmin}
                        value={d.access_datetime_local}
                        onChange={(e) => updateCell(row, "access_datetime_local", e.target.value)}
                        placeholder="YYYY-MM-DD HH:mm:ss"
                        className="w-full bg-[#05112b] border border-transparent focus:border-sky-400 rounded px-2 py-1 text-white font-mono text-xs focus:outline-none disabled:opacity-60"
                      />
                    </td>
                    <td className="px-1.5 py-1 border-r border-[#163066]">
                      <input
                        type="text"
                        list="excel-suggest-access_ip"
                        autoComplete="off"
                        disabled={!isAdmin}
                        value={d.access_ip}
                        onChange={(e) => updateCell(row, "access_ip", e.target.value)}
                        placeholder="Access IP..."
                        className="w-full bg-[#05112b] border border-transparent focus:border-sky-400 rounded px-2 py-1 text-sky-200 font-mono text-xs focus:outline-none disabled:opacity-60"
                      />
                    </td>
                    <td className="px-1.5 py-1 border-r border-[#163066]">
                      <input
                        type="text"
                        list="excel-suggest-access_remote_port"
                        autoComplete="off"
                        disabled={!isAdmin}
                        value={d.access_remote_port}
                        onChange={(e) => updateCell(row, "access_remote_port", e.target.value)}
                        placeholder="Port..."
                        className="w-full bg-[#05112b] border border-transparent focus:border-sky-400 rounded px-2 py-1 text-white font-mono text-xs focus:outline-none disabled:opacity-60"
                      />
                    </td>
                    <td className="px-1.5 py-1 border-r border-[#163066]">
                      <input
                        type="text"
                        list="excel-suggest-access_ip_country"
                        autoComplete="off"
                        disabled={!isAdmin}
                        value={d.access_ip_country}
                        onChange={(e) => updateCell(row, "access_ip_country", e.target.value)}
                        placeholder="ประเทศ..."
                        className="w-full bg-[#05112b] border border-transparent focus:border-sky-400 rounded px-2 py-1 text-white text-xs focus:outline-none disabled:opacity-60"
                      />
                    </td>
                    <td className="px-1.5 py-1 border-r border-[#163066]">
                      <input
                        type="text"
                        list="excel-suggest-access_network"
                        autoComplete="off"
                        disabled={!isAdmin}
                        value={d.access_network}
                        onChange={(e) => updateCell(row, "access_network", e.target.value)}
                        placeholder="Network..."
                        className="w-full bg-[#05112b] border border-transparent focus:border-sky-400 rounded px-2 py-1 text-white text-xs focus:outline-none disabled:opacity-60"
                      />
                    </td>
                    <td className="px-1.5 py-1">
                      <input
                        type="text"
                        list="excel-suggest-access_isp"
                        autoComplete="off"
                        disabled={!isAdmin}
                        value={d.access_isp}
                        onChange={(e) => updateCell(row, "access_isp", e.target.value)}
                        placeholder="ISP..."
                        className="w-full bg-[#05112b] border border-transparent focus:border-sky-400 rounded px-2 py-1 text-white text-xs focus:outline-none disabled:opacity-60"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <SubpoenaBatchModal
        open={subpoenaOpen}
        recordKeys={subpoenaUseAllFiltered ? [] : selectedKeys}
        filterQuery={subpoenaUseAllFiltered ? filterQuery : undefined}
        filterTotalCount={totalFilteredCount ?? records.length}
        onClose={() => {
          setSubpoenaOpen(false);
          setSubpoenaUseAllFiltered(false);
        }}
        onCommitted={() => {
          setSelectedKeys([]);
          setSubpoenaUseAllFiltered(false);
          onSaved();
        }}
      />

      {/* Shared autocomplete suggestion dropdowns (history + current drafts + loaded DB rows) */}
      {AUTOCOMPLETE_FIELDS.map((field) => (
        <datalist key={field} id={`excel-suggest-${field}`}>
          {suggestionsByField[field].map((val) => (
            <option key={val} value={val} />
          ))}
        </datalist>
      ))}
    </div>
  );
}
