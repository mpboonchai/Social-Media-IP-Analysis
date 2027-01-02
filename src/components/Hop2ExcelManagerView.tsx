"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Save,
  RotateCcw,
  Copy,
  Download,
  RefreshCw,
  Search,
  CheckSquare,
  Table2,
} from "lucide-react";
import type { Hop2TrackingRow } from "@/app/api/intelligence/isp-replies/hop2/route";
import { formatDateTimeDMY } from "@/lib/date-format";
import { computeTextareaRows, formatTsvCell, parseExcelTsv, shouldHandleAsMatrixPaste } from "@/lib/excel-tsv";
import CaseIdLinks from "./CaseIdLinks";

interface Props {
  isAdmin: boolean;
  onOpenCaseDossier?: (caseId: string) => void;
  onSaved?: () => void;
}

const HOP2_TEXT_FIELDS = [
  "hop2_letter_number",
  "hop2_result",
  "hop2_entity_user_id",
  "hop2_entity_name",
  "hop2_entity_country",
  "hop2_entity_address",
  "hop2_entity_email",
  "hop2_entity_phone",
  "hop2_entity_payment",
  "hop2_entity_account_no",
] as const;

type Hop2TextField = (typeof HOP2_TEXT_FIELDS)[number];
type Hop2BoolField =
  | "hop2_unavailable"
  | "hop2_requested"
  | "hop2_replied"
  | "hop2_received"
  | "hop2_no_data_received"
  | "hop2_no_request_needed";

interface Hop2Draft {
  hop2_unavailable: boolean;
  hop2_requested: boolean;
  hop2_replied: boolean;
  hop2_received: boolean;
  hop2_no_data_received: boolean;
  hop2_no_request_needed: boolean;
  hop2_letter_number: string;
  hop2_result: string;
  hop2_entity_user_id: string;
  hop2_entity_name: string;
  hop2_entity_country: string;
  hop2_entity_address: string;
  hop2_entity_email: string;
  hop2_entity_phone: string;
  hop2_entity_payment: string;
  hop2_entity_account_no: string;
}

const HISTORY_KEY = "smip_hop2_excel_history_v1";
const MAX_SUGGESTIONS = 150;

function fmt(n?: number | null): string {
  return Number(n || 0).toLocaleString("th-TH");
}

function csvCell(v: unknown): string {
  return `"${String(v ?? "").replace(/"/g, '""')}"`;
}

function rowToDraft(r: Hop2TrackingRow): Hop2Draft {
  return {
    hop2_unavailable: Boolean(r.hop2_unavailable),
    hop2_requested: Boolean(r.hop2_requested),
    hop2_replied: Boolean(r.hop2_replied),
    hop2_received: Boolean(r.hop2_received),
    hop2_no_data_received: Boolean(r.hop2_no_data_received),
    hop2_no_request_needed: Boolean(r.hop2_no_request_needed),
    hop2_letter_number: r.hop2_letter_number || "",
    hop2_result: r.hop2_result || "",
    hop2_entity_user_id: r.hop2_entity_user_id || "",
    hop2_entity_name: r.hop2_entity_name || "",
    hop2_entity_country: r.hop2_entity_country || "",
    hop2_entity_address: r.hop2_entity_address || "",
    hop2_entity_email: r.hop2_entity_email || "",
    hop2_entity_phone: r.hop2_entity_phone || "",
    hop2_entity_payment: r.hop2_entity_payment || "",
    hop2_entity_account_no: r.hop2_entity_account_no || "",
  };
}

