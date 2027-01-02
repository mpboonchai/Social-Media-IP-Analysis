import { NextRequest, NextResponse } from "next/server";
import type mysql from "mysql2/promise";
import { getPool } from "@/db";
import { getSessionUser } from "@/lib/auth";
import { hexToBuffer32 } from "@/lib/ip-utils";
import { normalizeIspName } from "@/lib/isp-normalize";

export const dynamic = "force-dynamic";

export interface Hop2TrackingRow {
  record_key: string;
  platform: string;
  account: string;
  tpo_code: string;
  inst_id: string;
  source_isp: string;
  source_ip: string;
  source_port: number | null;
  source_local_time: string;
  source_letter_number: string;
  source_entity_name: string;
  access_service: string;
  access_datetime_local: string;
  access_ip: string;
  access_remote_port: string;
  access_ip_country: string;
  access_network: string;
  access_isp: string;
  is_thai_hop2: boolean;
  // Editable Hop-2 follow-up fields
  hop2_unavailable: number;
  hop2_requested: number;
  hop2_replied: number;
  hop2_received: number;
  hop2_no_data_received: number;
  hop2_no_request_needed: number;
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
  updated_by: string;
  updated_at: string;
}

const gHop2 = globalThis as unknown as { __hop2TableReadyV2?: boolean };

