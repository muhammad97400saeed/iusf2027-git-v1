import { NextResponse, type NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { getAdminContext } from "@/lib/auth/admin";
import { cleanFilters, listSubmissions } from "@/lib/data/admin";
import { getDictionary } from "@/lib/i18n";
import { isLocale, type Locale } from "@/lib/i18n/config";
import { membersTable, submissionsTable, toCsv } from "@/lib/export";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/export?type=abstract|project&format=csv|xlsx&locale=en|ar
 *     [&q=&faculty=&theme=&status=&sort=]
 * Exports every submission matching the filters. Runs as the signed-in admin,
 * so RLS and the admin check inside admin_list_submissions() apply.
 */
export async function GET(request: NextRequest) {
  const params = Object.fromEntries(request.nextUrl.searchParams);
  const type = params.type === "project" ? "project" : "abstract";
  const fmt = params.format === "xlsx" ? "xlsx" : "csv";
  const locale: Locale = isLocale(params.locale) ? params.locale : "en";

  const ctx = await getAdminContext();
  if (!ctx.user || !ctx.admin) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const t = getDictionary(locale);
  const filters = cleanFilters(params);
  const { rows } = await listSubmissions(ctx.supabase, type, filters, { full: true, limit: 5000, offset: 0 });
  const main = submissionsTable(type, rows, t, locale);
  const stamp = new Date().toISOString().slice(0, 10);
  const name = `iusf2027-${type === "project" ? "projects" : "abstracts"}-${stamp}`;
  const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

  if (fmt === "csv") {
    return new NextResponse(toCsv(main), {
      headers: { ...headers, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"` },
    });
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = "IUSF 2027";
  wb.created = new Date();
  const addSheet = (title: string, table: { headers: string[]; rows: (string | number)[][] }) => {
    const ws = wb.addWorksheet(title, { views: [{ state: "frozen", ySplit: 1, rightToLeft: locale === "ar" }] });
    ws.addRow(table.headers);
    for (const r of table.rows) ws.addRow(r);
    const head = ws.getRow(1);
    head.font = { bold: true, color: { argb: "FFFFFFFF" } };
    head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0B1F3A" } };
    head.alignment = { vertical: "middle", wrapText: true };
    ws.columns.forEach((col, i) => {
      const longest = Math.max(table.headers[i]?.length ?? 10, ...table.rows.slice(0, 200).map((r) => String(r[i] ?? "").length));
      col.width = Math.min(60, Math.max(12, longest + 2));
      col.alignment = { vertical: "top", wrapText: longest > 60 };
    });
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: table.headers.length } };
  };
  addSheet(type === "project" ? t.admin.submissions.projectsTitle : t.admin.submissions.abstractsTitle, main);
  addSheet(t.admin.detail.members, membersTable(rows, t));
  const buffer = await wb.xlsx.writeBuffer();
  return new NextResponse(Buffer.from(buffer), {
    headers: {
      ...headers,
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}.xlsx"`,
    },
  });
}
