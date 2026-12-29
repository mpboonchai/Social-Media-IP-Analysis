"use client";

import React, { useEffect, useState } from "react";
import {
  X,
  FileText,
  Download,
  Copy,
  Check,
  Mail,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  FileSpreadsheet,
  ShieldAlert,
  ChevronDown,
  ChevronRight,
  RotateCcw,
} from "lucide-react";

interface LetterEmail {
  to: string;
  cc: string;
  subject: string;
  body: string;
  body_html?: string;
  language: "TH" | "EN";
}

interface LetterResult {
  group_key: string;
  seq_no: number;
  provider_code: string;
  provider_name: string;
  is_thai_isp: boolean;
  matched_preset: boolean;
  letter_no: string;
  docx_filename: string;
  recipient: string;
  address: string;
  event_count: number;
  account_name: string;
  part_index: number;
  part_total: number;
  tpo_codes: string[];
  accounts: string[];
  platforms: string[];
  email: LetterEmail;
}

interface SkippedRequestedItem {
  record_key: string;
  ip: string;
  port: string;
  local_time: string;
  account: string;
  platform: string;
  provider_name: string;
  existing_letter_number: string;
  status_label: string;
}

interface SkippedWindowItem {
  record_key: string;
  ip: string;
  port: string;
  local_time: string;
  reported_date: string;
  account: string;
  platform: string;
  provider_name: string;
  skip_reason: string;
}

interface RegisterPreviewRow {
  seq_no: number;
  provider_name: string;
  request_type: string;
  request_unit: string;
  case_name: string;
  request_data: string;
  issue_date: string;
  responsible_person: string;
  remark: string;
  received: boolean;
}

interface Props {
  open: boolean;
  recordKeys: string[];
  filterQuery?: string; // when set, selects ALL filtered rows across all pages
  filterTotalCount?: number;
  onClose: () => void;
  onCommitted: () => void;
}

function todayIsoBkk(): string {
  return new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
}

function addDaysIso(isoDate: string, days: number): string {
  const ms = Date.parse(isoDate + "T00:00:00Z");
  if (!Number.isFinite(ms)) return isoDate;
  return new Date(ms + days * 86_400_000).toISOString().slice(0, 10);
}

