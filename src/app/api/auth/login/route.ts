import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import type mysql from "mysql2/promise";
import { getPool } from "@/db";
import { SESSION_COOKIE_NAME, SESSION_TTL_SECONDS, signSession } from "@/lib/auth";
import { checkRateLimit, extractClientIp, recordRateLimitHit, resetRateLimit } from "@/lib/rate-limit";

const LOGIN_RATE_WINDOW_MS = 15 * 60_000;
const LOGIN_RATE_MAX_FAILS = 20;

export async function POST(req: NextRequest) {
  try {
    const clientIp = extractClientIp(req.headers);
    const rateKey = `login:${clientIp}`;
    const rl = checkRateLimit(rateKey, LOGIN_RATE_MAX_FAILS, LOGIN_RATE_WINDOW_MS);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "too_many_requests", retry_after_sec: rl.retryAfterSec },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    const { username, password } = (await req.json()) as { username?: string; password?: string };
    const cleanUser = String(username ?? "").trim();
    const rawPass = String(password ?? "");
    if (!cleanUser || !rawPass) {
      return NextResponse.json({ error: "missing_credentials" }, { status: 400 });
    }

    const pool = getPool();
    const [rows] = await pool.execute<mysql.RowDataPacket[]>(
      `SELECT id, username, display_name, password_hash, role, approved, active, failed_attempts, locked_until
       FROM users WHERE username = ? LIMIT 1`,
      [cleanUser]
    );
    const user = rows[0];
    if (!user || !user.approved || !user.active) {
      recordRateLimitHit(rateKey, LOGIN_RATE_WINDOW_MS);
      return NextResponse.json({ error: "invalid_credentials" }, { status: 401 });
    }

    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      recordRateLimitHit(rateKey, LOGIN_RATE_WINDOW_MS);
      return NextResponse.json({ error: "account_locked" }, { status: 423 });
    }

    const valid = await bcrypt.compare(rawPass, String(user.password_hash));
    if (!valid) {
      recordRateLimitHit(rateKey, LOGIN_RATE_WINDOW_MS);
      const attempts = Number(user.failed_attempts || 0) + 1;
      const lockClause = attempts >= 5 ? ", locked_until = DATE_ADD(NOW(), INTERVAL 15 MINUTE)" : "";
      await pool.execute(`UPDATE users SET failed_attempts = ? ${lockClause} WHERE id = ?`, [attempts, user.id]);
      return NextResponse.json(
        { error: attempts >= 5 ? "account_locked" : "invalid_credentials" },
        { status: attempts >= 5 ? 423 : 401 }
      );
    }

    resetRateLimit(rateKey);
    await pool.execute(
      `UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = NOW() WHERE id = ?`,
      [user.id]
    );

    const sessionUser = {
      id: Number(user.id),
      username: String(user.username),
      display_name: String(user.display_name),
      role: (user.role === "master_admin" ? "master_admin" : "viewer") as "master_admin" | "viewer",
    };

    const res = NextResponse.json({ ok: true, user: sessionUser });
    res.cookies.set(SESSION_COOKIE_NAME, signSession(sessionUser), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });
    return res;
  } catch (err) {
    console.error("Login error:", err);
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}
