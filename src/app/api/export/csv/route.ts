import { PassThrough } from "node:stream";
import { NextRequest, NextResponse } from "next/server";
import JSZip from "jszip";
import type mysql from "mysql2/promise";
import { getPool } from "@/db";
import { getSessionUser } from "@/lib/auth";
import { buildFullEventWhereFromSearchParams, csvRow, toCsv } from "@/lib/events-query";
import { resolveIpCategoryMeta } from "@/lib/ip-category";

export const maxDuration = 60;

function computeStatusLabel(r: Record<string, unknown>): string {
  if (Number(r.no_ip_data)) return "ไม่มีข้อมูล IP";
  if (Number(r.unavailable)) return "ขอข้อมูลไม่ได้";
  if (Number(r.received)) return "ได้รับข้อมูลแล้ว";
  if (Number(r.no_ip_request_needed)) return "ไม่ต้องขอข้อมูล IP";
  if (Number(r.replied)) return "ตอบกลับแล้ว";
  if (Number(r.requested)) return "ขอข้อมูลแล้ว";
  return "ยังไม่ดำเนินการ";
}

async function writeChunk(stream: PassThrough, chunk: string): Promise<void> {
  if (!stream.write(chunk)) {
    await new Promise<void>((resolve) => stream.once("drain", resolve));
  }
}

