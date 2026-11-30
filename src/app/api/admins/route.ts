import { NextRequest, NextResponse } from "next/server";
import type mysql from "mysql2/promise";
import { getPool } from "@/db";
import { getSessionUser } from "@/lib/auth";

export const maxDuration = 30;

export interface AdminDetailItem {
  admin_key: string;
  display_name: string;
  uid: string;
  event_count: number;
  first_seen: string;
  last_seen: string;
  shared_pages_count: number;
}

export interface AccountAdminSummary {
  account_id: number;
  platform: string;
  meta_account_type: string;
  account_name: string;
  account_identifier: string;
  target_id: string;
  scammer_case: string;
  inst_id: string;
  tpo_code: string;
  team: string;
  reported_date: string;
  total_events: number;
  first_seen: string;
  last_seen: string;
  source_files: string;
  admin_count: number;
  admins: AdminDetailItem[];
}

export interface SharedAdminSummary {
  admin_key: string;
  display_name: string;
  uid: string;
  pages_count: number;
  total_events: number;
  scammer_pages_count: number;
  pages: Array<{
    account_id: number;
    platform: string;
    account_name: string;
    target_id: string;
    scammer_case: string;
    inst_id: string;
    tpo_code: string;
    source_files: string;
    event_count: number;
  }>;
}

interface CachedAdminsPayload {
  loadedAt: number;
  accounts: AccountAdminSummary[];
  shared_admins: SharedAdminSummary[];
  kpis: {
    total_accounts: number;
    pages_only_count: number;
    accounts_with_admins: number;
    unique_admins_total: number;
    shared_admins_count: number;
    max_admins_per_account: number;
    avg_admins_with_data: number;
  };
}

const CACHE_TTL_MS = 60_000;
const gCache = globalThis as unknown as { __pageAdminsCache?: CachedAdminsPayload };

function dedupeSlashTokens(raw: string): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of String(raw || "").split(/\s*\/\s*/)) {
    const t = part.trim();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out.join(" / ");
}

