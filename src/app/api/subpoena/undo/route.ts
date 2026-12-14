import { NextRequest, NextResponse } from "next/server";
import type mysql from "mysql2/promise";
import { getPool } from "@/db";
import { getSessionUser } from "@/lib/auth";
import { invalidateEventsStatsCache } from "@/lib/events-cache";

export const maxDuration = 60;

const WINDOW_COVERED_NOTE = "อยู่ในห้วงวันรับแจ้งที่ขอข้อมูลแล้ว";

interface UndoBody {
  letter_prefix?: string;
  start_number?: number;
  end_number?: number;
  clear_window_covered?: boolean;
}

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    if (user.role !== "master_admin") return NextResponse.json({ error: "forbidden" }, { status: 403 });

    const body = (await req.json().catch(() => null)) as UndoBody | null;
    const letterPrefix = String(body?.letter_prefix || "ตช. 0026.(12)2/").trim();
    const startNum = typeof body?.start_number === "number" ? Math.floor(body.start_number) : NaN;
    const endNum = typeof body?.end_number === "number" ? Math.floor(body.end_number) : NaN;
    const clearWindowCovered = body?.clear_window_covered !== false;

    if (!Number.isFinite(startNum) || !Number.isFinite(endNum) || startNum < 1 || endNum < startNum) {
      return NextResponse.json(
        { error: "กรุณาระบุช่วงเลขหนังสือเริ่มต้น-สิ้นสุดให้ถูกต้อง" },
        { status: 400 }
      );
    }
    if (endNum - startNum > 1000) {
      return NextResponse.json(
        { error: "รองรับการย้อนกลับสูงสุด 1,000 ฉบับต่อครั้ง" },
        { status: 400 }
      );
    }

    const letterNumbers: string[] = [];
    for (let n = startNum; n <= endNum; n++) {
      letterNumbers.push(`${letterPrefix}${n}`);
    }

    const pool = getPool();

    const [res1] = await pool.query<mysql.ResultSetHeader>(
      `UPDATE ip_request_tracking
       SET requested = 0,
           letter_number = NULL,
           updated_by = ?
       WHERE letter_number IN (?)`,
      [user.username, letterNumbers]
    );

    const [res2] = await pool.query<mysql.ResultSetHeader>(
      `DELETE FROM subpoena_letters
       WHERE letter_number IN (?)`,
      [letterNumbers]
    );

    let revertedWindowCovered = 0;
    if (clearWindowCovered) {
      const [res3] = await pool.query<mysql.ResultSetHeader>(
        `UPDATE ip_request_tracking
         SET no_ip_request_needed = 0,
             result = NULLIF(
               TRIM(
                 REPLACE(
                   REPLACE(
                     REPLACE(result, CONCAT(' | ', ?), ''),
                     CONCAT(?, ' | '),
                     ''
                   ),
                   ?,
                   ''
                 )
               ),
               ''
             ),
             updated_by = ?
         WHERE no_ip_request_needed = 1
           AND result LIKE ?`,
        [
          WINDOW_COVERED_NOTE,
          WINDOW_COVERED_NOTE,
          WINDOW_COVERED_NOTE,
          user.username,
          `%${WINDOW_COVERED_NOTE}%`,
        ]
      );
      revertedWindowCovered = Number(res3.affectedRows || 0);
    }

    invalidateEventsStatsCache();

    return NextResponse.json({
      ok: true,
      letter_prefix: letterPrefix,
      start_number: startNum,
      end_number: endNum,
      reverted_requested: Number(res1.affectedRows || 0),
      deleted_letters: Number(res2.affectedRows || 0),
      reverted_window_covered: revertedWindowCovered,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