function collectTokens(target: Set<string>, raw: unknown) {
  const s = String(raw || "").trim();
  if (!s) return;
  for (const part of s.split(/\s*\/\s*/)) {
    const t = part.trim();
    if (t) target.add(t);
  }
}

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const sp = req.nextUrl.searchParams;
  const sheetMode = sp.get("sheet") || "all";
  const pool = getPool();
  const dateStr = new Date().toISOString().slice(0, 10);

  // Direct CSV export for "เคส Scammers" tab (honors search, platform, team filters)
  if (sheetMode === "scammers") {
    const search = (sp.get("search") || "").trim();
    const platform = (sp.get("platform") || "").trim();
    const team = (sp.get("team") || "").trim();
    const where: string[] = [];
    const cParams: unknown[] = [];

    if (platform) {
      where.push(`platform = ?`);
      cParams.push(platform);
    }
    if (team) {
      where.push(`team = ?`);
      cParams.push(team);
    }
    if (search) {
      const like = `%${search}%`;
      where.push(
        `(inst_id LIKE ? OR data_id LIKE ? OR tracking_code LIKE ? OR tpo_code LIKE ? OR account_name LIKE ? OR platform_url LIKE ? OR note LIKE ?)`
      );
      cParams.push(like, like, like, like, like, like, like);
    }
    const caseWhereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

    const [caseRows] = await pool.query<mysql.RowDataPacket[]>(
      `SELECT
         inst_id, data_id, tracking_code,
         DATE_FORMAT(reported_date, '%Y-%m-%d') AS heppen_date,
         team, platform, platform_url, account_name,
         tracking_status, replied_at, tpo_code, note, response_account
       FROM cases
       ${caseWhereSql}
       ORDER BY id DESC`,
      cParams
    );

    const csvText = toCsv(
      [
        "inst_id",
        "data_id",
        "tracking_code",
        "heppen_date",
        "team",
        "platform",
        "platform_url",
        "account_name",
        "tracking_status",
        "replied_at",
        "เลขหนังสือ / TPO",
        "note",
        "response_account",
      ],
      caseRows.map((c) => [
        c.inst_id,
        c.data_id,
        c.tracking_code,
        c.heppen_date,
        c.team,
        c.platform,
        c.platform_url,
        c.account_name,
        c.tracking_status,
        c.replied_at,
        c.tpo_code,
        c.note,
        c.response_account,
      ])
    );

    return new NextResponse(csvText, {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="url_cases_scammer_${dateStr}.csv"`,
        "cache-control": "no-store",
      },
    });
  }

  // Full 3-CSV ZIP Streaming Export — ALL currently filtered rows with ZERO row limit
  const { conds: baseConds, whereSql, params } = buildFullEventWhereFromSearchParams(sp);
  const isFiltered = baseConds.length > 0;

  const baseFrom = `
    FROM ip_events e
    JOIN social_accounts sa ON sa.id = e.account_id
    LEFT JOIN rdap_networks r ON r.id = e.rdap_network_id
    LEFT JOIN ip_request_tracking t ON t.ip_event_id = e.id
  `;

  const zip = new JSZip();
  const accountsStream = new PassThrough();
  const eventsStream = new PassThrough();
  const casesStream = new PassThrough();

  zip.file("บัญชีทั้งหมด.csv", accountsStream);
  zip.file("IP Events.csv", eventsStream);
  zip.file("ฐานคดี INST-TPO.csv", casesStream);

  const zipNodeStream = zip.generateNodeStream({
    type: "nodebuffer",
    streamFiles: true,
    compression: "DEFLATE",
    compressionOptions: { level: 3 },
  });

  const webStream = new ReadableStream<Uint8Array>({
    start(controller) {
      zipNodeStream.on("data", (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)));
      zipNodeStream.on("end", () => controller.close());
      zipNodeStream.on("error", (err) => controller.error(err));
    },
    cancel() {
      accountsStream.destroy();
      eventsStream.destroy();
      casesStream.destroy();
    },
  });

  (async () => {
    try {
      // 1. Stream הבัญชีทั้งหมด.csv (filtered accounts summary)
      const [accountRows] = await pool.query<mysql.RowDataPacket[]>(
        `SELECT
           e.platform, sa.account_name AS account, sa.account_identifier,
           sa.target_id, sa.meta_account_type,
           COUNT(*) AS event_count,
           COUNT(DISTINCT e.ip_bin) AS unique_ips,
           SUM(CASE WHEN e.no_ip_data = 1 THEN 1 ELSE 0 END) AS no_ip_files,
           MIN(DATE_FORMAT(e.event_local, '%Y-%m-%d %H:%i:%s')) AS first_seen,
           MAX(DATE_FORMAT(e.event_local, '%Y-%m-%d %H:%i:%s')) AS last_seen
         ${baseFrom} ${whereSql}
         GROUP BY e.platform, sa.id
         ORDER BY event_count DESC`,
        params
      );

      await writeChunk(
        accountsStream,
        "\ufeff" +
          csvRow([
            "ลำดับ",
            "Platform",
            "บัญชี",
            "Account Identifier",
            "Target ID",
            "ประเภทบัญชี Meta",
            "จำนวนเหตุการณ์",
            "IP ไม่ซ้ำ",
            "ไฟล์ไม่มีข้อมูล IP",
            "พบครั้งแรก UTC+7",
            "พบล่าสุด UTC+7",
          ])
      );
      let accChunk = "";
      for (let i = 0; i < accountRows.length; i++) {
        const r = accountRows[i];
        accChunk += csvRow([
          i + 1,
          r.platform,
          r.account,
          r.account_identifier,
          r.target_id,
          r.meta_account_type,
          r.event_count,
          r.unique_ips,
          r.no_ip_files,
          r.first_seen,
          r.last_seen,
        ]);
        if (accChunk.length >= 65536) {
          await writeChunk(accountsStream, accChunk);
          accChunk = "";
        }
      }
      if (accChunk) await writeChunk(accountsStream, accChunk);
      accountsStream.end();

      // 2. Stream IP Events.csv via pipelined 10,000-row keyset pagination (NO row cap)
      const eventHeaders = [
        "Platform",
        "IT No.",
        "Target ID",
        "INST ID",
        "TPO code",
        "เคส Scammer",
        "วันที่รับแจ้ง",
        "ทีม",
        "Account",
        "Account Identifier",
        "ประเภทบัญชี Meta",
        "ผู้ใช้/แอดมิน ณ เวลา",
        "แอดมินเพจ",
        "Event Type",
        "เวลา UTC",
        "เวลา UTC+7",
        "IP",
        "IP Version",
        "ประเภท IP",
        "Port",
        "Platform Country",
        "Source ZIP",
        "Source PDF",
        "Source No.",
        "Record Key",
        "กลุ่มประเภท IP",
        "Country",
        "Network Name",
        "Owner Name",
        "From IP",
        "To IP",
        "ไม่มีข้อมูล IP",
        "ขอข้อมูลไม่ได้",
        "ขอข้อมูลแล้ว",
        "ตอบกลับแล้ว",
        "ได้รับข้อมูลแล้ว",
        "ไม่ต้องขอข้อมูล IP",
        "สถานะการขอข้อมูล",
        "เลขหนังสือ",
        "ผลลัพธ์",
        "User ID",
        "Name",
        "Entity Country",
        "Address",
        "Email",
        "Phone",
        "Payment",
        "Account No.",
        "Service",
        "Access DateTime (UTC+7)",
        "Access IP",
        "Remote port",
        "Access IP Country",
        "Access Network",
        "Access ISP",
        "Updated By",
        "Updated At",
        "ใกล้วันรับแจ้ง",
      ];
      await writeChunk(eventsStream, "\ufeff" + csvRow(eventHeaders));

      const BATCH_SIZE = 10000;
      const matchedInstIds = new Set<string>();
      const matchedTpoCodes = new Set<string>();

      const fetchBatch = (
        cursorId: number | null
      ): Promise<[mysql.RowDataPacket[], mysql.FieldPacket[]]> => {
        const conds = [...baseConds];
        const batchParams: unknown[] = [...params];
        if (cursorId !== null) {
          conds.push(`e.id < ?`);
          batchParams.push(cursorId);
        }
        const batchWhereSql = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
        return pool.query<mysql.RowDataPacket[]>(
          `SELECT
             e.id,
             e.platform, e.it_no, sa.target_id, e.inst_id, e.tpo_code, e.scammer_case,
             e.reported_date, e.team, sa.account_name AS account, sa.account_identifier,
             sa.meta_account_type, e.meta_actor_display, e.page_admin, e.event_type,
             DATE_FORMAT(e.event_utc, '%Y-%m-%dT%H:%i:%sZ') AS utc_at,
             DATE_FORMAT(e.event_local, '%Y-%m-%d %H:%i:%s') AS local_time,
             INET6_NTOA(e.ip_bin) AS ip, e.ip_version, e.ip_type, e.port, e.tiktok_country,
             e.source_zip, e.source_pdf, e.source_no, LOWER(HEX(e.record_key)) AS record_key,
             COALESCE(r.country, '') AS country, COALESCE(r.network_name, '') AS network,
             COALESCE(r.owner_name, '') AS owner, COALESCE(r.network_category, '') AS network_category,
             COALESCE(r.from_ip, '') AS from_ip,
             COALESCE(r.to_ip, '') AS to_ip, e.no_ip_data,
             COALESCE(t.unavailable, 0) AS unavailable, COALESCE(t.requested, 0) AS requested,
             COALESCE(t.replied, 0) AS replied, COALESCE(t.received, 0) AS received,
             COALESCE(t.no_ip_request_needed, 0) AS no_ip_request_needed,
             COALESCE(t.letter_number, '') AS letter_number, COALESCE(t.result, '') AS result,
             COALESCE(t.entity_user_id, '') AS entity_user_id, COALESCE(t.entity_name, '') AS entity_name,
             COALESCE(t.entity_country, '') AS entity_country, COALESCE(t.entity_address, '') AS entity_address,
             COALESCE(t.entity_email, '') AS entity_email, COALESCE(t.entity_phone, '') AS entity_phone,
             COALESCE(t.entity_payment, '') AS entity_payment, COALESCE(t.entity_account_no, '') AS entity_account_no,
             COALESCE(t.access_service, '') AS access_service,
             COALESCE(t.access_datetime_local, '') AS access_datetime_local,
             COALESCE(t.access_ip, '') AS access_ip,
             COALESCE(t.access_remote_port, '') AS access_remote_port,
             COALESCE(t.access_ip_country, '') AS access_ip_country,
             COALESCE(t.access_network, '') AS access_network,
             COALESCE(t.access_isp, '') AS access_isp,
             COALESCE(t.updated_by, '') AS updated_by,
             DATE_FORMAT(t.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at,
             e.case_window_match
           ${baseFrom} ${batchWhereSql}
           ORDER BY e.id DESC
           LIMIT ?`,
          [...batchParams, BATCH_SIZE]
        );
      };

      let nextBatchPromise: ReturnType<typeof fetchBatch> | null = fetchBatch(null);

      while (nextBatchPromise) {
        const [rows]: [mysql.RowDataPacket[], mysql.FieldPacket[]] = await nextBatchPromise;
        if (!rows.length) break;

        const nextCursor = Number(rows[rows.length - 1].id);
        nextBatchPromise = rows.length === BATCH_SIZE ? fetchBatch(nextCursor) : null;

        let evChunk = "";
        for (const r of rows) {
          if (isFiltered) {
            collectTokens(matchedInstIds, r.inst_id);
            collectTokens(matchedTpoCodes, r.tpo_code);
          }
          const catMeta = resolveIpCategoryMeta({
            network_category: r.network_category,
            no_ip_data: r.no_ip_data,
            country: r.country,
            network: r.network,
            owner: r.owner,
            ip_type: r.ip_type,
          });
          evChunk += csvRow([
            r.platform,
            r.it_no,
            r.target_id,
            r.inst_id,
            r.tpo_code,
            r.scammer_case,
            r.reported_date,
            r.team,
            r.account,
            r.account_identifier,
            r.meta_account_type,
            r.meta_actor_display,
            r.page_admin,
            r.event_type,
            r.utc_at,
            r.local_time,
            r.ip,
            r.ip_version ? `IPv${r.ip_version}` : "",
            r.ip_type,
            r.port,
            r.tiktok_country,
            r.source_zip,
            r.source_pdf,
            r.source_no,
            r.record_key,
            catMeta.exportLabel,
            r.country,
            r.network,
            r.owner,
            r.from_ip,
            r.to_ip,
            r.no_ip_data ? "TRUE" : "FALSE",
            r.unavailable ? "TRUE" : "FALSE",
            r.requested ? "TRUE" : "FALSE",
            r.replied ? "TRUE" : "FALSE",
            r.received ? "TRUE" : "FALSE",
            r.no_ip_request_needed ? "TRUE" : "FALSE",
            computeStatusLabel(r),
            r.letter_number,
            r.result,
            r.entity_user_id,
            r.entity_name,
            r.entity_country,
            r.entity_address,
            r.entity_email,
            r.entity_phone,
            r.entity_payment,
            r.entity_account_no,
            r.access_service,
            r.access_datetime_local,
            r.access_ip,
            r.access_remote_port,
            r.access_ip_country,
            r.access_network,
            r.access_isp,
            r.updated_by,
            r.updated_at,
            r.case_window_match ? "1" : "0",
          ]);
          if (evChunk.length >= 131072) {
            await writeChunk(eventsStream, evChunk);
            evChunk = "";
          }
        }
        if (evChunk) await writeChunk(eventsStream, evChunk);
      }
      eventsStream.end();

      // 3. Stream ฐานคดี INST-TPO.csv (filtered to matching cases if filters are active, otherwise all cases)
      let caseRows: mysql.RowDataPacket[] = [];
      if (!isFiltered) {
        const [allCases] = await pool.query<mysql.RowDataPacket[]>(
          `SELECT
             inst_id, tracking_code, DATE_FORMAT(reported_date, '%Y-%m-%d') AS reported_date,
             team, platform, platform_url, account_name, scammer_case,
             tracking_status, replied_at, tpo_code, note, source_filename, source_row
           FROM cases
           ORDER BY id DESC`
        );
        caseRows = allCases;
      } else if (matchedInstIds.size > 0 || matchedTpoCodes.size > 0) {
        const instArr = Array.from(matchedInstIds).slice(0, 5000);
        const tpoArr = Array.from(matchedTpoCodes).slice(0, 5000);
        const caseOr: string[] = [];
        const caseParams: unknown[] = [];
        if (instArr.length) {
          caseOr.push(`inst_id IN (${instArr.map(() => "?").join(",")})`);
          caseParams.push(...instArr);
        }
        if (tpoArr.length) {
          caseOr.push(`tpo_code IN (${tpoArr.map(() => "?").join(",")})`);
          caseParams.push(...tpoArr);
        }
        const [filteredCases] = await pool.query<mysql.RowDataPacket[]>(
          `SELECT
             inst_id, tracking_code, DATE_FORMAT(reported_date, '%Y-%m-%d') AS reported_date,
             team, platform, platform_url, account_name, scammer_case,
             tracking_status, replied_at, tpo_code, note, source_filename, source_row
           FROM cases
           WHERE ${caseOr.join(" OR ")}
           ORDER BY id DESC`,
          caseParams
        );
        caseRows = filteredCases;
      }

      await writeChunk(
        casesStream,
        "\ufeff" +
          csvRow([
            "INST ID",
            "Tracking Code",
            "วันที่รับแจ้ง",
            "ทีม",
            "Platform",
            "URL จากฐานคดี",
            "Account Name",
            "Scammer",
            "Tracking Status",
            "Replied At",
            "TPO code",
            "Note",
            "Source File",
            "Source Row",
          ])
      );
      let csChunk = "";
      for (const r of caseRows) {
        csChunk += csvRow([
          r.inst_id,
          r.tracking_code,
          r.reported_date,
          r.team,
          r.platform,
          r.platform_url,
          r.account_name,
          r.scammer_case,
          r.tracking_status,
          r.replied_at,
          r.tpo_code,
          r.note,
          r.source_filename,
          r.source_row,
        ]);
        if (csChunk.length >= 65536) {
          await writeChunk(casesStream, csChunk);
          csChunk = "";
        }
      }
      if (csChunk) await writeChunk(casesStream, csChunk);
      casesStream.end();
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      accountsStream.destroy(error);
      eventsStream.destroy(error);
      casesStream.destroy(error);
    }
  })();

  return new NextResponse(webStream, {
    status: 200,
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="Social_Media_IP_Analysis_CSV_${dateStr}.zip"`,
      "cache-control": "no-store",
    },
  });
}
