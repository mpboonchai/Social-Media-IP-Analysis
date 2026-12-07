import { NextRequest, NextResponse } from "next/server";
import { getPool } from "@/db";
import { getSessionUser } from "@/lib/auth";
import { buildCaseDossier, listCaseDirectory } from "@/lib/dossier/build-dossier";
import { generateCaseDossierDocx } from "@/lib/dossier/docx-report";

export const maxDuration = 60;

function sanitizeFilename(s: string): string {
  return String(s || "CASE")
    .replace(/[^0-9A-Za-z._-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 48);
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

    const sp = req.nextUrl.searchParams;
    const caseId = (sp.get("case_id") || "").trim();
    const format = (sp.get("format") || "json").trim().toLowerCase();
    const pool = getPool();

    if (!caseId) {
      const search = (sp.get("search") || "").trim();
      const filter = (sp.get("filter") || "").trim();
      const limit = Number(sp.get("limit") || 120);
      const directory = await listCaseDirectory(pool, { search, filter, limit });
      return NextResponse.json(directory);
    }

    const dossier = await buildCaseDossier(pool, caseId);
    if (!dossier) {
      return NextResponse.json(
        { error: `ไม่พบข้อมูลแฟ้มคดีสำหรับ "${caseId}"` },
        { status: 404 }
      );
    }

    if (format === "docx") {
      const docxBuf = await generateCaseDossierDocx(
        dossier,
        user.display_name || user.username
      );
      const safeId = sanitizeFilename(dossier.primary_case_id);
      const dateStr = dossier.generated_at.slice(0, 10);
      const filename = `Case_Dossier_${safeId}_${dateStr}.docx`;

      return new NextResponse(new Uint8Array(docxBuf), {
        status: 200,
        headers: {
          "content-type":
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "content-disposition": `attachment; filename="${filename}"`,
          "cache-control": "no-store",
        },
      });
    }

    return NextResponse.json({ dossier });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "เกิดข้อผิดพลาดในการสร้างแฟ้มสรุปคดี" },
      { status: 500 }
    );
  }
}
