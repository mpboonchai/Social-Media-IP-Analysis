import { NextRequest, NextResponse } from "next/server";
import type mysql from "mysql2/promise";
import { getPool } from "@/db";
import { getSessionUser } from "@/lib/auth";
import { hexToBuffer32 } from "@/lib/ip-utils";
import { invalidateEventsStatsCache } from "@/lib/events-cache";
import { ensureIpTrackingNoDataColumn } from "@/lib/db-ensure-columns";

interface BulkRowUpdate {
  record_key: string;
  unavailable?: boolean;
  requested?: boolean;
  replied?: boolean;
  received?: boolean;
  no_data_received?: boolean;
  no_ip_request_needed?: boolean;
  letter_number?: string;
  result?: string;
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
}

export async function PATCH(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (user.role !== "master_admin") return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const body = (await req.json()) as { updates?: BulkRowUpdate[] };
  const updates = Array.isArray(body.updates) ? body.updates.slice(0, 200) : [];
  if (!updates.length) {
    return NextResponse.json({ error: "no_updates" }, { status: 400 });
  }

  const pool = getPool();
  await ensureIpTrackingNoDataColumn(pool);
  const keyBufs = updates
    .map((u) => hexToBuffer32(u.record_key))
    .filter((b): b is Buffer => b !== null);

  if (!keyBufs.length) {
    return NextResponse.json({ error: "invalid_record_keys" }, { status: 400 });
  }

  const [evRows] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT id, LOWER(HEX(record_key)) AS rk FROM ip_events WHERE record_key IN (?)`,
    [keyBufs]
  );
  const idByKey = new Map<string, number>();
  for (const r of evRows) {
    idByKey.set(String(r.rk), Number(r.id));
  }

  const has = (obj: object, k: string) => Object.prototype.hasOwnProperty.call(obj, k);

  const boolCols = ["unavailable", "requested", "replied", "received", "no_data_received", "no_ip_request_needed"] as const;
  const strCols: Array<[string, number]> = [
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

  // Group rows by the exact set of provided columns so INSERT never sends NULL to NOT NULL columns
  // and ON DUPLICATE KEY UPDATE never overwrites omitted columns.
  const groups = new Map<
    string,
    { cols: string[]; updateClauses: string[]; rows: Array<Array<string | number | null>> }
  >();

  let updatedCount = 0;
  for (const u of updates) {
    const evId = idByKey.get(u.record_key.toLowerCase());
    if (!evId) continue;
    const raw = u as unknown as Record<string, unknown>;

    const cols: string[] = ["ip_event_id"];
    const vals: Array<string | number | null> = [evId];
    const updateClauses: string[] = [];

    for (const f of boolCols) {
      if (has(raw, f)) {
        cols.push(f);
        vals.push(u[f] ? 1 : 0);
        updateClauses.push(`${f} = VALUES(${f})`);
      }
    }
    for (const [f, maxLen] of strCols) {
      if (has(raw, f)) {
        cols.push(f);
        vals.push(String(raw[f] ?? "").slice(0, maxLen));
        updateClauses.push(`${f} = VALUES(${f})`);
      }
    }
    if (has(raw, "result")) {
      cols.push("result");
      vals.push(u.result ? String(u.result) : null);
      updateClauses.push(`result = VALUES(result)`);
    }

    if (!updateClauses.length) continue;

    cols.push("updated_by");
    vals.push(user.username);
    updateClauses.push("updated_by = VALUES(updated_by)");

    const sig = cols.join(",");
    let grp = groups.get(sig);
    if (!grp) {
      grp = { cols, updateClauses, rows: [] };
      groups.set(sig, grp);
    }
    grp.rows.push(vals);
    updatedCount += 1;
  }

  for (const grp of groups.values()) {
    await pool.query(
      `INSERT INTO ip_request_tracking (${grp.cols.join(", ")})
       VALUES ?
       ON DUPLICATE KEY UPDATE ${grp.updateClauses.join(", ")}`,
      [grp.rows]
    );
  }

  if (updatedCount > 0) {
    invalidateEventsStatsCache();
  }
  return NextResponse.json({ ok: true, updated: updatedCount });
}