function parseAdminToken(raw: string): { key: string; display: string; uid: string } | null {
  const cleaned = String(raw || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  // Extract numeric Facebook UID inside parentheses e.g. "Name (61563684514493)" or "user (10000123456) [Alias]"
  const uidMatch = cleaned.match(/\((\d{6,})\)/);
  const uid = uidMatch ? uidMatch[1] : "";
  const key = uid ? `uid:${uid}` : `name:${cleaned.toLowerCase()}`;
  return { key, display: cleaned, uid };
}

function splitAdminTokens(rawCell: string): Array<{ key: string; display: string; uid: string }> {
  const parts = String(rawCell || "")
    .split(/\s+\/\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const out: Array<{ key: string; display: string; uid: string }> = [];
  const seen = new Set<string>();
  for (const p of parts) {
    const parsed = parseAdminToken(p);
    if (!parsed || seen.has(parsed.key)) continue;
    seen.add(parsed.key);
    out.push(parsed);
  }
  return out;
}

async function loadAllAdminStats(force = false): Promise<CachedAdminsPayload> {
  const now = Date.now();
  if (!force && gCache.__pageAdminsCache && now - gCache.__pageAdminsCache.loadedAt < CACHE_TTL_MS) {
    return gCache.__pageAdminsCache;
  }

  const pool = getPool();

  const [[accRows], [adminRows]] = await Promise.all([
    pool.query<mysql.RowDataPacket[]>(`
      SELECT
        sa.id AS account_id,
        sa.platform,
        sa.account_name,
        sa.account_identifier,
        sa.target_id,
        sa.meta_account_type,
        COUNT(e.id) AS total_events,
        MAX(e.scammer_case) AS scammer_case,
        GROUP_CONCAT(DISTINCT NULLIF(TRIM(e.inst_id), '') SEPARATOR ' / ') AS inst_id,
        GROUP_CONCAT(DISTINCT NULLIF(TRIM(e.tpo_code), '') SEPARATOR ' / ') AS tpo_code,
        MAX(e.team) AS team,
        MAX(e.reported_date) AS reported_date,
        DATE_FORMAT(MIN(e.event_local), '%Y-%m-%d') AS first_seen,
        DATE_FORMAT(MAX(e.event_local), '%Y-%m-%d') AS last_seen,
        GROUP_CONCAT(DISTINCT NULLIF(TRIM(e.source_zip), '') SEPARATOR ' / ') AS source_files
      FROM social_accounts sa
      LEFT JOIN ip_events e ON e.account_id = sa.id
      GROUP BY sa.id
    `),
    pool.query<mysql.RowDataPacket[]>(`
      SELECT
        e.account_id,
        e.page_admin,
        COUNT(*) AS event_cnt,
        DATE_FORMAT(MIN(e.event_local), '%Y-%m-%d') AS first_seen,
        DATE_FORMAT(MAX(e.event_local), '%Y-%m-%d') AS last_seen
      FROM ip_events e
      WHERE e.page_admin <> ''
      GROUP BY e.account_id, e.page_admin
    `),
  ]);

  // Map account_id -> (admin_key -> aggregated info)
  const perAccountAdmins = new Map<
    number,
    Map<string, { display_name: string; uid: string; event_count: number; first_seen: string; last_seen: string }>
  >();

  // Global map admin_key -> set of account_ids + best display_name
  const globalAdminAccounts = new Map<
    string,
    { display_name: string; uid: string; accountMap: Map<number, number> }
  >();

  for (const r of adminRows) {
    const accId = Number(r.account_id);
    const evCnt = Number(r.event_cnt || 0);
    const fs = String(r.first_seen || "");
    const ls = String(r.last_seen || "");
    const tokens = splitAdminTokens(String(r.page_admin || ""));
    if (!tokens.length) continue;

    let accMap = perAccountAdmins.get(accId);
    if (!accMap) {
      accMap = new Map();
      perAccountAdmins.set(accId, accMap);
    }

    for (const tok of tokens) {
      const existing = accMap.get(tok.key);
      if (!existing) {
        accMap.set(tok.key, {
          display_name: tok.display,
          uid: tok.uid,
          event_count: evCnt,
          first_seen: fs,
          last_seen: ls,
        });
      } else {
        existing.event_count += evCnt;
        if (tok.display.length > existing.display_name.length) {
          existing.display_name = tok.display;
        }
        if (fs && (!existing.first_seen || fs < existing.first_seen)) existing.first_seen = fs;
        if (ls && (!existing.last_seen || ls > existing.last_seen)) existing.last_seen = ls;
      }

      let gRec = globalAdminAccounts.get(tok.key);
      if (!gRec) {
        gRec = { display_name: tok.display, uid: tok.uid, accountMap: new Map() };
        globalAdminAccounts.set(tok.key, gRec);
      } else if (tok.display.length > gRec.display_name.length) {
        gRec.display_name = tok.display;
      }
      gRec.accountMap.set(accId, (gRec.accountMap.get(accId) || 0) + evCnt);
    }
  }

  const accById = new Map<number, AccountAdminSummary>();
  const accounts: AccountAdminSummary[] = [];

  for (const r of accRows) {
    const accId = Number(r.account_id);
    const admMap = perAccountAdmins.get(accId);
    const admins: AdminDetailItem[] = [];
    if (admMap) {
      for (const [key, info] of admMap.entries()) {
        const g = globalAdminAccounts.get(key);
        admins.push({
          admin_key: key,
          display_name: info.display_name,
          uid: info.uid,
          event_count: info.event_count,
          first_seen: info.first_seen,
          last_seen: info.last_seen,
          shared_pages_count: g ? g.accountMap.size : 1,
        });
      }
      admins.sort((a, b) => b.event_count - a.event_count || b.shared_pages_count - a.shared_pages_count);
    }

    const item: AccountAdminSummary = {
      account_id: accId,
      platform: String(r.platform || ""),
      meta_account_type: String(r.meta_account_type || ""),
      account_name: String(r.account_name || ""),
      account_identifier: String(r.account_identifier || ""),
      target_id: String(r.target_id || ""),
      scammer_case: String(r.scammer_case || ""),
      inst_id: dedupeSlashTokens(String(r.inst_id || "")),
      tpo_code: dedupeSlashTokens(String(r.tpo_code || "")),
      team: String(r.team || ""),
      reported_date: String(r.reported_date || ""),
      total_events: Number(r.total_events || 0),
      first_seen: String(r.first_seen || ""),
      last_seen: String(r.last_seen || ""),
      source_files: String(r.source_files || ""),
      admin_count: admins.length,
      admins,
    };
    accounts.push(item);
    accById.set(accId, item);
  }

  accounts.sort((a, b) => b.admin_count - a.admin_count || b.total_events - a.total_events);

  // Build shared admins (>= 2 pages/accounts)
  const sharedAdmins: SharedAdminSummary[] = [];
  for (const [key, g] of globalAdminAccounts.entries()) {
    if (g.accountMap.size < 2) continue;
    let totalEv = 0;
    let scammerPages = 0;
    const pages: SharedAdminSummary["pages"] = [];
    for (const [accId, evCnt] of g.accountMap.entries()) {
      const acc = accById.get(accId);
      if (!acc) continue;
      totalEv += evCnt;
      if (acc.scammer_case) scammerPages++;
      pages.push({
        account_id: accId,
        platform: acc.platform,
        account_name: acc.account_name,
        target_id: acc.target_id,
        scammer_case: acc.scammer_case,
        inst_id: acc.inst_id,
        tpo_code: acc.tpo_code,
        source_files: acc.source_files,
        event_count: evCnt,
      });
    }
    pages.sort((a, b) => b.event_count - a.event_count);
    sharedAdmins.push({
      admin_key: key,
      display_name: g.display_name,
      uid: g.uid,
      pages_count: pages.length,
      total_events: totalEv,
      scammer_pages_count: scammerPages,
      pages,
    });
  }
  sharedAdmins.sort((a, b) => b.pages_count - a.pages_count || b.total_events - a.total_events);

  const accountsWithAdmins = accounts.filter((a) => a.admin_count > 0);
  const sumAdmins = accountsWithAdmins.reduce((s, a) => s + a.admin_count, 0);
  const maxAdmins = accountsWithAdmins.reduce((m, a) => Math.max(m, a.admin_count), 0);

  const payload: CachedAdminsPayload = {
    loadedAt: now,
    accounts,
    shared_admins: sharedAdmins,
    kpis: {
      total_accounts: accounts.length,
      pages_only_count: accounts.filter((a) => a.meta_account_type === "Page" || a.meta_account_type === "Group").length,
      accounts_with_admins: accountsWithAdmins.length,
      unique_admins_total: globalAdminAccounts.size,
      shared_admins_count: sharedAdmins.length,
      max_admins_per_account: maxAdmins,
      avg_admins_with_data: accountsWithAdmins.length
        ? Math.round((sumAdmins / accountsWithAdmins.length) * 10) / 10
        : 0,
    },
  };

  gCache.__pageAdminsCache = payload;
  return payload;
}

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const force = req.nextUrl.searchParams.get("refresh") === "1";
  const data = await loadAllAdminStats(force);

  return NextResponse.json({
    ok: true,
    kpis: data.kpis,
    accounts: data.accounts,
    shared_admins: data.shared_admins,
  });
}
