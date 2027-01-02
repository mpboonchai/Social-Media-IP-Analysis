import type { Pool } from "mysql2/promise";

let ensuredIpTrackingNoDataCol = false;

/**
 * Safely ensure `no_data_received` exists on `ip_request_tracking` (idempotent on TiDB/MySQL).
 * Runs at most once per warm server instance.
 */
export async function ensureIpTrackingNoDataColumn(pool: Pool): Promise<void> {
  if (ensuredIpTrackingNoDataCol) return;
  try {
    await pool.query(
      `ALTER TABLE ip_request_tracking
       ADD COLUMN no_data_received TINYINT(1) NOT NULL DEFAULT 0 AFTER received`
    );
  } catch (err: unknown) {
    const e = err as { errno?: number; code?: string; message?: string };
    const isDup =
      e?.errno === 1060 ||
      e?.code === "ER_DUP_FIELDNAME" ||
      String(e?.message || "").toLowerCase().includes("duplicate column");
    if (!isDup) throw err;
  }
  ensuredIpTrackingNoDataCol = true;
}
