import Link from "next/link";
import { Download } from "lucide-react";
import { format, pick, type Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n";
import { requireAdminPage } from "@/lib/auth/admin";
import { cleanFilters, listSubmissions, type SubmissionType } from "@/lib/data/admin";
import { SUBMISSION_STATUSES, type Faculty, type Theme } from "@/lib/data/types";
import { formatDateTime } from "@/lib/format";
import { PageHeader } from "./AdminShell";
import { SubmissionTable, type TableRow } from "./SubmissionTable";

/** Server component shared by the abstracts and projects review pages. */
export async function SubmissionsList({
  type,
  locale,
  searchParams,
}: {
  type: SubmissionType;
  locale: Locale;
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const t = getDictionary(locale);
  const s = t.admin.submissions;
  const { supabase } = await requireAdminPage(locale);
  const filters = cleanFilters(searchParams);
  const [{ total, rows }, facultiesRes, themesRes] = await Promise.all([
    listSubmissions(supabase, type, filters),
    supabase.from("faculties").select("id, name_en, name_ar, short_name_en, short_name_ar, sort_order").order("sort_order"),
    supabase.from("themes").select("id, faculty_id, title_en, title_ar, sort_order").order("sort_order"),
  ]);
  const faculties = (facultiesRes.data ?? []) as Pick<Faculty, "id" | "name_en" | "name_ar" | "short_name_en" | "short_name_ar">[];
  const themes = (themesRes.data ?? []) as Pick<Theme, "id" | "faculty_id" | "title_en" | "title_ar">[];
  const visibleThemes = filters.faculty ? themes.filter((th) => th.faculty_id === filters.faculty || th.faculty_id === null) : themes;

  const page = filters.page ?? 1;
  const pageSize = filters.pageSize ?? 25;
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const query = (extra: Record<string, string | number | undefined>) => {
    const q = new URLSearchParams();
    const merged = { q: filters.search, faculty: filters.faculty, theme: filters.theme, status: filters.status, sort: filters.sort, ...extra };
    for (const [k, v] of Object.entries(merged)) if (v !== undefined && v !== "" && !(k === "sort" && v === "newest")) q.set(k, String(v));
    return q.toString();
  };
  const exportHref = (fmt: "csv" | "xlsx") => `/api/admin/export?${query({ type, format: fmt, locale })}`;
  const base = `/${locale}/admin/${type === "project" ? "projects" : "abstracts"}`;
  const hasFilters = Boolean(filters.search || filters.faculty || filters.theme || filters.status);

  const tableRows: TableRow[] = rows.map((r) => ({
    id: r.id,
    reference: r.reference_code,
    group: r.group_name,
    title: r.title,
    faculties: r.faculties.map((f) => pick(f, "name", locale)).join(locale === "ar" ? "، " : ", "),
    theme: pick(r.theme, "title", locale),
    isConferenceTheme: r.theme.is_conference,
    leader: r.leader ? `${r.leader.full_name} (${r.leader.student_id})` : "",
    members: r.member_count,
    status: r.status,
    submitted: formatDateTime(r.submitted_at, locale),
    video: r.video_url,
    github: r.github_url,
  }));

  return (
    <>
      <PageHeader
        title={type === "project" ? s.projectsTitle : s.abstractsTitle}
        actions={
          <>
            <a href={exportHref("csv")} className="btn btn-secondary btn-sm">
              <Download className="size-4" aria-hidden="true" />
              {s.exportCsv}
            </a>
            <a href={exportHref("xlsx")} className="btn btn-secondary btn-sm">
              <Download className="size-4" aria-hidden="true" />
              {s.exportXlsx}
            </a>
          </>
        }
      />

      <form method="get" action={base} className="card mb-6 grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-[2fr_1.3fr_1.6fr_1fr_1fr_auto]">
        <label className="text-sm">
          <span className="field-label text-sm">{s.searchLabel}</span>
          <input name="q" defaultValue={filters.search ?? ""} className="input" placeholder={s.searchPlaceholder} />
        </label>
        <label className="text-sm">
          <span className="field-label text-sm">{s.facultyFilter}</span>
          <select name="faculty" defaultValue={filters.faculty ?? ""} className="input">
            <option value="">{s.allFaculties}</option>
            {faculties.map((f) => (
              <option key={f.id} value={f.id}>{pick(f, "name", locale)}</option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="field-label text-sm">{s.themeFilter}</span>
          <select name="theme" defaultValue={filters.theme ?? ""} className="input">
            <option value="">{s.allThemes}</option>
            {visibleThemes.map((th) => (
              <option key={th.id} value={th.id}>{pick(th, "title", locale)}</option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="field-label text-sm">{s.statusFilter}</span>
          <select name="status" defaultValue={filters.status ?? ""} className="input">
            <option value="">{s.allStatuses}</option>
            {SUBMISSION_STATUSES.map((st) => (
              <option key={st} value={st}>{t.statuses[st]}</option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="field-label text-sm">{s.sortLabel}</span>
          <select name="sort" defaultValue={filters.sort ?? "newest"} className="input">
            {(Object.keys(s.sort) as (keyof typeof s.sort)[]).map((k) => (
              <option key={k} value={k}>{s.sort[k]}</option>
            ))}
          </select>
        </label>
        <div className="flex items-end gap-2">
          <button type="submit" className="btn btn-primary">{s.applyFilters}</button>
          {hasFilters && (
            <Link href={base} className="btn btn-quiet">{s.clearFilters}</Link>
          )}
        </div>
      </form>

      {rows.length === 0 ? (
        <div className="card p-10 text-center text-muted">{hasFilters ? s.empty : s.emptyAll}</div>
      ) : (
        <SubmissionTable type={type} locale={locale} rows={tableRows} t={t.admin} statuses={t.statuses} />
      )}

      {total > 0 && (
        <nav className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm" aria-label="Pagination">
          <p className="text-muted">{format(s.showing, { from, to, total })}</p>
          <div className="flex gap-2">
            {page > 1 && (
              <Link className="btn btn-secondary btn-sm" href={`${base}?${query({ page: page - 1 })}`}>{t.common.previous}</Link>
            )}
            {to < total && (
              <Link className="btn btn-secondary btn-sm" href={`${base}?${query({ page: page + 1 })}`}>{t.common.next}</Link>
            )}
          </div>
        </nav>
      )}
    </>
  );
}