async function ensureHop2Table(pool: mysql.Pool): Promise<void> {
  if (gHop2.__hop2TableReadyV2) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS hop2_request_tracking (
      ip_event_id BIGINT UNSIGNED PRIMARY KEY,
      hop2_unavailable TINYINT(1) NOT NULL DEFAULT 0,
      hop2_requested TINYINT(1) NOT NULL DEFAULT 0,
      hop2_replied TINYINT(1) NOT NULL DEFAULT 0,
      hop2_received TINYINT(1) NOT NULL DEFAULT 0,
      hop2_no_data_received TINYINT(1) NOT NULL DEFAULT 0,
      hop2_no_request_needed TINYINT(1) NOT NULL DEFAULT 0,
      hop2_letter_number VARCHAR(100) NOT NULL DEFAULT '',
      hop2_result TEXT NULL,
      hop2_entity_user_id VARCHAR(250) NOT NULL DEFAULT '',
      hop2_entity_name VARCHAR(500) NOT NULL DEFAULT '',
      hop2_entity_country VARCHAR(250) NOT NULL DEFAULT '',
      hop2_entity_address VARCHAR(2000) NOT NULL DEFAULT '',
      hop2_entity_email VARCHAR(500) NOT NULL DEFAULT '',
      hop2_entity_phone VARCHAR(250) NOT NULL DEFAULT '',
      hop2_entity_payment VARCHAR(1000) NOT NULL DEFAULT '',
      hop2_entity_account_no VARCHAR(500) NOT NULL DEFAULT '',
      updated_by VARCHAR(64) NOT NULL DEFAULT '',
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_hop2_flags (hop2_requested, hop2_replied, hop2_received, hop2_unavailable),
      INDEX idx_hop2_letter (hop2_letter_number)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  try {
    await pool.query(
      `ALTER TABLE hop2_request_tracking
       ADD COLUMN hop2_no_data_received TINYINT(1) NOT NULL DEFAULT 0 AFTER hop2_received`
    );
  } catch (err: unknown) {
    const e = err as { errno?: number; code?: string; message?: string };
    const isDup =
      e?.errno === 1060 ||
      e?.code === "ER_DUP_FIELDNAME" ||
      String(e?.message || "").toLowerCase().includes("duplicate column");
    if (!isDup) throw err;
  }
  gHop2.__hop2TableReadyV2 = true;
}

function isThaiHop2Row(country: string, net: string, isp: string): boolean {
  const c = String(country || "").trim().toLowerCase();
  if (c === "th" || c === "tha" || c.includes("thailand") || c.includes("ไทย") || c.includes("กรุงเทพ")) {
    return true;
  }
  const combined = `${net || ""} ${isp || ""}`.toLowerCase();
  return /ais|awn|truemove|trueinternet|true\s*internet|truenet|dtac|trinet|3bb|tttbb|triple\s*t|\bnt\b|totnet|cat-bb|cat-idc|csloxinfo|\buih\b|symphony|\binet\b|readyidc|zcom|bangmod|nipa|proen|jastel/.test(
    combined
  );
}

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const pool = getPool();
  await ensureHop2Table(pool);

  const [rows] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT
       LOWER(HEX(e.record_key)) AS record_key,
       e.platform,
       sa.account_name AS account,
       COALESCE(e.tpo_code, '') AS tpo_code,
       COALESCE(e.inst_id, '') AS inst_id,
       INET6_NTOA(e.ip_bin) AS source_ip,
       e.port AS source_port,
       DATE_FORMAT(e.event_local, '%Y-%m-%d %H:%i:%s') AS source_local_time,
       COALESCE(r.network_name, '') AS network,
       COALESCE(r.owner_name, '') AS owner,
       COALESCE(t.letter_number, '') AS source_letter_number,
       COALESCE(t.entity_name, '') AS source_entity_name,
       COALESCE(t.access_service, '') AS access_service,
       COALESCE(t.access_datetime_local, '') AS access_datetime_local,
       COALESCE(t.access_ip, '') AS access_ip,
       COALESCE(t.access_remote_port, '') AS access_remote_port,
       COALESCE(t.access_ip_country, '') AS access_ip_country,
       COALESCE(t.access_network, '') AS access_network,
       COALESCE(t.access_isp, '') AS access_isp,
       COALESCE(h2.hop2_unavailable, 0) AS hop2_unavailable,
       COALESCE(h2.hop2_requested, 0) AS hop2_requested,
       COALESCE(h2.hop2_replied, 0) AS hop2_replied,
       COALESCE(h2.hop2_received, 0) AS hop2_received,
       COALESCE(h2.hop2_no_data_received, 0) AS hop2_no_data_received,
       COALESCE(h2.hop2_no_request_needed, 0) AS hop2_no_request_needed,
       COALESCE(h2.hop2_letter_number, '') AS hop2_letter_number,
       COALESCE(h2.hop2_result, '') AS hop2_result,
       COALESCE(h2.hop2_entity_user_id, '') AS hop2_entity_user_id,
       COALESCE(h2.hop2_entity_name, '') AS hop2_entity_name,
       COALESCE(h2.hop2_entity_country, '') AS hop2_entity_country,
       COALESCE(h2.hop2_entity_address, '') AS hop2_entity_address,
       COALESCE(h2.hop2_entity_email, '') AS hop2_entity_email,
       COALESCE(h2.hop2_entity_phone, '') AS hop2_entity_phone,
       COALESCE(h2.hop2_entity_payment, '') AS hop2_entity_payment,
       COALESCE(h2.hop2_entity_account_no, '') AS hop2_entity_account_no,
       COALESCE(h2.updated_by, '') AS updated_by,
       COALESCE(DATE_FORMAT(h2.updated_at, '%Y-%m-%d %H:%i:%s'), '') AS updated_at
     FROM ip_request_tracking t
     JOIN ip_events e ON e.id = t.ip_event_id
     JOIN social_accounts sa ON sa.id = e.account_id
     LEFT JOIN rdap_networks r ON r.id = e.rdap_network_id
     LEFT JOIN hop2_request_tracking h2 ON h2.ip_event_id = e.id
     WHERE TRIM(COALESCE(t.access_ip, '')) <> ''
     ORDER BY e.event_local DESC`
  );

  const records: Hop2TrackingRow[] = rows
    .map((r) => {
      const accCountry = String(r.access_ip_country || "").trim();
      const accNet = String(r.access_network || "").trim();
      const accIsp = String(r.access_isp || "").trim();
      return {
        record_key: String(r.record_key || ""),
        platform: String(r.platform || ""),
        account: String(r.account || ""),
        tpo_code: String(r.tpo_code || ""),
        inst_id: String(r.inst_id || ""),
        source_isp: normalizeIspName(r.network, r.owner) || "ไม่ระบุ",
        source_ip: String(r.source_ip || ""),
        source_port: r.source_port !== null && r.source_port !== undefined ? Number(r.source_port) : null,
        source_local_time: String(r.source_local_time || ""),
        source_letter_number: String(r.source_letter_number || ""),
        source_entity_name: String(r.source_entity_name || ""),
        access_service: String(r.access_service || ""),
        access_datetime_local: String(r.access_datetime_local || ""),
        access_ip: String(r.access_ip || ""),
        access_remote_port: String(r.access_remote_port || ""),
        access_ip_country: accCountry,
        access_network: accNet,
        access_isp: accIsp,
        is_thai_hop2: isThaiHop2Row(accCountry, accNet, accIsp),
        hop2_unavailable: Number(r.hop2_unavailable || 0),
        hop2_requested: Number(r.hop2_requested || 0),
        hop2_replied: Number(r.hop2_replied || 0),
        hop2_received: Number(r.hop2_received || 0),
        hop2_no_data_received: Number(r.hop2_no_data_received || 0),
        hop2_no_request_needed: Number(r.hop2_no_request_needed || 0),
        hop2_letter_number: String(r.hop2_letter_number || ""),
        hop2_result: String(r.hop2_result || ""),
        hop2_entity_user_id: String(r.hop2_entity_user_id || ""),
        hop2_entity_name: String(r.hop2_entity_name || ""),
        hop2_entity_country: String(r.hop2_entity_country || ""),
        hop2_entity_address: String(r.hop2_entity_address || ""),
        hop2_entity_email: String(r.hop2_entity_email || ""),
        hop2_entity_phone: String(r.hop2_entity_phone || ""),
        hop2_entity_payment: String(r.hop2_entity_payment || ""),
        hop2_entity_account_no: String(r.hop2_entity_account_no || ""),
        updated_by: String(r.updated_by || ""),
        updated_at: String(r.updated_at || ""),
      };
    })
    .sort(
      (a, b) =>
        (b.is_thai_hop2 ? 1 : 0) - (a.is_thai_hop2 ? 1 : 0) ||
        (b.access_datetime_local || b.source_local_time).localeCompare(
          a.access_datetime_local || a.source_local_time
        )
    );

  return NextResponse.json({ records });
}

interface Hop2BulkUpdate {
  record_key: string;
  hop2_unavailable?: boolean;
  hop2_requested?: boolean;
  hop2_replied?: boolean;
  hop2_received?: boolean;
  hop2_no_data_received?: boolean;
  hop2_no_request_needed?: boolean;
  hop2_letter_number?: string;
  hop2_result?: string;
  hop2_entity_user_id?: string;
  hop2_entity_name?: string;
  hop2_entity_country?: string;
  hop2_entity_address?: string;
  hop2_entity_email?: string;
  hop2_entity_phone?: string;
  hop2_entity_payment?: string;
  hop2_entity_account_no?: string;
}

export async function PATCH(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (user.role !== "master_admin") return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const body = (await req.json()) as { updates?: Hop2BulkUpdate[] };
  const updates = Array.isArray(body.updates) ? body.updates.slice(0, 200) : [];
  if (!updates.length) {
    return NextResponse.json({ error: "no_updates" }, { status: 400 });
  }

  const pool = getPool();
  await ensureHop2Table(pool);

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
  const boolCols = [
    "hop2_unavailable",
    "hop2_requested",
    "hop2_replied",
    "hop2_received",
    "hop2_no_data_received",
    "hop2_no_request_needed",
  ] as const;
  const strCols: Array<[string, number]> = [
    ["hop2_letter_number", 100],
    ["hop2_entity_user_id", 250],
    ["hop2_entity_name", 500],
    ["hop2_entity_country", 250],
    ["hop2_entity_address", 2000],
    ["hop2_entity_email", 500],
    ["hop2_entity_phone", 250],
    ["hop2_entity_payment", 1000],
    ["hop2_entity_account_no", 500],
  ];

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
    if (has(raw, "hop2_result")) {
      cols.push("hop2_result");
      vals.push(u.hop2_result ? String(u.hop2_result) : null);
      updateClauses.push("hop2_result = VALUES(hop2_result)");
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
      `INSERT INTO hop2_request_tracking (${grp.cols.join(", ")})
       VALUES ?
       ON DUPLICATE KEY UPDATE ${grp.updateClauses.join(", ")}`,
      [grp.rows]
    );
  }

  return NextResponse.json({ ok: true, updated: updatedCount });
}
