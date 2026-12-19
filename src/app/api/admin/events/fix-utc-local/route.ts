import { NextResponse } from "next/server";
import type mysql from "mysql2/promise";
import { getPool } from "@/db";
import { getSessionUser } from "@/lib/auth";
import { invalidateEventsStatsCache } from "@/lib/events-cache";
import { isWithinReportedWindow } from "@/lib/matching/scammer-cases";

export const maxDuration = 60;

const MISMATCH_LOCAL_WHERE = `
  e.event_utc IS NOT NULL
  AND (
    e.event_local IS NULL
    OR TIMESTAMPDIFF(SECOND, e.event_utc, e.event_local) <> 25200
  )
`;

const MISSING_UTC_WHERE = `
  e.event_utc IS NULL
  AND e.event_local IS NOT NULL
`;

function extractIsoDates(raw?: string | null): string[] {
  const s = String(raw || "").trim();
  if (!s) return [];
  const out: string[] = [];
  for (const m of s.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    out.push(`${m[1]}-${m[2]}-${m[3]}`);
  }
  for (const m of s.matchAll(/\b(\d{2})\/(\d{2})\/(\d{4})\b/g)) {
    out.push(`${m[3]}-${m[2]}-${m[1]}`);
  }
  return out;
}

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (user.role !== "master_admin") return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const pool = getPool();

  const [byPlatRows] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT e.platform, COUNT(*) AS cnt
     FROM ip_events e
     WHERE ${MISMATCH_LOCAL_WHERE}
     GROUP BY e.platform
     ORDER BY cnt DESC`
  );

  const [missingUtcRows] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt
     FROM ip_events e
     WHERE ${MISSING_UTC_WHERE}`
  );

  const [sampleRows] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT e.id, e.platform, sa.account_name AS account,
            INET6_NTOA(e.ip_bin) AS ip,
            DATE_FORMAT(e.event_utc, '%Y-%m-%d %H:%i:%s') AS utc_at,
            DATE_FORMAT(e.event_local, '%Y-%m-%d %H:%i:%s') AS local_time,
            DATE_FORMAT(DATE_ADD(e.event_utc, INTERVAL 7 HOUR), '%Y-%m-%d %H:%i:%s') AS expected_local_time,
            e.source_zip
     FROM ip_events e
     LEFT JOIN social_accounts sa ON sa.id = e.account_id
     WHERE ${MISMATCH_LOCAL_WHERE}
     ORDER BY e.id DESC
     LIMIT 10`
  );

  const byPlatform = byPlatRows.map((r) => ({
    platform: String(r.platform || "UNKNOWN"),
    count: Number(r.cnt || 0),
  }));
  const mismatchLocalCount = byPlatform.reduce((acc, x) => acc + x.count, 0);
  const missingUtcCount = Number(missingUtcRows[0]?.cnt || 0);

  return NextResponse.json({
    ok: true,
    mismatch_local_count: mismatchLocalCount,
    missing_utc_count: missingUtcCount,
    total_to_fix: mismatchLocalCount + missingUtcCount,
    by_platform: byPlatform,
    samples: sampleRows.map((r) => ({
      id: Number(r.id),
      platform: String(r.platform || ""),
      account: String(r.account || ""),
      ip: String(r.ip || ""),
      utc_at: String(r.utc_at || ""),
      local_time: String(r.local_time || ""),
      expected_local_time: String(r.expected_local_time || ""),
      source_zip: String(r.source_zip || ""),
    })),
  });
}

export async function POST() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (user.role !== "master_admin") return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const pool = getPool();
  const BATCH_SIZE = 2000;
  let fixedLocalCount = 0;
  let fixedUtcCount = 0;
  let updatedWindowMatchCount = 0;

  // 1. Fix all rows where event_local !== event_utc + 7h (recalculate event_local from authoritative event_utc)
  for (let round = 0; round < 100; round++) {
    const [idRows] = await pool.query<mysql.RowDataPacket[]>(
      `SELECT e.id,
              DATE_FORMAT(DATE_ADD(e.event_utc, INTERVAL 7 HOUR), '%Y-%m-%dT%H:%i:%s+07:00') AS new_local_iso,
              COALESCE(e.reported_date, '') AS reported_date,
              e.case_window_match
       FROM ip_events e
       WHERE ${MISMATCH_LOCAL_WHERE}
       ORDER BY e.id ASC
       LIMIT ?`,
      [BATCH_SIZE]
    );
    if (!idRows.length) break;

    const ids = idRows.map((r) => Number(r.id));
    const [updRes] = await pool.query<mysql.ResultSetHeader>(
      `UPDATE ip_events
       SET event_local = DATE_ADD(event_utc, INTERVAL 7 HOUR)
       WHERE id IN (?)`,
      [ids]
    );
    fixedLocalCount += Number(updRes.affectedRows || 0);

    // Recalculate case_window_match for fixed rows that have reported_date
    const setWin1: number[] = [];
    const setWin0: number[] = [];
    for (const r of idRows) {
      const rds = extractIsoDates(r.reported_date);
      if (!rds.length) continue;
      const evMs = Date.parse(String(r.new_local_iso || ""));
      if (!Number.isFinite(evMs)) continue;
      const expectedWin = rds.some((rd) => isWithinReportedWindow(evMs, rd)) ? 1 : 0;
      if (expectedWin !== Number(r.case_window_match || 0)) {
        if (expectedWin === 1) setWin1.push(Number(r.id));
        else setWin0.push(Number(r.id));
      }
    }
    if (setWin1.length > 0) {
      await pool.query(`UPDATE ip_events SET case_window_match = 1 WHERE id IN (?)`, [setWin1]);
      updatedWindowMatchCount += setWin1.length;
    }
    if (setWin0.length > 0) {
      await pool.query(`UPDATE ip_events SET case_window_match = 0 WHERE id IN (?)`, [setWin0]);
      updatedWindowMatchCount += setWin0.length;
    }

    if (idRows.length < BATCH_SIZE) break;
  }

  // 2. Fix any rows where event_utc IS NULL but event_local IS NOT NULL
  for (let round = 0; round < 50; round++) {
    const [idRows] = await pool.query<mysql.RowDataPacket[]>(
      `SELECT e.id
       FROM ip_events e
       WHERE ${MISSING_UTC_WHERE}
       ORDER BY e.id ASC
       LIMIT ?`,
      [BATCH_SIZE]
    );
    if (!idRows.length) break;

    const ids = idRows.map((r) => Number(r.id));
    const [updRes] = await pool.query<mysql.ResultSetHeader>(
      `UPDATE ip_events
       SET event_utc = DATE_SUB(event_local, INTERVAL 7 HOUR)
       WHERE id IN (?)`,
      [ids]
    );
    fixedUtcCount += Number(updRes.affectedRows || 0);
    if (idRows.length < BATCH_SIZE) break;
  }

  if (fixedLocalCount > 0 || fixedUtcCount > 0 || updatedWindowMatchCount > 0) {
    invalidateEventsStatsCache();
  }

  // 3. Re-verify zero remaining mismatches across the entire table
  const [remRows] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt
     FROM ip_events e
     WHERE (${MISMATCH_LOCAL_WHERE}) OR (${MISSING_UTC_WHERE})`
  );
  const remainingMismatchCount = Number(remRows[0]?.cnt || 0);

  return NextResponse.json({
    ok: true,
    fixed_local_count: fixedLocalCount,
    fixed_utc_count: fixedUtcCount,
    updated_window_match_count: updatedWindowMatchCount,
    remaining_mismatch_count: remainingMismatchCount,
  });
}