export default function Hop2ExcelManagerView({ isAdmin, onOpenCaseDossier, onSaved }: Props) {
  const [records, setRecords] = useState<Hop2TrackingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Hop2Draft>>({});
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");

  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState<
    "all" | "thai" | "pending" | "requested" | "received" | "no_data"
  >("all");

  // Bulk bar state
  const [bulkStatus, setBulkStatus] = useState<"" | Hop2BoolField>("");
  const [bulkLetter, setBulkLetter] = useState("");
  const [bulkResult, setBulkResult] = useState("");

  // Autocomplete history
  const [fieldHistory, setFieldHistory] = useState<Partial<Record<Hop2TextField, string[]>>>({});
  const [activeSuggest, setActiveSuggest] = useState<{
    row: Hop2TrackingRow;
    field: Hop2TextField;
    query: string;
    rect: { top: number; left: number; width: number };
  } | null>(null);

  // Excel range selection & fill handle
  type CellRange = { startRow: number; startCol: number; endRow: number; endCol: number };
  const [cellRange, setCellRange] = useState<CellRange | null>(null);
  const [isDraggingSelect, setIsDraggingSelect] = useState(false);
  const [isDraggingFill, setIsDraggingFill] = useState(false);
  const [fillEndRow, setFillEndRow] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/intelligence/isp-replies/hop2", { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error || `โหลดข้อมูลไม่สำเร็จ (${res.status})`);
        return;
      }
      setRecords((body.records || []) as Hop2TrackingRow[]);
    } catch {
      setError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(HISTORY_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<Record<Hop2TextField, unknown>>;
      const clean: Partial<Record<Hop2TextField, string[]>> = {};
      for (const f of HOP2_TEXT_FIELDS) {
        if (Array.isArray(parsed?.[f])) {
          clean[f] = parsed[f]
            .map((v) => String(v || "").trim())
            .filter(Boolean)
            .slice(0, MAX_SUGGESTIONS);
        }
      }
      setFieldHistory(clean);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      const d = drafts[r.record_key] || rowToDraft(r);
      if (filterMode === "thai" && !r.is_thai_hop2) return false;
      if (
        filterMode === "pending" &&
        (d.hop2_requested || d.hop2_replied || d.hop2_received || d.hop2_no_data_received || d.hop2_unavailable || d.hop2_no_request_needed)
      ) {
        return false;
      }
      if (filterMode === "requested" && (!d.hop2_requested || d.hop2_received || d.hop2_no_data_received)) return false;
      if (filterMode === "received" && !d.hop2_received && !d.hop2_entity_name.trim()) return false;
      if (filterMode === "no_data" && !d.hop2_no_data_received) return false;
      if (!q) return true;
      return [
        r.access_ip,
        r.access_isp,
        r.access_network,
        r.access_ip_country,
        r.access_service,
        r.source_isp,
        r.source_ip,
        r.source_entity_name,
        r.source_letter_number,
        r.tpo_code,
        r.account,
        d.hop2_letter_number,
        d.hop2_result,
        d.hop2_entity_name,
        d.hop2_entity_phone,
        d.hop2_entity_email,
        d.hop2_entity_user_id,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [records, drafts, search, filterMode]);

  const suggestionsByField = useMemo(() => {
    const out = {} as Record<Hop2TextField, string[]>;
    const draftVals = Object.values(drafts);
    for (const f of HOP2_TEXT_FIELDS) {
      const seen = new Set<string>();
      const list: string[] = [];
      const push = (raw?: string | null) => {
        const v = String(raw || "").trim();
        if (!v || seen.has(v)) return;
        seen.add(v);
        list.push(v);
      };
      for (const v of fieldHistory[f] || []) push(v);
      for (const d of draftVals) push(d[f]);
      for (const r of records) push(r[f]);
      out[f] = list.slice(0, MAX_SUGGESTIONS);
    }
    return out;
  }, [records, drafts, fieldHistory]);

  const activeSuggestItems = useMemo(() => {
    if (!activeSuggest) return [];
    const q = activeSuggest.query.trim().toLowerCase();
    if (!q) return [];
    const all = suggestionsByField[activeSuggest.field] || [];
    const starts: string[] = [];
    const contains: string[] = [];
    for (const val of all) {
      const low = val.toLowerCase();
      if (low === q) continue;
      if (low.startsWith(q)) starts.push(val);
      else if (low.includes(q)) contains.push(val);
    }
    return [...starts, ...contains].slice(0, 12);
  }, [activeSuggest, suggestionsByField]);

  useEffect(() => {
    if (!activeSuggest) return;
    const close = () => setActiveSuggest(null);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [activeSuggest]);

  const normRange = useMemo(() => {
    if (!cellRange) return null;
    const r1 = Math.min(cellRange.startRow, cellRange.endRow);
    const r2 = Math.max(cellRange.startRow, cellRange.endRow);
    const c1 = Math.min(cellRange.startCol, cellRange.endCol);
    const c2 = Math.max(cellRange.startCol, cellRange.endCol);
    return { r1, r2, c1, c2, rows: r2 - r1 + 1, cols: c2 - c1 + 1, count: (r2 - r1 + 1) * (c2 - c1 + 1) };
  }, [cellRange]);

  const isMultiSelected = Boolean(normRange && normRange.count > 1);

  function getRowDraft(r: Hop2TrackingRow): Hop2Draft {
    return drafts[r.record_key] || rowToDraft(r);
  }

  function updateCell<K extends keyof Hop2Draft>(row: Hop2TrackingRow, field: K, value: Hop2Draft[K]) {
    const current = getRowDraft(row);
    setDrafts((prev) => ({
      ...prev,
      [row.record_key]: { ...current, [field]: value },
    }));
  }

  const getCellValue = useCallback(
    (row: Hop2TrackingRow, field: Hop2TextField): string => {
      const d = drafts[row.record_key];
      if (d) return d[field];
      return String(row[field] || "");
    },
    [drafts]
  );

  const commitFillDrag = useCallback(() => {
    if (!normRange || fillEndRow === null) return;
    const { r1, r2, c1, c2 } = normRange;
    if (fillEndRow >= r1 && fillEndRow <= r2) return;
    const targetStart = fillEndRow > r2 ? r2 + 1 : fillEndRow;
    const targetEnd = fillEndRow > r2 ? fillEndRow : r1 - 1;
    const srcHeight = r2 - r1 + 1;

    setDrafts((prev) => {
      const next = { ...prev };
      for (let tr = targetStart; tr <= targetEnd; tr++) {
        const destRow = filteredRecords[tr];
        if (!destRow) continue;
        const srcOffset =
          fillEndRow > r2
            ? (tr - targetStart) % srcHeight
            : (srcHeight - 1 - ((targetEnd - tr) % srcHeight) + srcHeight) % srcHeight;
        const srcRow = filteredRecords[r1 + srcOffset];
        if (!srcRow) continue;
        const updated: Hop2Draft = { ...(next[destRow.record_key] || rowToDraft(destRow)) };
        for (let cc = c1; cc <= c2; cc++) {
          const field = HOP2_TEXT_FIELDS[cc];
          const srcDraft = prev[srcRow.record_key];
          updated[field] = srcDraft ? srcDraft[field] : String(srcRow[field] || "");
        }
        next[destRow.record_key] = updated;
      }
      return next;
    });

    setCellRange({
      startRow: Math.min(r1, targetStart),
      startCol: c1,
      endRow: Math.max(r2, targetEnd),
      endCol: c2,
    });
    setStatusMsg(
      `เติมข้อมูลอัตโนมัติลงเพิ่ม ${targetEnd - targetStart + 1} แถว × ${c2 - c1 + 1} คอลัมน์ — กด "บันทึกทั้งหมด" เพื่อเซฟ`
    );
  }, [normRange, fillEndRow, filteredRecords]);

  useEffect(() => {
    if (!isDraggingSelect && !isDraggingFill) return;
    const onUp = () => {
      if (isDraggingFill) commitFillDrag();
      setIsDraggingSelect(false);
      setIsDraggingFill(false);
      setFillEndRow(null);
    };
    window.addEventListener("mouseup", onUp);
    return () => window.removeEventListener("mouseup", onUp);
  }, [isDraggingSelect, isDraggingFill, commitFillDrag]);

  const copySelectedRange = useCallback(() => {
    if (!normRange) return;
    const lines: string[] = [];
    for (let rr = normRange.r1; rr <= normRange.r2; rr++) {
      const row = filteredRecords[rr];
      if (!row) continue;
      const cols: string[] = [];
      for (let cc = normRange.c1; cc <= normRange.c2; cc++) {
        cols.push(formatTsvCell(getCellValue(row, HOP2_TEXT_FIELDS[cc])));
      }
      lines.push(cols.join("\t"));
    }
    navigator.clipboard.writeText(lines.join("\n"));
    setStatusMsg(`คัดลอก ${normRange.rows} แถว × ${normRange.cols} คอลัมน์ แล้ว — กด Ctrl+V วางได้ทันที`);
  }, [normRange, filteredRecords, getCellValue]);

  const clearSelectedRange = useCallback(() => {
    if (!normRange || !isAdmin) return;
    setDrafts((prev) => {
      const next = { ...prev };
      for (let rr = normRange.r1; rr <= normRange.r2; rr++) {
        const row = filteredRecords[rr];
        if (!row) continue;
        const updated: Hop2Draft = { ...(next[row.record_key] || rowToDraft(row)) };
        for (let cc = normRange.c1; cc <= normRange.c2; cc++) {
          updated[HOP2_TEXT_FIELDS[cc]] = "";
        }
        next[row.record_key] = updated;
      }
      return next;
    });
    setStatusMsg(`ล้างค่า ${normRange.rows} แถว × ${normRange.cols} คอลัมน์ แล้ว — กด "บันทึกทั้งหมด" เพื่อเซฟ`);
  }, [normRange, isAdmin, filteredRecords]);

  function pasteTsvAt(rawText: string, anchorRow: number, anchorCol: number) {
    if (!isAdmin || !rawText) return;
    const matrix = parseExcelTsv(rawText);
    if (!matrix.length) return;

    const isSingleVal = matrix.length === 1 && matrix[0].length === 1;
    const useFillRange = Boolean(isSingleVal && normRange && normRange.count > 1);
    const startR = useFillRange && normRange ? normRange.r1 : anchorRow;
    const startC = useFillRange && normRange ? normRange.c1 : anchorCol;
    const endR =
      useFillRange && normRange
        ? normRange.r2
        : Math.min(filteredRecords.length - 1, anchorRow + matrix.length - 1);
    const maxCols = matrix.reduce((m, r) => Math.max(m, r.length), 0);
    const endC =
      useFillRange && normRange
        ? normRange.c2
        : Math.min(HOP2_TEXT_FIELDS.length - 1, anchorCol + maxCols - 1);

    let touched = 0;
    setDrafts((prev) => {
      const next = { ...prev };
      for (let rr = startR; rr <= endR; rr++) {
        const row = filteredRecords[rr];
        if (!row) continue;
        const updated: Hop2Draft = { ...(next[row.record_key] || rowToDraft(row)) };
        const srcRowVals = useFillRange ? matrix[0] : matrix[rr - startR] || [];
        for (let cc = startC; cc <= endC; cc++) {
          const val = useFillRange ? matrix[0][0] : srcRowVals[cc - startC];
          if (val !== undefined) {
            updated[HOP2_TEXT_FIELDS[cc]] = val;
            touched += 1;
          }
        }
        next[row.record_key] = updated;
      }
      return next;
    });
    setCellRange({ startRow: startR, startCol: startC, endRow: endR, endCol: endC });
    setActiveSuggest(null);
    setStatusMsg(`วางข้อมูลสำเร็จ ${touched} ช่อง — กด "บันทึกทั้งหมด" เพื่อบันทึกลงฐานข้อมูล`);
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isMultiSelected) return;
      const activeEl = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
      const isTextControl = activeEl?.tagName === "INPUT" || activeEl?.tagName === "TEXTAREA";
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        if (isTextControl && activeEl.selectionStart !== activeEl.selectionEnd) return;
        e.preventDefault();
        copySelectedRange();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (isTextControl) {
          if (activeEl.selectionStart === activeEl.selectionEnd && normRange && normRange.count > 1) {
            e.preventDefault();
            clearSelectedRange();
          }
          return;
        }
        e.preventDefault();
        clearSelectedRange();
      } else if (e.key === "Escape") {
        setCellRange(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isMultiSelected, normRange, copySelectedRange, clearSelectedRange]);

  function rememberSaved(updates: Array<Hop2Draft & { record_key: string }>) {
    setFieldHistory((prev) => {
      const next: Partial<Record<Hop2TextField, string[]>> = { ...prev };
      let changed = false;
      for (const f of HOP2_TEXT_FIELDS) {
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
        if (fieldChanged) next[f] = existing.slice(0, MAX_SUGGESTIONS);
      }
      if (changed) {
        try {
          window.localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
        } catch {
          // Ignore quota errors
        }
        return next;
      }
      return prev;
    });
  }

  async function saveAllChanges() {
    const dirtyKeys = Object.keys(drafts);
    if (!dirtyKeys.length) return;
    setSaving(true);
    setStatusMsg("กำลังบันทึกข้อมูลขอข้อมูลต่อ (Hop-2) ลงฐานข้อมูล...");
    try {
      const updates = dirtyKeys.map((record_key) => ({ record_key, ...drafts[record_key] }));
      const res = await fetch("/api/intelligence/isp-replies/hop2", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ updates }),
      });
      const body = await res.json();
      if (!res.ok) {
        setStatusMsg(`บันทึกไม่สำเร็จ: ${body.error || res.status}`);
        return;
      }
      rememberSaved(updates);
      setDrafts({});
      setSelectedKeys([]);
      setStatusMsg(`บันทึกข้อมูลขอต่อ (Hop-2) สำเร็จ ${fmt(body.updated)} แถวเรียบร้อยแล้ว`);
      await loadData();
      onSaved?.();
    } catch {
      setStatusMsg("บันทึกไม่สำเร็จ: ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้");
    } finally {
      setSaving(false);
    }
  }

  function applyBulkToSelected() {
    if (!selectedKeys.length) return;
    setDrafts((prev) => {
      const next = { ...prev };
      for (const row of filteredRecords) {
        if (!selectedKeys.includes(row.record_key)) continue;
        const updated: Hop2Draft = { ...(next[row.record_key] || rowToDraft(row)) };
        if (bulkStatus) updated[bulkStatus] = true;
        if (bulkLetter.trim()) updated.hop2_letter_number = bulkLetter.trim();
        if (bulkResult.trim()) updated.hop2_result = bulkResult.trim();
        next[row.record_key] = updated;
      }
      return next;
    });
    setStatusMsg(`กำหนดค่าแล้ว ${selectedKeys.length} แถว — กด "บันทึกทั้งหมด" เพื่อเซฟ`);
  }

  function copyVisibleAsTsv() {
    const headers = [
      "Access IP (Hop-2)", "Access Port", "Access วันเวลา UTC+7", "ISP ปลายทาง (Hop-2)", "ประเทศ (Hop-2)",
      "ISP ต้นทาง (Hop-1)", "IP ต้นทาง", "ผู้เช่าช่วง (Hop-1)", "Case ID", "หมายเดิม",
      "ขอต่อไม่ได้", "ขอต่อแล้ว", "ตอบกลับแล้ว", "ได้รับแล้ว", "ไม่ได้ข้อมูล", "ไม่ต้องขอต่อ",
      "เลขหนังสือขอต่อ", "ผลลัพธ์/หมายเหตุ (Hop-2)",
      "User ID (Hop-2)", "ชื่อผู้จดทะเบียน (Hop-2)", "ประเทศ (Hop-2)", "ที่อยู่ (Hop-2)",
      "อีเมล (Hop-2)", "เบอร์โทร (Hop-2)", "การชำระเงิน (Hop-2)", "เลขบัญชี (Hop-2)"
    ];
    const lines = [headers.join("\t")];
    for (const r of filteredRecords) {
      const d = getRowDraft(r);
      lines.push(
        [
          r.access_ip, r.access_remote_port, r.access_datetime_local, r.access_isp || r.access_network, r.access_ip_country,
          r.source_isp, r.source_ip, r.source_entity_name, r.tpo_code || r.inst_id, r.source_letter_number,
          d.hop2_unavailable ? "1" : "0", d.hop2_requested ? "1" : "0", d.hop2_replied ? "1" : "0", d.hop2_received ? "1" : "0", d.hop2_no_data_received ? "1" : "0", d.hop2_no_request_needed ? "1" : "0",
          d.hop2_letter_number, d.hop2_result,
          d.hop2_entity_user_id, d.hop2_entity_name, d.hop2_entity_country, d.hop2_entity_address,
          d.hop2_entity_email, d.hop2_entity_phone, d.hop2_entity_payment, d.hop2_entity_account_no,
        ]
          .map((v) => formatTsvCell(String(v ?? "")))
          .join("\t")
      );
    }
    navigator.clipboard.writeText(lines.join("\n"));
    setStatusMsg(`คัดลอก ${filteredRecords.length} แถวแล้ว — กด Ctrl+V วางลง Excel / Google Sheets ได้ทันที`);
  }

  function exportCsv() {
    const headers = [
      "Access IP (Hop-2)", "Access Port", "Access วันเวลา UTC+7", "ISP ปลายทาง (Hop-2)", "ประเทศ (Hop-2)",
      "ISP ต้นทาง (Hop-1)", "IP ต้นทาง", "ผู้เช่าช่วง (Hop-1)", "Case ID", "หมายเดิม",
      "ขอต่อไม่ได้", "ขอต่อแล้ว", "ตอบกลับแล้ว", "ได้รับแล้ว", "ไม่ได้ข้อมูล", "ไม่ต้องขอต่อ",
      "เลขหนังสือขอต่อ", "ผลลัพธ์/หมายเหตุ (Hop-2)",
      "User ID (Hop-2)", "ชื่อผู้จดทะเบียน (Hop-2)", "ประเทศ (Hop-2)", "ที่อยู่ (Hop-2)",
      "อีเมล (Hop-2)", "เบอร์โทร (Hop-2)", "การชำระเงิน (Hop-2)", "เลขบัญชี (Hop-2)"
    ];
    const rows = [headers.map(csvCell).join(",")];
    for (const r of filteredRecords) {
      const d = getRowDraft(r);
      rows.push(
        [
          r.access_ip, r.access_remote_port, r.access_datetime_local, r.access_isp || r.access_network, r.access_ip_country,
          r.source_isp, r.source_ip, r.source_entity_name, r.tpo_code || r.inst_id, r.source_letter_number,
          d.hop2_unavailable ? "ใช่" : "", d.hop2_requested ? "ใช่" : "", d.hop2_replied ? "ใช่" : "", d.hop2_received ? "ใช่" : "", d.hop2_no_data_received ? "ใช่" : "", d.hop2_no_request_needed ? "ใช่" : "",
          d.hop2_letter_number, d.hop2_result,
          d.hop2_entity_user_id, d.hop2_entity_name, d.hop2_entity_country, d.hop2_entity_address,
          d.hop2_entity_email, d.hop2_entity_phone, d.hop2_entity_payment, d.hop2_entity_account_no,
        ]
          .map(csvCell)
          .join(",")
      );
    }
    const blob = new Blob(["\uFEFF" + rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Hop2_FollowUp_Excel_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function renderEditableCell(
    row: Hop2TrackingRow,
    rowIdx: number,
    field: Hop2TextField,
    value: string,
    placeholder: string,
    inputCls: string,
    tdCls: string
  ) {
    const colIdx = HOP2_TEXT_FIELDS.indexOf(field);
    const inSel = Boolean(
      normRange &&
        rowIdx >= normRange.r1 &&
        rowIdx <= normRange.r2 &&
        colIdx >= normRange.c1 &&
        colIdx <= normRange.c2
    );
    const inFill = Boolean(
      isDraggingFill &&
        normRange &&
        fillEndRow !== null &&
        colIdx >= normRange.c1 &&
        colIdx <= normRange.c2 &&
        ((fillEndRow > normRange.r2 && rowIdx > normRange.r2 && rowIdx <= fillEndRow) ||
          (fillEndRow < normRange.r1 && rowIdx < normRange.r1 && rowIdx >= fillEndRow))
    );
    const isBottomRight = Boolean(
      isAdmin && normRange && rowIdx === normRange.r2 && colIdx === normRange.c2
    );
    const selCls = inFill
      ? "bg-emerald-500/15 ring-1 ring-inset ring-emerald-400"
      : inSel
      ? isMultiSelected
        ? "bg-[#ffd000]/15 ring-1 ring-inset ring-[#ffd000]/80"
        : "ring-1 ring-inset ring-[#ffd000]/70"
      : "";

    return (
      <td
        className={`relative align-top ${tdCls} ${selCls} select-none`}
        onMouseEnter={() => {
          if (isDraggingFill) setFillEndRow(rowIdx);
          else if (isDraggingSelect) setCellRange((prev) => (prev ? { ...prev, endRow: rowIdx, endCol: colIdx } : null));
        }}
      >
        <textarea
          rows={computeTextareaRows(value)}
          autoComplete="off"
          disabled={!isAdmin}
          value={value}
          onMouseDown={(e) => {
            if (e.button !== 0) return;
            if (e.shiftKey && cellRange) {
              e.preventDefault();
              setCellRange({ ...cellRange, endRow: rowIdx, endCol: colIdx });
              return;
            }
            setCellRange({ startRow: rowIdx, startCol: colIdx, endRow: rowIdx, endCol: colIdx });
            setIsDraggingSelect(true);
          }}
          onMouseEnter={() => {
            if (isDraggingFill) setFillEndRow(rowIdx);
            else if (isDraggingSelect) setCellRange((prev) => (prev ? { ...prev, endRow: rowIdx, endCol: colIdx } : null));
          }}
          onChange={(e) => {
            const val = e.target.value;
            updateCell(row, field, val);
            if (!val.trim()) {
              setActiveSuggest(null);
            } else {
              const r = e.currentTarget.getBoundingClientRect();
              const width = Math.max(r.width, 200);
              const maxLeft = typeof window !== "undefined" ? Math.max(8, window.innerWidth - width - 12) : r.left;
              setActiveSuggest({
                row,
                field,
                query: val,
                rect: { top: r.bottom + 2, left: Math.min(r.left, maxLeft), width },
              });
            }
          }}
          onPaste={(e) => {
            if (!isAdmin) return;
            const clip = e.clipboardData?.getData("text/plain") ?? "";
            if (shouldHandleAsMatrixPaste(clip, Boolean(normRange && normRange.count > 1))) {
              e.preventDefault();
              pasteTsvAt(clip, normRange ? normRange.r1 : rowIdx, normRange ? normRange.c1 : colIdx);
            }
            // Otherwise let native textarea paste keep multi-line text inside this single cell
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setActiveSuggest(null);
            } else if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              setActiveSuggest(null);
              e.currentTarget.blur();
            }
          }}
          onBlur={() => setActiveSuggest(null)}
          placeholder={placeholder}
          className={`${inputCls} block resize-y leading-snug min-h-[28px] whitespace-pre-wrap break-words`}
        />
        {isBottomRight && (
          <div
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDraggingFill(true);
              setFillEndRow(rowIdx);
            }}
            title="ลากลงหรือขึ้นเพื่อคัดลอกเติมค่าลงแถวอื่นอัตโนมัติ (เหมือน Excel)"
            className="absolute -bottom-[3px] -right-[3px] w-2.5 h-2.5 bg-[#ffd000] border border-[#05112b] cursor-crosshair z-20 rounded-[1px]"
          />
        )}
      </td>
    );
  }

  const dirtyCount = Object.keys(drafts).length;

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/50 text-[#ffd000] font-bold flex items-center gap-1.5">
            <Table2 className="w-3.5 h-3.5" />
            ตารางขอข้อมูลต่ออีกทอด (Hop-2 Excel · {fmt(filteredRecords.length)} รายการ)
          </span>
          {normRange && normRange.count > 1 && (
            <span className="px-2 py-1 rounded-lg bg-sky-950/80 border border-sky-400/60 text-sky-200 font-semibold flex items-center gap-1.5">
              เลือกอยู่ <strong className="font-mono text-[#ffd000]">{normRange.rows}×{normRange.cols}</strong>
              <button
                type="button"
                onClick={copySelectedRange}
                className="px-1.5 py-0.5 rounded bg-sky-700 hover:bg-sky-600 text-white text-[10px]"
              >
                Ctrl+C
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={clearSelectedRange}
                  className="px-1.5 py-0.5 rounded bg-rose-700 hover:bg-rose-600 text-white text-[10px]"
                >
                  ล้างค่า
                </button>
              )}
            </span>
          )}
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="px-2.5 py-1.5 rounded-lg bg-[#05112b] hover:bg-[#10285e] border border-[#244894] text-blue-100 flex items-center gap-1"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> โหลดใหม่
          </button>
          <button
            type="button"
            onClick={copyVisibleAsTsv}
            className="px-2.5 py-1.5 rounded-lg bg-[#10285e] hover:bg-[#1a3a82] border border-[#244894] text-blue-100 flex items-center gap-1"
          >
            <Copy className="w-3.5 h-3.5" /> คัดลอก TSV
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="px-2.5 py-1.5 rounded-lg bg-[#10285e] hover:bg-[#1a3a82] border border-[#244894] text-blue-100 flex items-center gap-1"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {dirtyCount > 0 && (
            <button
              type="button"
              onClick={() => setDrafts({})}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" /> ยกเลิกที่แก้ ({dirtyCount})
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              disabled={!dirtyCount || saving}
              onClick={saveAllChanges}
              className="px-3.5 py-1.5 rounded-lg bg-[#ffd000] hover:bg-[#eab308] text-[#05112b] font-extrabold flex items-center gap-1.5 shadow disabled:opacity-40"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? "กำลังบันทึก..." : `บันทึกทั้งหมด (${dirtyCount} แถว)`}
            </button>
          )}
        </div>
      </div>

      {/* Filter & Bulk Row */}
      <div className="rounded-xl bg-[#071638] border border-[#1d3a78] p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-blue-300 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหา Access IP, ISP ปลายทาง, ชื่อผู้จดทะเบียน, เลขหนังสือ..."
              className="pl-8 pr-3 py-1 rounded-lg bg-[#05112b] border border-[#244894] text-white text-xs w-64 focus:border-[#ffd000] focus:outline-none"
            />
          </div>
          {(
            [
              { id: "all", label: "ทั้งหมด" },
              { id: "thai", label: "IP ไทย (ขอต่อได้)" },
              { id: "pending", label: "ยังไม่ขอต่อ" },
              { id: "requested", label: "ขอต่อแล้ว/รอผล" },
              { id: "received", label: "ได้รับข้อมูลแล้ว" },
              { id: "no_data", label: "ไม่ได้ข้อมูล" },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilterMode(f.id)}
              className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold ${
                filterMode === f.id
                  ? "bg-[#ffd000] border-[#ffd000] text-[#05112b]"
                  : "bg-[#05112b] border-[#244894] text-blue-200 hover:border-[#ffd000]"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {isAdmin && selectedKeys.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 bg-[#0a1d45] border border-[#ffd000]/40 rounded-lg px-2.5 py-1">
            <span className="text-[#ffd000] font-bold">เลือก {selectedKeys.length} แถว:</span>
            <select
              value={bulkStatus}
              onChange={(e) => setBulkStatus(e.target.value as "" | Hop2BoolField)}
              className="bg-[#05112b] border border-[#244894] rounded px-2 py-0.5 text-white text-xs"
            >
              <option value="">-- ตั้งสถานะ --</option>
              <option value="hop2_requested">ขอต่อแล้ว</option>
              <option value="hop2_replied">ตอบกลับแล้ว</option>
              <option value="hop2_received">ได้รับข้อมูลแล้ว</option>
              <option value="hop2_no_data_received">ไม่ได้ข้อมูล</option>
              <option value="hop2_unavailable">ขอต่อไม่ได้</option>
              <option value="hop2_no_request_needed">ไม่ต้องขอต่อ</option>
            </select>
            <input
              type="text"
              value={bulkLetter}
              onChange={(e) => setBulkLetter(e.target.value)}
              placeholder="เลขหนังสือขอต่อ..."
              className="bg-[#05112b] border border-[#244894] rounded px-2 py-0.5 text-white font-mono text-xs w-36"
            />
            <input
              type="text"
              value={bulkResult}
              onChange={(e) => setBulkResult(e.target.value)}
              placeholder="หมายเหตุ..."
              className="bg-[#05112b] border border-[#244894] rounded px-2 py-0.5 text-white text-xs w-36"
            />
            <button
              type="button"
              onClick={applyBulkToSelected}
              className="px-2.5 py-0.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white font-bold flex items-center gap-1"
            >
              <CheckSquare className="w-3 h-3" /> ใส่ค่า
            </button>
          </div>
        )}
      </div>

      {statusMsg && (
        <div className="rounded-lg bg-emerald-950/50 border border-emerald-500/40 px-3 py-2 text-xs text-emerald-200">
          {statusMsg}
        </div>
      )}
      {error && (
        <div className="rounded-lg bg-rose-950/60 border border-rose-500/50 px-3 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Excel Table */}
      <div className="rounded-xl bg-[#0a1d45] border border-[#1d3a78] overflow-hidden">
        <div className="overflow-x-auto max-h-[68vh]">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="sticky top-0 z-30 bg-[#05112b] text-blue-200 text-[11px] shadow">
              <tr className="border-b border-[#1d3a78]">
                {isAdmin && (
                  <th className="sticky left-0 z-40 bg-[#05112b] px-2 py-2.5 border-r border-[#1a346e] text-center min-w-[38px] w-[38px]">
                    <input
                      type="checkbox"
                      checked={filteredRecords.length > 0 && selectedKeys.length === filteredRecords.length}
                      onChange={() =>
                        setSelectedKeys(
                          selectedKeys.length === filteredRecords.length
                            ? []
                            : filteredRecords.map((r) => r.record_key)
                        )
                      }
                      className="accent-[#ffd000] w-3.5 h-3.5 cursor-pointer"
                    />
                  </th>
                )}
                <th className={`sticky ${isAdmin ? "left-[38px]" : "left-0"} z-40 bg-[#05112b] px-2.5 py-2.5 border-r border-[#1a346e] text-[#ffd000] min-w-[140px] w-[140px]`}>
                  Access IP (Hop-2)
                </th>
                <th className={`sticky ${isAdmin ? "left-[178px]" : "left-[140px]"} z-40 bg-[#05112b] px-2 py-2.5 border-r border-[#1a346e] text-center min-w-[66px] w-[66px]`}>
                  Port
                </th>
                <th className={`sticky ${isAdmin ? "left-[244px]" : "left-[206px]"} z-40 bg-[#05112b] px-2.5 py-2.5 border-r-2 border-r-[#ffd000]/60 min-w-[148px] w-[148px]`}>
                  วันเวลา (UTC+7)
                </th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] min-w-[155px]">ISP ปลายทาง / ประเทศ</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] min-w-[155px]">ISP ต้นทาง / IP (Hop-1)</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] min-w-[180px]">ผู้เช่าช่วง (Hop-1)</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] min-w-[120px]">Case ID</th>
                {/* 6 Status Checkboxes */}
                <th className="px-2 py-2.5 border-r border-[#1a346e] text-center text-rose-300">ขอต่อไม่ได้</th>
                <th className="px-2 py-2.5 border-r border-[#1a346e] text-center text-[#ffd000]">ขอต่อแล้ว</th>
                <th className="px-2 py-2.5 border-r border-[#1a346e] text-center text-sky-300">ตอบกลับแล้ว</th>
                <th className="px-2 py-2.5 border-r border-[#1a346e] text-center text-emerald-300">ได้รับแล้ว</th>
                <th className="px-2 py-2.5 border-r border-[#1a346e] text-center text-orange-300">ไม่ได้ข้อมูล</th>
                <th className="px-2 py-2.5 border-r border-[#1a346e] text-center text-teal-300">ไม่ต้องขอต่อ</th>
                {/* 10 Editable Excel Text Columns */}
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] bg-amber-950/35 text-amber-200 min-w-[190px]">เลขหนังสือขอต่อ</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] bg-amber-950/35 text-amber-200 min-w-[260px]">ผลลัพธ์ / หมายเหตุ (Hop-2)</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] bg-emerald-950/40 text-emerald-200 min-w-[190px]">User ID / เลขบัตร (ขั้นที่ 2)</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] bg-emerald-950/40 text-emerald-200 min-w-[240px]">ชื่อผู้จดทะเบียน (ขั้นที่ 2)</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] bg-emerald-950/40 text-emerald-200 min-w-[140px]">ประเทศ (ขั้นที่ 2)</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] bg-emerald-950/40 text-emerald-200 min-w-[320px]">ที่อยู่ (ขั้นที่ 2)</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] bg-emerald-950/40 text-emerald-200 min-w-[230px]">อีเมล (ขั้นที่ 2)</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] bg-emerald-950/40 text-emerald-200 min-w-[190px]">เบอร์โทร (ขั้นที่ 2)</th>
                <th className="px-2.5 py-2.5 border-r border-[#1a346e] bg-emerald-950/40 text-emerald-200 min-w-[220px]">การชำระเงิน (ขั้นที่ 2)</th>
                <th className="px-2.5 py-2.5 bg-emerald-950/40 text-emerald-200 min-w-[220px]">เลขที่บัญชี (ขั้นที่ 2)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#163066]">
              {loading ? (
                <tr>
                  <td colSpan={isAdmin ? 24 : 23} className="py-10 text-center text-blue-200">
                    กำลังโหลดรายการ Access IP ขั้นที่ 2...
                  </td>
                </tr>
              ) : filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 24 : 23} className="py-10 text-center text-blue-300">
                    ไม่พบรายการ Access IP ขั้นที่ 2 ตามเงื่อนไขที่กรอง (กรอก Access IP ในแท็บจัดการแบบ Excel ก่อน รายการจะมาแสดงที่นี่อัตโนมัติ)
                  </td>
                </tr>
              ) : (
                filteredRecords.map((row, idx) => {
                  const d = getRowDraft(row);
                  const isDirty = Boolean(drafts[row.record_key]);
                  const isSelected = selectedKeys.includes(row.record_key);
                  const stickyBg = isDirty
                    ? "bg-[#24210f]"
                    : isSelected
                    ? "bg-[#15316e]"
                    : row.is_thai_hop2
                    ? "bg-[#1c1b10]"
                    : idx % 2 === 0
                    ? "bg-[#0a1d45]"
                    : "bg-[#081738]";
                  const rowBg = isDirty
                    ? "bg-[#ffd000]/10 hover:bg-[#122b63]/80"
                    : isSelected
                    ? "bg-[#1a3a82]/50 hover:bg-[#122b63]/80"
                    : row.is_thai_hop2
                    ? "bg-amber-950/15 hover:bg-amber-950/30"
                    : idx % 2 === 0
                    ? "bg-[#0a1d45] hover:bg-[#122b63]/80"
                    : "bg-[#081738] hover:bg-[#122b63]/80";

                  return (
                    <tr key={row.record_key} className={`${rowBg} transition-colors`}>
                      {isAdmin && (
                        <td className={`sticky left-0 z-10 ${stickyBg} px-2 py-1.5 border-r border-[#163066] text-center min-w-[38px] w-[38px]`}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() =>
                              setSelectedKeys((prev) =>
                                prev.includes(row.record_key)
                                  ? prev.filter((k) => k !== row.record_key)
                                  : [...prev, row.record_key]
                              )
                            }
                            className="accent-[#ffd000] w-3.5 h-3.5 cursor-pointer"
                          />
                        </td>
                      )}
                      <td
                        className={`sticky ${isAdmin ? "left-[38px]" : "left-0"} z-10 ${stickyBg} px-2.5 py-1.5 border-r border-[#163066] font-mono text-[#ffd000] font-bold min-w-[140px] w-[140px] truncate`}
                        title={row.access_ip}
                      >
                        {row.access_ip}
                      </td>
                      <td className={`sticky ${isAdmin ? "left-[178px]" : "left-[140px]"} z-10 ${stickyBg} px-2 py-1.5 border-r border-[#163066] font-mono text-blue-200 text-center min-w-[66px] w-[66px]`}>
                        {row.access_remote_port || "—"}
                      </td>
                      <td className={`sticky ${isAdmin ? "left-[244px]" : "left-[206px]"} z-10 ${stickyBg} px-2.5 py-1.5 border-r-2 border-r-[#ffd000]/60 font-mono text-emerald-300 min-w-[148px] w-[148px]`}>
                        {row.access_datetime_local ? formatDateTimeDMY(row.access_datetime_local) : "—"}
                      </td>
                      <td className="px-2.5 py-1.5 border-r border-[#163066] max-w-[180px] truncate" title={`${row.access_isp || row.access_network} (${row.access_ip_country})`}>
                        <div className="text-white font-medium truncate">
                          {row.access_isp || row.access_network || "—"}
                        </div>
                        <div className="text-[10px] text-sky-300 flex items-center gap-1">
                          <span>{row.access_ip_country || "ไม่ระบุประเทศ"}</span>
                          {row.is_thai_hop2 && (
                            <span className="px-1 rounded bg-amber-500/25 text-amber-200 font-bold">ไทย</span>
                          )}
                        </div>
                      </td>
                      <td className="px-2.5 py-1.5 border-r border-[#163066] max-w-[170px] truncate">
                        <div className="text-slate-200 truncate">{row.source_isp}</div>
                        <div className="font-mono text-[10px] text-violet-300">{row.source_ip}</div>
                      </td>
                      <td className="px-2.5 py-1.5 border-r border-[#163066] max-w-[190px] truncate text-emerald-200" title={row.source_entity_name}>
                        {row.source_entity_name || "—"}
                      </td>
                      <td className="px-2.5 py-1.5 border-r border-[#163066] font-mono">
                        {row.tpo_code || row.inst_id ? (
                          <CaseIdLinks value={row.tpo_code || row.inst_id} onOpen={onOpenCaseDossier} />
                        ) : (
                          "—"
                        )}
                      </td>

                      {(
                        [
                          "hop2_unavailable",
                          "hop2_requested",
                          "hop2_replied",
                          "hop2_received",
                          "hop2_no_data_received",
                          "hop2_no_request_needed",
                        ] as const
                      ).map((field) => (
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

                      {renderEditableCell(row, idx, "hop2_letter_number", d.hop2_letter_number, "ตช 0026...", "w-full bg-[#05112b] border border-transparent focus:border-[#ffd000] rounded px-2 py-1 text-white font-mono text-xs focus:outline-none disabled:opacity-60", "px-1.5 py-1 border-r border-[#163066]")}
                      {renderEditableCell(row, idx, "hop2_result", d.hop2_result, "หมายเหตุ...", "w-full bg-[#05112b] border border-transparent focus:border-[#ffd000] rounded px-2 py-1 text-white text-xs focus:outline-none disabled:opacity-60", "px-1.5 py-1 border-r border-[#163066]")}
                      {renderEditableCell(row, idx, "hop2_entity_user_id", d.hop2_entity_user_id, "User ID / เลขบัตร...", "w-full bg-[#05112b] border border-transparent focus:border-emerald-400 rounded px-2 py-1 text-white font-mono text-xs focus:outline-none disabled:opacity-60", "px-1.5 py-1 border-r border-[#163066]")}
                      {renderEditableCell(row, idx, "hop2_entity_name", d.hop2_entity_name, "ชื่อ-สกุล / บริษัท...", "w-full bg-[#05112b] border border-transparent focus:border-emerald-400 rounded px-2 py-1 text-white text-xs focus:outline-none disabled:opacity-60", "px-1.5 py-1 border-r border-[#163066]")}
                      {renderEditableCell(row, idx, "hop2_entity_country", d.hop2_entity_country, "ประเทศ...", "w-full bg-[#05112b] border border-transparent focus:border-emerald-400 rounded px-2 py-1 text-white text-xs focus:outline-none disabled:opacity-60", "px-1.5 py-1 border-r border-[#163066]")}
                      {renderEditableCell(row, idx, "hop2_entity_address", d.hop2_entity_address, "ที่อยู่...", "w-full bg-[#05112b] border border-transparent focus:border-emerald-400 rounded px-2 py-1 text-white text-xs focus:outline-none disabled:opacity-60", "px-1.5 py-1 border-r border-[#163066]")}
                      {renderEditableCell(row, idx, "hop2_entity_email", d.hop2_entity_email, "email@domain...", "w-full bg-[#05112b] border border-transparent focus:border-emerald-400 rounded px-2 py-1 text-white font-mono text-xs focus:outline-none disabled:opacity-60", "px-1.5 py-1 border-r border-[#163066]")}
                      {renderEditableCell(row, idx, "hop2_entity_phone", d.hop2_entity_phone, "08x-xxx-xxxx", "w-full bg-[#05112b] border border-transparent focus:border-emerald-400 rounded px-2 py-1 text-white font-mono text-xs focus:outline-none disabled:opacity-60", "px-1.5 py-1 border-r border-[#163066]")}
                      {renderEditableCell(row, idx, "hop2_entity_payment", d.hop2_entity_payment, "ช่องทางชำระเงิน...", "w-full bg-[#05112b] border border-transparent focus:border-emerald-400 rounded px-2 py-1 text-white text-xs focus:outline-none disabled:opacity-60", "px-1.5 py-1 border-r border-[#163066]")}
                      {renderEditableCell(row, idx, "hop2_entity_account_no", d.hop2_entity_account_no, "เลขที่บัญชี...", "w-full bg-[#05112b] border border-transparent focus:border-emerald-400 rounded px-2 py-1 text-white font-mono text-xs focus:outline-none disabled:opacity-60", "px-1.5 py-1")}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Type-to-filter floating autocomplete dropdown */}
      {activeSuggest && activeSuggestItems.length > 0 && (
        <div
          className="fixed z-[110] rounded-lg bg-[#071638] border border-[#ffd000]/60 shadow-2xl overflow-hidden max-h-56 overflow-y-auto"
          style={{
            top: activeSuggest.rect.top,
            left: activeSuggest.rect.left,
            width: activeSuggest.rect.width,
          }}
        >
          {activeSuggestItems.map((val) => (
            <button
              key={val}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                updateCell(activeSuggest.row, activeSuggest.field, val);
                setActiveSuggest(null);
              }}
              className="w-full text-left px-2.5 py-1.5 text-xs text-slate-100 hover:bg-[#163477] hover:text-[#ffd000] border-b border-[#163066]/60 last:border-b-0 truncate"
              title={val}
            >
              {val}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