function formatDateDMYBE(isoDate: string): string {
  const m = String(isoDate || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return isoDate;
  return `${m[3]}/${m[2]}/${Number(m[1]) + 543}`;
}

export default function SubpoenaBatchModal({
  open,
  recordKeys,
  filterQuery,
  filterTotalCount,
  onClose,
  onCommitted,
}: Props) {
  const [letterPrefix, setLetterPrefix] = useState("ตช. 0026.(12)2/");
  const [startNumber, setStartNumber] = useState<string>("");
  const [issueDate, setIssueDate] = useState<string>(() => todayIsoBkk());
  const [dueDate, setDueDate] = useState<string>(() => addDaysIso(todayIsoBkk(), 7));
  const [caseSummary, setCaseSummary] = useState(
    "การกระทำความผิดเกี่ยวกับการฉ้อโกงทางออนไลน์ (หลอกลวงขายสินค้า/บริการทางออนไลน์)"
  );
  const [contactName, setContactName] = useState("ร้อยตำรวจเอก บุญชัย ถิรภัทรไพบูลย์");
  const [contactPosition, setContactPosition] = useState("สารวัตร กก.2 บก.ปอท.");
  const [contactPhone, setContactPhone] = useState("0874427676");
  const [contactEmail, setContactEmail] = useState("tcsd2@cib.go.th");
  const [updateStatus, setUpdateStatus] = useState(true);

  // Batch splitting & duplicate rules
  const [splitByAccount, setSplitByAccount] = useState(false);
  const [maxIpsPerLetter, setMaxIpsPerLetter] = useState<number>(5);
  const [skipAlreadyRequested, setSkipAlreadyRequested] = useState(true);
  const [skipWindowDuplicates, setSkipWindowDuplicates] = useState(true);
  const [mobileMinGapMinutes, setMobileMinGapMinutes] = useState<number>(30);

  // Register Excel metadata (matching [ปอท.]สมุดคุมออกหมาย_.xlsx)
  const [registerRequestType, setRegisterRequestType] = useState("ภายใน");
  const [registerRequestUnit, setRegisterRequestUnit] = useState("ปอท");
  const [registerResponsible, setRegisterResponsible] = useState("ชัย");

  const [loading, setLoading] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState("");
  const [letters, setLetters] = useState<LetterResult[]>([]);
  const [registerRows, setRegisterRows] = useState<RegisterPreviewRow[]>([]);
  const [totalSelected, setTotalSelected] = useState(0);
  const [totalInput, setTotalInput] = useState(0);
  const [endNumber, setEndNumber] = useState<number | null>(null);
  const [truncatedByLimit, setTruncatedByLimit] = useState(false);

  // Duplicate already-requested popup alert state (Rule 5)
  const [skippedAlreadyList, setSkippedAlreadyList] = useState<SkippedRequestedItem[]>([]);
  const [skippedAlreadyCount, setSkippedAlreadyCount] = useState(0);
  const [skippedWindowCount, setSkippedWindowCount] = useState(0);
  const [skippedWindowList, setSkippedWindowList] = useState<SkippedWindowItem[]>([]);
  const [windowPopupOpen, setWindowPopupOpen] = useState(false);
  const [duplicatePopupOpen, setDuplicatePopupOpen] = useState(false);

  // Expanded email previews (collapse by default when > 8 letters for snappy UX)
  const [expandedEmails, setExpandedEmails] = useState<Record<string, boolean>>({});

  const [committedInfo, setCommittedInfo] = useState<{
    updated_events: number;
    updated_window_events: number;
    zip_filename: string | null;
    zip_base64: string | null;
    register_excel_filename: string | null;
    register_excel_base64: string | null;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string>("");

  // Undo committed batch state
  const [undoOpen, setUndoOpen] = useState(false);
  const [undoStartNum, setUndoStartNum] = useState("1860");
  const [undoEndNum, setUndoEndNum] = useState("1946");
  const [undoClearWindow, setUndoClearWindow] = useState(true);
  const [undoing, setUndoing] = useState(false);
  const [undoResult, setUndoResult] = useState<string>("");
  const [undoPopupData, setUndoPopupData] = useState<{
    letter_prefix: string;
    start_number: number;
    end_number: number;
    reverted_requested: number;
    deleted_letters: number;
    reverted_window_covered: number;
  } | null>(null);

  const isAllFilteredMode = Boolean(filterQuery && filterQuery.length > 0);
  const hasSelection = isAllFilteredMode || recordKeys.length > 0;

  async function loadPreview(overrides?: {
    start?: number;
    split?: boolean;
    maxIps?: number;
    skipReq?: boolean;
    skipWin?: boolean;
    mobileGap?: number;
  }) {
    if (!hasSelection) return;
    setLoading(true);
    setError("");
    try {
      const customStart = overrides?.start;
      const res = await fetch("/api/subpoena/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(isAllFilteredMode ? { filter_query: filterQuery } : { record_keys: recordKeys }),
          mode: "preview",
          letter_prefix: letterPrefix,
          start_number: customStart,
          issue_date: issueDate,
          due_date: dueDate,
          case_summary: caseSummary,
          contact_name: contactName,
          contact_position: contactPosition,
          contact_phone: contactPhone,
          contact_email: contactEmail,
          split_by_account: overrides?.split ?? splitByAccount,
          max_ips_per_letter: overrides?.maxIps ?? maxIpsPerLetter,
          skip_already_requested: overrides?.skipReq ?? skipAlreadyRequested,
          skip_window_duplicates: overrides?.skipWin ?? skipWindowDuplicates,
          mobile_min_gap_minutes: overrides?.mobileGap ?? mobileMinGapMinutes,
          register_request_type: registerRequestType,
          register_request_unit: registerRequestUnit,
          register_responsible: registerResponsible,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error || `ตรวจสอบไม่สำเร็จ (${res.status})`);
        setLetters([]);
        setRegisterRows([]);
        return;
      }
      const nextLetters: LetterResult[] = body.letters || [];
      setLetters(nextLetters);
      setRegisterRows(body.register_rows || []);
      setTotalSelected(Number(body.total_selected || 0));
      setTotalInput(Number(body.total_input || 0));
      setEndNumber(body.end_number ? Number(body.end_number) : null);
      setTruncatedByLimit(Boolean(body.truncated_by_limit));

      const skipCount = Number(body.skipped_already_requested_count || 0);
      setSkippedAlreadyCount(skipCount);
      setSkippedAlreadyList(body.skipped_already_requested || []);
      setSkippedWindowCount(Number(body.skipped_window_count || 0));
      setSkippedWindowList(body.skipped_window_items || []);
      if (skipCount > 0 && !overrides) {
        setDuplicatePopupOpen(true);
      }

      if (!customStart && body.suggested_start_number) {
        setStartNumber(String(body.suggested_start_number));
      }

      // Auto-expand email drafts only when <= 6 letters
      const exp: Record<string, boolean> = {};
      if (nextLetters.length <= 6) {
        nextLetters.forEach((l) => {
          exp[l.group_key] = true;
        });
      }
      setExpandedEmails(exp);
    } catch {
      setError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (open && hasSelection) {
      setCommittedInfo(null);
      setDuplicatePopupOpen(false);
      loadPreview();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, filterQuery, recordKeys.join(",")]);

  if (!open) return null;

  function triggerBase64Download(base64: string, filename: string, mimeType: string) {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleCommit() {
    setCommitting(true);
    setError("");
    try {
      const parsedStart = Number(startNumber);
      const res = await fetch("/api/subpoena/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(isAllFilteredMode ? { filter_query: filterQuery } : { record_keys: recordKeys }),
          mode: "commit",
          letter_prefix: letterPrefix,
          start_number: Number.isFinite(parsedStart) && parsedStart > 0 ? parsedStart : undefined,
          issue_date: issueDate,
          due_date: dueDate,
          case_summary: caseSummary,
          contact_name: contactName,
          contact_position: contactPosition,
          contact_phone: contactPhone,
          contact_email: contactEmail,
          update_status: updateStatus,
          split_by_account: splitByAccount,
          max_ips_per_letter: maxIpsPerLetter,
          skip_already_requested: skipAlreadyRequested,
          skip_window_duplicates: skipWindowDuplicates,
          mobile_min_gap_minutes: mobileMinGapMinutes,
          register_request_type: registerRequestType,
          register_request_unit: registerRequestUnit,
          register_responsible: registerResponsible,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error || `ออกหมายเรียกไม่สำเร็จ (${res.status})`);
        return;
      }
      setLetters(body.letters || []);
      setRegisterRows(body.register_rows || []);
      setEndNumber(body.end_number ? Number(body.end_number) : null);
      setSkippedWindowCount(Number(body.skipped_window_count || 0));
      setCommittedInfo({
        updated_events: Number(body.updated_events || 0),
        updated_window_events: Number(body.updated_window_events || 0),
        zip_filename: body.zip_filename || null,
        zip_base64: body.zip_base64 || null,
        register_excel_filename: body.register_excel_filename || null,
        register_excel_base64: body.register_excel_base64 || null,
      });
      if (body.zip_base64 && body.zip_filename) {
        triggerBase64Download(body.zip_base64, body.zip_filename, "application/zip");
      }
      if (updateStatus && (Number(body.updated_events || 0) > 0 || Number(body.updated_window_events || 0) > 0)) {
        onCommitted();
      }
    } catch {
      setError("เกิดข้อผิดพลาดระหว่างสร้างไฟล์หมายเรียก");
    } finally {
      setCommitting(false);
    }
  }

  async function handleUndoBatch() {
    const s = Number(undoStartNum);
    const e = Number(undoEndNum);
    if (!Number.isFinite(s) || !Number.isFinite(e) || s < 1 || e < s) {
      setError("กรุณาระบุเลขหนังสือเริ่มต้น-สิ้นสุดที่จะย้อนกลับให้ถูกต้อง");
      return;
    }
    setUndoing(true);
    setError("");
    setUndoResult("");
    try {
      const res = await fetch("/api/subpoena/undo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          letter_prefix: letterPrefix,
          start_number: s,
          end_number: e,
          clear_window_covered: undoClearWindow,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error || `ย้อนกลับไม่สำเร็จ (${res.status})`);
        return;
      }
      const revertedReq = Number(body.reverted_requested || 0);
      const deletedLet = Number(body.deleted_letters || 0);
      const revertedWin = Number(body.reverted_window_covered || 0);
      setUndoResult(
        `ย้อนกลับสำเร็จ: คืนสถานะ "ยังไม่ได้ขอ" ${revertedReq.toLocaleString("th-TH")} รายการ · ` +
          `ลบทะเบียนหนังสือ ${deletedLet.toLocaleString("th-TH")} ฉบับ · ` +
          `ล้างหมายเหตุ "อยู่ในห้วงวันรับแจ้งที่ขอข้อมูลแล้ว" ${revertedWin.toLocaleString("th-TH")} รายการ`
      );
      setUndoPopupData({
        letter_prefix: String(body.letter_prefix || letterPrefix),
        start_number: Number(body.start_number || s),
        end_number: Number(body.end_number || e),
        reverted_requested: revertedReq,
        deleted_letters: deletedLet,
        reverted_window_covered: revertedWin,
      });
      setCommittedInfo(null);
      onCommitted();
      await loadPreview();
    } catch {
      setError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อย้อนกลับได้");
    } finally {
      setUndoing(false);
    }
  }

  function copyText(id: string, text: string) {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? "" : prev)), 2000);
    });
  }

  async function copyRichEmail(id: string, plainText: string, html?: string) {
    if (html && typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      try {
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/html": new Blob([html], { type: "text/html" }),
            "text/plain": new Blob([plainText], { type: "text/plain" }),
          }),
        ]);
        setCopiedId(id);
        setTimeout(() => setCopiedId((prev) => (prev === id ? "" : prev)), 2000);
        return;
      } catch {
        // Fallback to plain text if browser blocks ClipboardItem
      }
    }
    copyText(id, plainText);
  }

  function copyRegisterTsv() {
    if (!registerRows.length) return;
    // Exact 10 columns (A-J) matching [ปอท.]สมุดคุมออกหมาย_.xlsx — no header row so user can Ctrl+V right into the next empty row!
    const normalizeProvider = (name: string) =>
      /advanced\s+wireless\s+network\s+company\s+limited\s+and\s+ais\s+group/i.test(String(name || ""))
        ? "AIS Fibre"
        : String(name || "").trim();
    const tsv = registerRows
      .map((r) =>
        [
          r.seq_no,
          normalizeProvider(r.provider_name),
          r.request_type,
          r.request_unit,
          r.case_name,
          r.request_data.replace(/[\t\r\n]+/g, " "),
          formatDateDMYBE(r.issue_date),
          r.responsible_person,
          r.remark.replace(/[\t\r\n]+/g, " "),
          "FALSE",
        ].join("\t")
      )
      .join("\n");
    copyText("reg-tsv", tsv);
  }

  const parsedStartNum = Number(startNumber);
  const displayRange =
    letters.length > 0 && Number.isFinite(parsedStartNum) && parsedStartNum > 0
      ? `${letterPrefix}${parsedStartNum} ถึง ${letterPrefix}${endNumber ?? parsedStartNum + letters.length - 1}`
      : "";

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3">
      <div className="w-full max-w-6xl max-h-[93vh] rounded-2xl bg-[#071638] border border-[#ffd000]/40 shadow-2xl flex flex-col overflow-hidden text-xs text-slate-100 relative">
        {/* Header */}
        <div className="px-5 py-3.5 bg-[#05112b] border-b border-[#1d3a78] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#ffd000]/15 border border-[#ffd000]/50 flex items-center justify-center">
              <FileText className="w-4 h-4 text-[#ffd000]" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#ffd000]">
                ออกหนังสือหมายเรียกพยานเอกสารอัตโนมัติ (.docx + สมุดคุม Excel .xlsx + อีเมล)
              </h3>
              <p className="text-[11px] text-blue-200/80">
                {isAllFilteredMode
                  ? `โหมดเลือกทั้งหมดตามตัวกรอง (${(filterTotalCount ?? totalInput).toLocaleString("th-TH")} รายการ)`
                  : `เลือกไว้ ${recordKeys.length.toLocaleString("th-TH")} รายการ`}{" "}
                · {splitByAccount ? "แยก 1 บัญชี / 1 ISP" : "รวมตาม 1 ISP"} / สูงสุด {maxIpsPerLetter} IP ต่อฉบับ · รันเลขหนังสือต่อเนื่องอัตโนมัติ
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setUndoOpen((v) => !v)}
              className="px-2.5 py-1.5 rounded-lg bg-rose-950/70 hover:bg-rose-900/80 border border-rose-400/50 text-rose-200 font-bold flex items-center gap-1.5 text-[11px]"
              title="ย้อนกลับชุดหมายเรียกที่ออกไปแล้ว ให้กลับเป็นสถานะยังไม่ได้ขอ"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              ย้อนกลับชุดหมาย
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-[#0f2454] hover:bg-[#1a3a82] text-blue-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {undoOpen && (
            <div className="rounded-xl bg-rose-950/60 border border-rose-400/60 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-rose-200 flex items-center gap-1.5">
                  <RotateCcw className="w-4 h-4 text-rose-300" />
                  ย้อนกลับชุดหมายเรียกที่ออกไปแล้ว (คืนสถานะเป็น &quot;ยังไม่ได้ขอ&quot;)
                </div>
                <button
                  type="button"
                  onClick={() => setUndoOpen(false)}
                  className="text-[11px] text-rose-300 hover:text-white"
                >
                  ซ่อน
                </button>
              </div>
              <div className="flex flex-wrap items-end gap-2.5">
                <div>
                  <label className="block text-[11px] text-rose-200 mb-1">คำนำหน้าเลขหนังสือ</label>
                  <input
                    value={letterPrefix}
                    onChange={(e) => setLetterPrefix(e.target.value)}
                    className="w-40 px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-rose-400/40 text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-rose-200 mb-1">เลขเริ่มต้น</label>
                  <input
                    type="number"
                    min={1}
                    value={undoStartNum}
                    onChange={(e) => setUndoStartNum(e.target.value)}
                    className="w-24 px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-rose-400/40 text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-rose-200 mb-1">ถึงเลขสุดท้าย</label>
                  <input
                    type="number"
                    min={1}
                    value={undoEndNum}
                    onChange={(e) => setUndoEndNum(e.target.value)}
                    className="w-24 px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-rose-400/40 text-white font-mono"
                  />
                </div>
                <label className="inline-flex items-center gap-1.5 pb-1.5 text-rose-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={undoClearWindow}
                    onChange={(e) => setUndoClearWindow(e.target.checked)}
                    className="accent-rose-400 w-3.5 h-3.5"
                  />
                  <span>ล้าง &quot;ไม่ต้องขอ (อยู่ในห้วงวันรับแจ้งที่ขอข้อมูลแล้ว)&quot; ด้วย</span>
                </label>
                <button
                  type="button"
                  disabled={undoing}
                  onClick={handleUndoBatch}
                  className="ml-auto px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold flex items-center gap-1.5 disabled:opacity-50"
                >
                  {undoing ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> กำลังย้อนกลับ...
                    </>
                  ) : (
                    <>
                      <RotateCcw className="w-3.5 h-3.5" /> ยืนยันย้อนกลับเป็น &quot;ยังไม่ได้ขอ&quot;
                    </>
                  )}
                </button>
              </div>
              {error && (
                <div className="rounded-lg bg-rose-950/90 border border-rose-400 px-3 py-2 text-rose-200 font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
              {undoResult && (
                <div className="rounded-lg bg-emerald-950/75 border border-emerald-400/50 px-3 py-2 text-emerald-200 font-semibold">
                  {undoResult}
                </div>
              )}
            </div>
          )}

          {/* Batch Rules Banner */}
          <div className="rounded-xl bg-[#0a1d45] border border-[#ffd000]/35 p-3 flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-[#ffd000] font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={splitByAccount}
                onChange={(e) => {
                  const v = e.target.checked;
                  setSplitByAccount(v);
                  loadPreview({ start: Number(startNumber) || undefined, split: v });
                }}
                className="accent-[#ffd000] w-3.5 h-3.5"
              />
              <span>แยกหนังสือตามบัญชีโซเชียล (1 ฉบับ = 1 บัญชี + 1 ISP ไม่ปนกัน)</span>
            </label>

            <label className="inline-flex items-center gap-1.5 text-sky-200 font-semibold">
              <span>จำกัด IP ต่อฉบับ:</span>
              <select
                value={maxIpsPerLetter}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setMaxIpsPerLetter(v);
                  loadPreview({ start: Number(startNumber) || undefined, maxIps: v });
                }}
                className="px-2 py-1 rounded-lg bg-[#05112b] border border-sky-400/50 text-[#ffd000] font-bold font-mono"
              >
                <option value={5}>ไม่เกิน 5 IP / ฉบับ (แนะนำ)</option>
                <option value={3}>ไม่เกิน 3 IP / ฉบับ</option>
                <option value={10}>ไม่เกิน 10 IP / ฉบับ</option>
                <option value={20}>ไม่เกิน 20 IP / ฉบับ</option>
                <option value={50}>ไม่เกิน 50 IP / ฉบับ</option>
              </select>
            </label>

            <label className="inline-flex items-center gap-1.5 text-amber-200 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={skipAlreadyRequested}
                onChange={(e) => {
                  const v = e.target.checked;
                  setSkipAlreadyRequested(v);
                  loadPreview({ start: Number(startNumber) || undefined, skipReq: v });
                }}
                className="accent-amber-400 w-3.5 h-3.5"
              />
              <span>ตัดรายการที่เคยขอแล้วอัตโนมัติ (ไม่ขอซ้ำ)</span>
            </label>

            <label className="inline-flex items-center gap-1.5 text-cyan-200 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={skipWindowDuplicates}
                onChange={(e) => {
                  const v = e.target.checked;
                  setSkipWindowDuplicates(v);
                  loadPreview({ start: Number(startNumber) || undefined, skipWin: v });
                }}
                className="accent-cyan-400 w-3.5 h-3.5"
              />
              <span>เว้นช่วงวันรับแจ้ง ±3 วัน (ตรวจซ้ำในรอบเดียวกัน · บัญชี+ISP เดียวกัน)</span>
            </label>

            <label className="inline-flex items-center gap-1.5 text-cyan-200 font-semibold">
              <span>ระยะห่าง IP มือถือเดิม:</span>
              <select
                value={mobileMinGapMinutes}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setMobileMinGapMinutes(v);
                  loadPreview({ start: Number(startNumber) || undefined, mobileGap: v });
                }}
                className="px-2 py-1 rounded-lg bg-[#05112b] border border-cyan-400/50 text-cyan-200 font-bold font-mono"
              >
                <option value={15}>≥ 15 นาที</option>
                <option value={30}>≥ 30 นาที (แนะนำ)</option>
                <option value={60}>≥ 60 นาที (1 ชม.)</option>
              </select>
            </label>

            {displayRange && (
              <span className="ml-auto px-2.5 py-1 rounded-lg bg-[#05112b] border border-[#ffd000]/50 font-mono text-[11px] font-bold text-[#ffd000]">
                รันเลข: {displayRange} ({letters.length} ฉบับ)
              </span>
            )}
          </div>

          {skippedWindowCount > 0 && (
            <div className="rounded-xl bg-cyan-950/70 border border-cyan-400/50 px-4 py-2 text-cyan-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-bold text-cyan-300">
                  เว้นรายการซ้ำในรอบเดียวกัน (ห้วงวันรับแจ้ง ±3 วัน · บัญชี+ISP เดียวกัน) {skippedWindowCount.toLocaleString("th-TH")} รายการ
                </span>{" "}
                — เมื่อกดยืนยันออกหมาย ระบบจะติ๊ก &quot;ไม่ต้องขอ&quot; และใส่หมายเหตุ{" "}
                <span className="font-semibold text-white">&quot;อยู่ในห้วงวันรับแจ้งที่ขอข้อมูลแล้ว&quot;</span> ให้อัตโนมัติ
              </div>
              {skippedWindowList.length > 0 && (
                <button
                  type="button"
                  onClick={() => setWindowPopupOpen(true)}
                  className="px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-200 font-bold shrink-0"
                >
                  ดูรายการที่ถูกคัดออก ({skippedWindowCount.toLocaleString("th-TH")})
                </button>
              )}
            </div>
          )}

          {/* Already-Requested Warning Strip (Rule 5) */}
          {skippedAlreadyCount > 0 && (
            <div className="rounded-xl bg-amber-950/75 border border-amber-400/60 px-4 py-2.5 text-amber-100 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0" />
                <div>
                  <span className="font-bold text-amber-300">
                    ตรวจพบรายการที่เคยออกหมายขอข้อมูลแล้ว {skippedAlreadyCount.toLocaleString("th-TH")} รายการ
                  </span>{" "}
                  — ระบบตัดออกอัตโนมัติเพื่อไม่ให้ออกหมายซ้ำ (เหลือที่พร้อมออกหมายใหม่{" "}
                  <strong className="text-white">{totalSelected.toLocaleString("th-TH")}</strong> รายการ)
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDuplicatePopupOpen(true)}
                className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 font-bold"
              >
                ดูรายการที่เคยขอแล้ว ({skippedAlreadyCount})
              </button>
            </div>
          )}

          {truncatedByLimit && (
            <div className="rounded-xl bg-sky-950/70 border border-sky-400/50 px-3.5 py-2 text-sky-200">
              ℹ️ รายการที่ตรงเงื่อนไขมีมากกว่า 5,000 รายการ ระบบดึงมาประมวลผลชุดแรก 5,000 รายการก่อน เพื่อความรวดเร็วและเสถียร
            </div>
          )}

          {/* Config Form */}
          <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-3.5 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-[11px] text-blue-300 mb-1">คำนำหน้าเลขหนังสือ</label>
                <input
                  value={letterPrefix}
                  onChange={(e) => setLetterPrefix(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#ffd000] font-bold mb-1">
                  เลขหนังสือเริ่มต้น (รันอัตโนมัติถึงฉบับสุดท้าย)
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min={1}
                    value={startNumber}
                    onChange={(e) => setStartNumber(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-[#ffd000] text-[#ffd000] font-mono font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => loadPreview({ start: Number(startNumber) || undefined })}
                    className="px-2.5 py-1.5 rounded-lg bg-[#133273] hover:bg-[#1a4399] border border-[#2d58b5] text-blue-100 shrink-0"
                    title="คำนวณเลขหนังสือใหม่"
                  >
                    คำนวณเลข
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-blue-300 mb-1">วันที่ออกหมาย</label>
                <input
                  type="date"
                  value={issueDate}
                  onChange={(e) => {
                    setIssueDate(e.target.value);
                    setDueDate(addDaysIso(e.target.value, 7));
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-blue-300 mb-1">กำหนดส่งข้อมูล (+7 วัน)</label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-white font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-blue-300 mb-1">พฤติการณ์คดี (ในหมายเรียก)</label>
                <input
                  value={caseSummary}
                  onChange={(e) => setCaseSummary(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-blue-300 mb-1">ผู้ประสานงาน</label>
                  <input
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-blue-300 mb-1">อีเมลรับข้อมูลกลับ</label>
                  <input
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-white font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-6 gap-2.5 items-end">
              <div>
                <label className="block text-[11px] text-blue-300 mb-1">ตำแหน่งผู้ประสานงาน</label>
                <input
                  value={contactPosition}
                  onChange={(e) => setContactPosition(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-blue-300 mb-1">เบอร์โทร</label>
                <input
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-[#244894] text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-emerald-300 mb-1">สมุดคุม: ประเภท</label>
                <select
                  value={registerRequestType}
                  onChange={(e) => setRegisterRequestType(e.target.value)}
                  className="w-full px-2 py-1.5 rounded-lg bg-[#05112b] border border-emerald-500/40 text-white"
                >
                  <option value="ภายใน">ภายใน</option>
                  <option value="ภายนอก">ภายนอก</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-emerald-300 mb-1">สมุดคุม: หน่วยที่ขอ</label>
                <input
                  value={registerRequestUnit}
                  onChange={(e) => setRegisterRequestUnit(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-emerald-500/40 text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-emerald-300 mb-1">สมุดคุม: ผู้รับผิดชอบ</label>
                <input
                  value={registerResponsible}
                  onChange={(e) => setRegisterResponsible(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#05112b] border border-emerald-500/40 text-white"
                />
              </div>
              <label className="flex items-center gap-1.5 pb-1.5 text-emerald-300 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={updateStatus}
                  onChange={(e) => setUpdateStatus(e.target.checked)}
                  className="accent-emerald-400 w-4 h-4 shrink-0"
                />
                <span className="leading-tight">อัปเดตขอข้อมูลแล้วลง DB</span>
              </label>
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-950/80 border border-rose-500/60 px-3.5 py-2.5 text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {committedInfo && (
            <div className="rounded-xl bg-emerald-950/75 border border-emerald-400/60 px-4 py-3 text-emerald-100 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <div>
                  <div className="font-bold text-sm">
                    สร้างหมายเรียกสำเร็จ {letters.length} ฉบับ ({displayRange} · รวม {totalSelected} รายการ IP)
                  </div>
                  <div className="text-[11px] text-emerald-200/90">
                    {committedInfo.updated_events > 0
                      ? `อัปเดตสถานะ "ขอข้อมูลแล้ว" + เลขหนังสือลงฐานข้อมูลแล้ว ${committedInfo.updated_events} รายการ`
                      : "ไม่ได้แก้ไขสถานะการขอข้อมูลในฐานข้อมูล"}
                    {committedInfo.updated_window_events > 0 &&
                      ` · บันทึก "ไม่ต้องขอ (อยู่ในห้วงวันรับแจ้งที่ขอข้อมูลแล้ว)" อีก ${committedInfo.updated_window_events} รายการ`}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {committedInfo.register_excel_base64 && committedInfo.register_excel_filename && (
                  <button
                    type="button"
                    onClick={() =>
                      triggerBase64Download(
                        committedInfo.register_excel_base64!,
                        committedInfo.register_excel_filename!,
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-[#ffd000] hover:bg-[#eab308] text-[#05112b] font-bold flex items-center gap-1.5 shadow"
                  >
                    <FileSpreadsheet className="w-4 h-4" /> ดาวน์โหลด Excel สมุดคุม (.xlsx)
                  </button>
                )}
                {registerRows.length > 0 && (
                  <button
                    type="button"
                    onClick={copyRegisterTsv}
                    className="px-3 py-1.5 rounded-lg bg-[#133273] hover:bg-[#1a4399] border border-sky-400/50 text-sky-100 font-bold flex items-center gap-1.5"
                    title="คัดลอก 10 คอลัมน์ (A-J) เพื่อกด Ctrl+V วางต่อท้ายสมุดคุมออกหมายได้ทันที"
                  >
                    {copiedId === "reg-tsv" ? (
                      <Check className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                    {copiedId === "reg-tsv" ? "คัดลอกแล้ว! (Ctrl+V ได้เลย)" : "คัดลอกแถวสมุดคุม (Ctrl+V)"}
                  </button>
                )}
                {committedInfo.zip_base64 && committedInfo.zip_filename && (
                  <button
                    type="button"
                    onClick={() =>
                      triggerBase64Download(
                        committedInfo.zip_base64!,
                        committedInfo.zip_filename!,
                        "application/zip"
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5"
                  >
                    <Download className="w-4 h-4" /> ดาวน์โหลด ZIP ทั้งชุดอีกครั้ง
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Letter Previews */}
          {loading ? (
            <div className="py-10 text-center text-blue-200 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#ffd000]" /> กำลังแยกหนังสือตามบัญชีโซเชียล / ISP / ไม่เกิน {maxIpsPerLetter} IP ต่อฉบับ และตรวจสอบรายการที่เคยขอแล้ว...
            </div>
          ) : letters.length === 0 ? (
            <div className="py-10 text-center text-amber-300 font-semibold rounded-xl bg-[#0a1d45] border border-amber-500/40">
              {skippedAlreadyCount > 0
                ? `รายการที่เลือกทั้งหมด (${skippedAlreadyCount} รายการ) เคยออกหมายขอข้อมูลไปแล้ว จึงไม่มีรายการใหม่ที่ต้องออกหมายเพิ่ม`
                : "ไม่พบรายการ IP ที่สามารถออกหมายเรียกได้"}
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] text-blue-300 font-semibold">
                  รายการหนังสือที่จะออกทั้งหมด ({letters.length} ฉบับ · {totalSelected} รายการ IP ที่ยังไม่เคยขอ):
                </div>
                {registerRows.length > 0 && (
                  <button
                    type="button"
                    onClick={copyRegisterTsv}
                    className="px-2.5 py-1 rounded-lg bg-[#10285e] hover:bg-[#1a3a82] border border-emerald-400/40 text-emerald-200 font-semibold flex items-center gap-1"
                    title="คัดลอกตาราง 10 คอลัมน์ (A-J) ตรงกับไฟล์ [ปอท.]สมุดคุมออกหมาย_.xlsx"
                  >
                    {copiedId === "reg-tsv" ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedId === "reg-tsv" ? "คัดลอกแถวสมุดคุมแล้ว!" : "คัดลอกแถวสมุดคุม Excel (Ctrl+V)"}
                  </button>
                )}
              </div>

              {letters.map((lt, idx) => {
                const isEmailOpen = Boolean(expandedEmails[lt.group_key]);
                return (
                  <div
                    key={lt.group_key}
                    className="rounded-xl bg-[#0a1d45] border border-[#244894] p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1a346e] pb-2">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="px-2 py-0.5 rounded bg-[#ffd000] text-[#05112b] font-bold font-mono shrink-0">
                          #{idx + 1} · {lt.letter_no}
                        </span>
                        <span className="font-bold text-white text-sm">{lt.provider_name}</span>
                        <span className="px-2 py-0.5 rounded bg-[#133273] text-sky-200 font-mono shrink-0">
                          {lt.event_count}/{maxIpsPerLetter} IP
                        </span>
                        {lt.part_total > 1 && (
                          <span className="px-2 py-0.5 rounded bg-violet-900/70 border border-violet-400/40 text-violet-200 font-mono text-[10px]">
                            ฉบับย่อย {lt.part_index}/{lt.part_total}
                          </span>
                        )}
                        {!lt.matched_preset && (
                          <span className="px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-500/40">
                            ยังไม่พบใน Preset (ใช้ชื่อจาก RDAP)
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-[11px] text-blue-300">{lt.docx_filename}</span>
                    </div>

                    {/* Social Account & Case ID Line */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-[#05112b]/80 rounded-lg px-2.5 py-1.5 border border-[#1a346e]">
                      <div className="min-w-0 truncate">
                        <span className="text-blue-300 font-semibold">บัญชีโซเชียล: </span>
                        <span className="text-[#ffd000] font-semibold">
                          [{lt.platforms.join("/")}]
                        </span>{" "}
                        <span className="text-white font-mono" title={lt.account_name}>
                          {lt.account_name || lt.accounts.join(" / ")}
                        </span>
                      </div>
                      {lt.tpo_codes.length > 0 && (
                        <span className="font-mono text-emerald-300 shrink-0">
                          Case ID: {lt.tpo_codes.join(" / ")}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
                      <div>
                        <span className="text-blue-300">เรียน: </span>
                        <span className="text-white">{lt.recipient}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate">
                          <span className="text-blue-300">ที่อยู่: </span>
                          <span className="text-slate-200">{lt.address}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedEmails((p) => ({
                              ...p,
                              [lt.group_key]: !p[lt.group_key],
                            }))
                          }
                          className="px-2 py-0.5 rounded bg-[#10285e] hover:bg-[#1a3a82] text-sky-200 inline-flex items-center gap-1 shrink-0"
                        >
                          {isEmailOpen ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                          ร่างอีเมล ({lt.email.language})
                        </button>
                      </div>
                    </div>

                    {isEmailOpen && (
                      <div className="rounded-lg bg-[#05112b] border border-[#1d3a78] p-2.5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-[#ffd000] font-semibold">
                            <Mail className="w-3.5 h-3.5" /> ข้อความอีเมลพร้อมส่ง ({lt.email.language})
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {lt.email.to && (
                              <button
                                type="button"
                                onClick={() => copyText(`to-${idx}`, lt.email.to)}
                                className="px-2 py-1 rounded bg-[#10285e] hover:bg-[#1a3a82] text-blue-100 flex items-center gap-1"
                              >
                                {copiedId === `to-${idx}` ? (
                                  <Check className="w-3 h-3 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                คัดลอก To
                              </button>
                            )}
                            {lt.email.cc && (
                              <button
                                type="button"
                                onClick={() => copyText(`cc-${idx}`, lt.email.cc)}
                                className="px-2 py-1 rounded bg-[#10285e] hover:bg-[#1a3a82] text-blue-100 flex items-center gap-1"
                              >
                                {copiedId === `cc-${idx}` ? (
                                  <Check className="w-3 h-3 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                คัดลอก CC
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => copyText(`subj-${idx}`, lt.email.subject)}
                              className="px-2 py-1 rounded bg-[#10285e] hover:bg-[#1a3a82] text-blue-100 flex items-center gap-1"
                            >
                              {copiedId === `subj-${idx}` ? (
                                <Check className="w-3 h-3 text-emerald-400" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              คัดลอกหัวข้อ
                            </button>
                            <button
                              type="button"
                              onClick={() => copyRichEmail(`body-${idx}`, lt.email.body, lt.email.body_html)}
                              className="px-2 py-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white font-semibold flex items-center gap-1"
                            >
                              {copiedId === `body-${idx}` ? (
                                <Check className="w-3 h-3 text-white" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              {lt.email.body_html ? "คัดลอกเนื้อความ (พร้อมสี/ฟอนต์)" : "คัดลอกเนื้อความ"}
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 text-[11px] font-mono">
                          <div className="truncate">
                            <span className="text-blue-400">To: </span>
                            <span className={lt.email.to ? "text-emerald-300" : "text-amber-300"}>
                              {lt.email.to || "(ยังไม่มีอีเมลใน Preset — โปรดระบุก่อนส่ง)"}
                            </span>
                          </div>
                          <div className="truncate">
                            <span className="text-blue-400">CC: </span>
                            <span className="text-sky-200">{lt.email.cc || "—"}</span>
                          </div>
                        </div>
                        <div className="text-[11px]">
                          <span className="text-blue-400">เรื่อง: </span>
                          <span className="text-white font-semibold">{lt.email.subject}</span>
                        </div>
                        {lt.email.body_html ? (
                          <div
                            className="bg-white text-[#111111] rounded p-3 max-h-64 overflow-y-auto border border-[#cbd5e1] shadow-inner"
                            dangerouslySetInnerHTML={{ __html: lt.email.body_html }}
                          />
                        ) : (
                          <pre className="text-[11px] text-slate-200 bg-[#030b1c] rounded p-2 max-h-40 overflow-y-auto whitespace-pre-wrap font-sans leading-relaxed border border-[#163066]">
                            {lt.email.body}
                          </pre>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[#05112b] border-t border-[#1d3a78] flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] text-blue-300">
            ระบบจะรวมไฟล์ `.docx` ทุกฉบับ + ไฟล์ Excel สมุดคุมออกหมาย (`.xlsx`) + ร่างอีเมล เป็นไฟล์ `.zip` ดาวน์โหลดทีเดียว
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg bg-[#10285e] hover:bg-[#1a3a82] text-blue-100"
            >
              ปิดหน้าต่าง
            </button>
            <button
              type="button"
              disabled={loading || committing || (letters.length === 0 && skippedWindowCount === 0)}
              onClick={handleCommit}
              className="px-4 py-2 rounded-lg bg-[#ffd000] hover:bg-[#eab308] text-[#05112b] font-bold flex items-center gap-1.5 disabled:opacity-50"
            >
              {committing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />{" "}
                  {letters.length > 0
                    ? `กำลังสร้าง ${letters.length} ฉบับ + สมุดคุม Excel...`
                    : `กำลังบันทึกหมายเหตุ ${skippedWindowCount} รายการ...`}
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />{" "}
                  {letters.length > 0
                    ? `ออกหมายเรียกทั้งหมด (${letters.length} ฉบับ) + สมุดคุม Excel`
                    : `บันทึกหมายเหตุในห้วงวันรับแจ้ง (${skippedWindowCount} รายการ)`}
                </>
              )}
            </button>
          </div>
        </div>

        {/* Rule 5: Pop-up Alert Modal for Already-Requested Items */}
        {duplicatePopupOpen && skippedAlreadyCount > 0 && (
          <div className="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-4">
            <div className="w-full max-w-2xl max-h-[82vh] rounded-2xl bg-[#071638] border-2 border-amber-400 shadow-2xl flex flex-col overflow-hidden">
              <div className="px-4 py-3 bg-amber-950/80 border-b border-amber-400/50 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-amber-300 font-bold text-sm">
                  <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
                  <span>แจ้งเตือน: พบรายการที่เคยออกหมายขอข้อมูลแล้ว ({skippedAlreadyCount} รายการ)</span>
                </div>
                <button
                  type="button"
                  onClick={() => setDuplicatePopupOpen(false)}
                  className="p-1 rounded hover:bg-amber-900/60 text-amber-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
                <p className="text-amber-100 leading-relaxed">
                  ระบบตรวจสอบพบว่ามี <strong className="text-[#ffd000]">{skippedAlreadyCount} รายการ</strong> ที่เคยดำเนินการขอข้อมูลแล้ว
                  ระบบจึง <strong>ตัดรายการเหล่านี้ออกโดยอัตโนมัติไม่ใส่ซ้ำในหนังสือฉบับใหม่</strong>{" "}
                  {letters.length > 0 ? (
                    <>
                      (เหลือรายการที่ยังไม่เคยขอทั้งหมด{" "}
                      <strong className="text-emerald-300">{totalSelected} รายการ</strong> จัดเป็น{" "}
                      <strong className="text-[#ffd000]">{letters.length} ฉบับ</strong>)
                    </>
                  ) : (
                    <span className="text-rose-300 font-bold">
                      (ไม่มีรายการใหม่เหลือสำหรับออกหมายเรียก)
                    </span>
                  )}
                </p>

                <div className="rounded-xl border border-[#1d3a78] overflow-hidden">
                  <div className="max-h-64 overflow-y-auto">
                    <table className="w-full text-left text-[11px] border-collapse">
                      <thead className="bg-[#05112b] text-blue-200 sticky top-0">
                        <tr>
                          <th className="px-2.5 py-2">IP Address</th>
                          <th className="px-2.5 py-2">วัน-เวลา</th>
                          <th className="px-2.5 py-2">บัญชีโซเชียล</th>
                          <th className="px-2.5 py-2">สถานะ / เลขหนังสือเดิม</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#163066]">
                        {skippedAlreadyList.slice(0, 100).map((sk) => (
                          <tr key={sk.record_key} className="bg-[#0a1d45]">
                            <td className="px-2.5 py-1.5 font-mono text-[#ffd000] whitespace-nowrap">
                              {sk.ip}
                              {sk.port ? `:${sk.port}` : ""}
                            </td>
                            <td className="px-2.5 py-1.5 font-mono text-blue-200 whitespace-nowrap">
                              {sk.local_time}
                            </td>
                            <td className="px-2.5 py-1.5 text-white max-w-[180px] truncate" title={sk.account}>
                              {sk.account}
                            </td>
                            <td className="px-2.5 py-1.5 whitespace-nowrap">
                              <span className="px-1.5 py-0.5 rounded bg-amber-900/70 text-amber-200 font-semibold mr-1">
                                {sk.status_label}
                              </span>
                              {sk.existing_letter_number && (
                                <span className="font-mono text-sky-300">{sk.existing_letter_number}</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
              <div className="px-4 py-3 bg-[#05112b] border-t border-[#1d3a78] flex justify-end">
                <button
                  type="button"
                  onClick={() => setDuplicatePopupOpen(false)}
                  className="px-4 py-1.5 rounded-lg bg-[#ffd000] hover:bg-[#eab308] text-[#05112b] font-bold"
                >
                  รับทราบ {letters.length > 0 ? `(ดำเนินการต่อ ${letters.length} ฉบับ)` : ""}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Pop-up Alert Modal after Undo Subpoena Batch succeeds */}
        {undoPopupData && (
          <div className="fixed inset-0 z-[70] bg-black/75 flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-2xl bg-[#071638] border-2 border-emerald-400 shadow-2xl overflow-hidden">
              <div className="px-4 py-3 bg-emerald-950/80 border-b border-emerald-400/50 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-emerald-300 font-bold text-sm">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                  <span>ย้อนกลับชุดหมายเรียกสำเร็จ</span>
                </div>
                <button
                  type="button"
                  onClick={() => setUndoPopupData(null)}
                  className="p-1 rounded hover:bg-emerald-900/60 text-emerald-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 space-y-2.5 text-xs text-slate-100">
                <div className="text-blue-200">
                  ช่วงเลขหนังสือ:{" "}
                  <strong className="text-[#ffd000] font-mono">
                    {undoPopupData.letter_prefix}
                    {undoPopupData.start_number} – {undoPopupData.letter_prefix}
                    {undoPopupData.end_number}
                  </strong>
                </div>
                <div className="rounded-xl bg-[#05112b] border border-[#1d3a78] p-3 space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-slate-300">คืนสถานะ &quot;ยังไม่ได้ขอ&quot;:</span>
                    <strong className="text-emerald-300 font-mono">
                      {undoPopupData.reverted_requested.toLocaleString("th-TH")} รายการ
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-300">ลบทะเบียนหนังสือออกหมาย:</span>
                    <strong className="text-amber-300 font-mono">
                      {undoPopupData.deleted_letters.toLocaleString("th-TH")} ฉบับ
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-300">ล้างหมายเหตุในห้วงวันรับแจ้ง:</span>
                    <strong className="text-cyan-300 font-mono">
                      {undoPopupData.reverted_window_covered.toLocaleString("th-TH")} รายการ
                    </strong>
                  </div>
                </div>
                <p className="text-[11px] text-emerald-200/80">
                  ระบบรีเฟรชรายการใหม่ให้อัตโนมัติแล้ว สามารถกดออกหมายเรียกใหม่ได้ทันทีครับ
                </p>
              </div>
              <div className="px-4 py-3 bg-[#05112b] border-t border-[#1d3a78] flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setUndoPopupData(null);
                    setUndoOpen(false);
                  }}
                  className="px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#05112b] font-bold"
                >
                  ตกลง
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Pop-up Modal: Window-Excluded Items & Reasons */}
        {windowPopupOpen && skippedWindowList.length > 0 && (
          <div className="fixed inset-0 z-[65] bg-black/75 flex items-center justify-center p-4">
            <div className="w-full max-w-4xl max-h-[82vh] rounded-2xl bg-[#071638] border-2 border-cyan-400 shadow-2xl flex flex-col overflow-hidden">
              <div className="px-4 py-3 bg-cyan-950/80 border-b border-cyan-400/50 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-cyan-200 font-bold text-sm">
                  <ShieldAlert className="w-5 h-5 text-cyan-400 shrink-0" />
                  <span>รายการที่ถูกคัดออกตามเงื่อนไขห้วงวันรับแจ้ง ±3 วัน ({skippedWindowCount} รายการ)</span>
                </div>
                <button
                  type="button"
                  onClick={() => setWindowPopupOpen(false)}
                  className="p-1 rounded hover:bg-cyan-900/60 text-cyan-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
                <p className="text-cyan-100/90">
                  รายการด้านล่างถูกคัดออกจากการออกหมายรอบนี้ (และจะถูกบันทึกเป็น &quot;ไม่ต้องขอ — อยู่ในห้วงวันรับแจ้งที่ขอข้อมูลแล้ว&quot; เมื่อกดยืนยัน):
                </p>
                <div className="rounded-xl border border-[#1d3a78] overflow-hidden">
                  <div className="max-h-96 overflow-y-auto">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-[#05112b] text-cyan-300 sticky top-0">
                        <tr>
                          <th className="px-2.5 py-2 border-b border-[#1d3a78]">#</th>
                          <th className="px-2.5 py-2 border-b border-[#1d3a78]">IP</th>
                          <th className="px-2.5 py-2 border-b border-[#1d3a78]">วันเวลา (UTC+7)</th>
                          <th className="px-2.5 py-2 border-b border-[#1d3a78]">วันรับแจ้ง</th>
                          <th className="px-2.5 py-2 border-b border-[#1d3a78]">บัญชีโซเชียล</th>
                          <th className="px-2.5 py-2 border-b border-[#1d3a78]">ISP</th>
                          <th className="px-2.5 py-2 border-b border-[#1d3a78]">เหตุผลที่คัดออก</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#142a57]">
                        {skippedWindowList.map((it, idx) => (
                          <tr key={it.record_key + idx} className="hover:bg-[#0c2252]">
                            <td className="px-2.5 py-1.5 text-slate-400 font-mono">{idx + 1}</td>
                            <td className="px-2.5 py-1.5 text-[#ffd000] font-mono">
                              {it.ip}
                              {it.port ? `:${it.port}` : ""}
                            </td>
                            <td className="px-2.5 py-1.5 text-slate-200 font-mono whitespace-nowrap">
                              {it.local_time}
                            </td>
                            <td className="px-2.5 py-1.5 text-slate-300 font-mono whitespace-nowrap">
                              {it.reported_date || "—"}
                            </td>
                            <td className="px-2.5 py-1.5 text-sky-200 max-w-[160px] truncate" title={it.account}>
                              {it.account || "—"}
                            </td>
                            <td className="px-2.5 py-1.5 text-emerald-300">{it.provider_name}</td>
                            <td className="px-2.5 py-1.5 text-amber-300 font-semibold">{it.skip_reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
              <div className="px-4 py-3 bg-[#05112b] border-t border-[#1d3a78] flex justify-end">
                <button
                  type="button"
                  onClick={() => setWindowPopupOpen(false)}
                  className="px-4 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-[#05112b] font-bold"
                >
                  ปิดหน้าต่าง
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
