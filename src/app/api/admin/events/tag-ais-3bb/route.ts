import { NextResponse } from "next/server";
import type mysql from "mysql2/promise";
import { getPool } from "@/db";
import { getSessionUser } from "@/lib/auth";
import { invalidateEventsStatsCache } from "@/lib/events-cache";
import {
  append3bbTag,
  invalidateRdapRangeCache,
  is3bbResolvedHost,
  isVerified3bbInAwnIpv4,
  resolvePtrHostnames,
} from "@/lib/rdap/lookup";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

const AIS_RANGE_WHERE = `
  LOWER(CONCAT_WS(' ', COALESCE(r.network_name, ''), COALESCE(r.owner_name, '')))
  REGEXP 'ais|awn[[:space:]_-]*co|advanced[[:space:]]+wireless|advanced[[:space:]]+info|\\bsbn\\b'
`;

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (user.role !== "master_admin") return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const pool = getPool();
  const [rows] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT
       COUNT(*) AS total_ais_ranges,
       SUM(CASE WHEN LOWER(COALESCE(r.network_name, '')) LIKE '%(3bb)%' THEN 1 ELSE 0 END) AS already_tagged_count,
       SUM(CASE WHEN LOWER(COALESCE(r.network_name, '')) NOT LIKE '%(3bb)%' THEN 1 ELSE 0 END) AS pending_scan_count
     FROM rdap_networks r
     WHERE ${AIS_RANGE_WHERE}`
  );

  const row = rows[0] || {};
  return NextResponse.json({
    total_ais_ranges: Number(row.total_ais_ranges || 0),
    already_tagged_count: Number(row.already_tagged_count || 0),
    pending_scan_count: Number(row.pending_scan_count || 0),
  });
}

export async function POST() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (user.role !== "master_admin") return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const pool = getPool();

  // Fetch AIS rdap_networks not yet tagged "(3BB)", preferring an actual event IP inside each range for PTR lookup
  const [ranges] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT
       r.id,
       r.network_name,
       r.owner_name,
       r.from_ip,
       (
         SELECT INET6_NTOA(e.ip_bin)
         FROM ip_events e
         WHERE e.rdap_network_id = r.id AND e.ip_bin IS NOT NULL
         LIMIT 1
       ) AS sample_ip
     FROM rdap_networks r
     WHERE ${AIS_RANGE_WHERE}
       AND LOWER(COALESCE(r.network_name, '')) NOT LIKE '%(3bb)%'
     ORDER BY r.id ASC
     LIMIT 400`
  );

  const deadline = Date.now() + 45_000;
  let scanned = 0;
  let updated = 0;
  const matchedSamples: Array<{
    id: number;
    ip: string;
    old_name: string;
    new_name: string;
    ptr_host: string;
  }> = [];

  let cursor = 0;
  const worker = async () => {
    while (cursor < ranges.length && Date.now() < deadline) {
      const r = ranges[cursor++];
      const fromIp = String(r.from_ip || "").trim();
      const testIp = String(r.sample_ip || fromIp || "").trim();
      if (!testIp) continue;

      scanned += 1;
      let matchedReason = "";
      if (isVerified3bbInAwnIpv4(testIp) || isVerified3bbInAwnIpv4(fromIp)) {
        matchedReason = "verified-3bb-pool (*.3bb.co.th)";
      } else {
        const hosts = await resolvePtrHostnames(testIp, 1_800);
        const matchedHost = hosts.find((h) => is3bbResolvedHost(h));
        if (matchedHost) matchedReason = matchedHost;
      }
      if (!matchedReason) continue;

      const oldName = String(r.network_name || "").trim();
      const newName = append3bbTag(oldName);

      await pool.execute(
        `UPDATE rdap_networks
         SET network_name = ?,
             network_category = 'HOME_TH',
             isp_group = 'AIS Fibre (3BB)'
         WHERE id = ?`,
        [newName, Number(r.id)]
      );
      updated += 1;
      if (matchedSamples.length < 15) {
        matchedSamples.push({
          id: Number(r.id),
          ip: testIp,
          old_name: oldName,
          new_name: newName,
          ptr_host: matchedReason,
        });
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(10, Math.max(1, ranges.length)) }, worker));

  if (updated > 0) {
    invalidateRdapRangeCache();
    invalidateEventsStatsCache();
  }

  return NextResponse.json({
    ok: true,
    total_candidates: ranges.length,
    scanned_ranges: scanned,
    updated_ranges: updated,
    samples: matchedSamples,
  });
}
