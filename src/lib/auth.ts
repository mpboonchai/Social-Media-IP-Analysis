import crypto from "node:crypto";
import { cookies } from "next/headers";
import type mysql from "mysql2/promise";
import { getPool } from "@/db";

export interface SessionUser {
  id: number;
  username: string;
  display_name: string;
  role: "master_admin" | "viewer";
}

const COOKIE_NAME = "smip_session";
const TTL_SECONDS = 60 * 60 * 12; // 12 hours
const USER_CHECK_TTL_MS = 30_000; // 30 seconds

interface CachedUserStatus {
  active: boolean;
  approved: boolean;
  role: "master_admin" | "viewer";
  display_name: string;
  expiresAt: number;
}

const globalAuthCache = globalThis as unknown as {
  userStatusCache?: Map<number, CachedUserStatus>;
};

function getUserStatusCache(): Map<number, CachedUserStatus> {
  if (!globalAuthCache.userStatusCache) {
    globalAuthCache.userStatusCache = new Map();
  }
  return globalAuthCache.userStatusCache;
}

export function invalidateUserSessionCache(usernameOrId?: number | string): void {
  const map = getUserStatusCache();
  if (typeof usernameOrId === "number") {
    map.delete(usernameOrId);
  } else {
    map.clear();
  }
}

function getSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (secret && secret.length >= 16) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET environment variable must be set (min 16 chars) in production");
  }
  return secret || "dev-local-only-secret-key";
}

export function signSession(user: SessionUser): string {
  const payload = {
    ...user,
    exp: Math.floor(Date.now() / 1000) + TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionUser | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto.createHmac("sha256", getSecret()).update(encoded).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return {
      id: Number(parsed.id),
      username: String(parsed.username),
      display_name: String(parsed.display_name),
      role: parsed.role === "master_admin" ? "master_admin" : "viewer",
    };
  } catch {
    return null;
  }
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const session = verifySessionToken(store.get(COOKIE_NAME)?.value);
  if (!session || !Number.isFinite(session.id) || session.id <= 0) return null;

  const cache = getUserStatusCache();
  const now = Date.now();
  const cached = cache.get(session.id);
  if (cached && now < cached.expiresAt) {
    if (!cached.active || !cached.approved) return null;
    return { ...session, role: cached.role, display_name: cached.display_name };
  }

  try {
    const [rows] = await getPool().execute<mysql.RowDataPacket[]>(
      `SELECT role, approved, active, display_name FROM users WHERE id = ? LIMIT 1`,
      [session.id]
    );
    if (!rows.length) {
      cache.set(session.id, {
        active: false,
        approved: false,
        role: "viewer",
        display_name: session.display_name,
        expiresAt: now + USER_CHECK_TTL_MS,
      });
      return null;
    }
    const r = rows[0];
    const status: CachedUserStatus = {
      active: Boolean(Number(r.active)),
      approved: Boolean(Number(r.approved)),
      role: r.role === "master_admin" ? "master_admin" : "viewer",
      display_name: String(r.display_name || session.display_name),
      expiresAt: now + USER_CHECK_TTL_MS,
    };
    if (cache.size >= 500) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(session.id, status);
    if (!status.active || !status.approved) return null;
    return { ...session, role: status.role, display_name: status.display_name };
  } catch {
    // Fallback to verified HMAC token if transient DB hiccup occurs
    return session;
  }
}

export const SESSION_COOKIE_NAME = COOKIE_NAME;
export const SESSION_TTL_SECONDS = TTL_SECONDS;
