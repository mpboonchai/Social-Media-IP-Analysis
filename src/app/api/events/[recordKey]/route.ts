import { NextRequest, NextResponse } from "next/server";
import type mysql from "mysql2/promise";
import { getPool } from "@/db";
import { getSessionUser } from "@/lib/auth";
import { hexToBuffer32 } from "@/lib/ip-utils";
import { invalidateEventsStatsCache } from "@/lib/events-cache";
import { ensureIpTrackingNoDataColumn } from "@/lib/db-ensure-columns";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ recordKey: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (user.role !== "master_admin") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const { recordKey } = await context.params;
  const keyBuf = hexToBuffer32(recordKey);
  if (!keyBuf) return NextResponse.json({ error: "invalid_record_key" }, { status: 400 });

  const body = (await req.json()) as Record<string, unknown>;
  const pool = getPool();
  await ensureIpTrackingNoDataColumn(pool);

  const [rows] = await pool.execute<mysql.RowDataPacket[]>(
    `SELECT id FROM ip_events WHERE record_key = ? LIMIT 1`,
    [keyBuf]
  );
  if (!rows.length) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const eventId = Number(rows[0].id);
  const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);

  const insertCols: string[] = ["ip_event_id"];
  const insertVals: (string | number | null)[] = [eventId];
  const updateClauses: string[] = [];

  const boolFields = ["unavailable", "requested", "replied", "received", "no_data_received", "no_ip_request_needed"] as const;
  for (const f of boolFields) {
    if (has(f)) {
      insertCols.push(f);
      insertVals.push(body[f] ? 1 : 0);
      updateClauses.push(`${f} = VALUES(${f})`);
    }
  }

  const strFields: Array<[string, number]> = [
    ["letter_number", 100],
    ["entity_user_id", 250],
    ["entity_name", 500],
    ["entity_country", 250],
    ["entity_address", 2000],
    ["entity_email", 500],
    ["entity_phone", 250],
    ["entity_payment", 1000],
    ["entity_account_no", 500],
    ["access_service", 100],
    ["access_datetime_local", 50],
    ["access_ip", 45],
    ["access_remote_port", 20],
    ["access_ip_country", 100],
    ["access_network", 255],
    ["access_isp", 255],
  ];
  for (const [f, maxLen] of strFields) {
    if (has(f)) {
      insertCols.push(f);
      insertVals.push(String(body[f] ?? "").slice(0, maxLen));
      updateClauses.push(`${f} = VALUES(${f})`);
    }
  }

  if (has("result")) {
    insertCols.push("result");
    insertVals.push(body.result ? String(body.result) : null);
    updateClauses.push(`result = VALUES(result)`);
  }

  if (!updateClauses.length) {
    return NextResponse.json({ error: "no_changes" }, { status: 400 });
  }

  insertCols.push("updated_by");
  insertVals.push(user.username);
  updateClauses.push("updated_by = VALUES(updated_by)");

  const placeholders = insertCols.map(() => "?").join(", ");
  await pool.execute(
    `INSERT INTO ip_request_tracking (${insertCols.join(", ")})
     VALUES (${placeholders})
     ON DUPLICATE KEY UPDATE ${updateClauses.join(", ")}`,
    insertVals
  );

  invalidateEventsStatsCache();
  return NextResponse.json({ ok: true });
}
