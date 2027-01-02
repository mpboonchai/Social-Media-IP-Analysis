/**
 * RFC-4180 compliant TSV utilities for Excel / Google Sheets copy-paste
 * with full support for multi-line cells (Shift+Enter / quoted newlines).
 */

/**
 * Escape a single cell value for TSV clipboard output so Excel/Sheets
 * preserves newlines inside a single cell.
 */
export function formatTsvCell(raw: string): string {
  const s = String(raw ?? "");
  if (s.includes("\t") || s.includes("\n") || s.includes("\r") || s.includes('"')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Parse TSV text (including Excel/Google Sheets quoted multi-line cells)
 * into a 2D matrix of strings.
 */
export function parseExcelTsv(rawText: string): string[][] {
  const text = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell.length === 0) {
      inQuotes = true;
    } else if (ch === "\t") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }

  // Push final cell/row unless it's a trailing empty line after a final newline
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows;
}

/**
 * Decide whether a paste event inside a table cell should be handled as
 * a multi-cell TSV matrix paste vs. keeping multi-line text inside the single focused cell.
 */
export function shouldHandleAsMatrixPaste(rawText: string, hasMultiCellSelection: boolean): boolean {
  if (hasMultiCellSelection) return true;
  if (rawText.includes("\t")) return true;
  // Single quoted multi-line cell copied directly from Excel/Google Sheets:
  // e.g. `"line1\nline2"\r\n` -> parseExcelTsv cleanly unquotes it into 1x1 cell
  const trimmed = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.includes("\n")) {
    const parsed = parseExcelTsv(rawText);
    if (parsed.length === 1 && parsed[0].length === 1) return true;
  }
  return false;
}

/**
 * Compute comfortable visible textarea row count (1..6) for a cell value.
 */
export function computeTextareaRows(value: string): number {
  if (!value) return 1;
  const lineCount = value.split("\n").length;
  return Math.min(6, Math.max(1, lineCount));
}
