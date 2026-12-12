import Link from "next/link";
import { notFound } from "next/navigation";
import { TriangleAlert } from "lucide-react";
import { format, isLocale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n";
import { requireAdminPage } from "@/lib/auth/admin";
import { getDashboardStats } from "@/lib/data/admin";
import { SUBMISSION_STATUSES } from "@/lib/data/types";
import { formatDateTime } from "@/lib/format";
import { PageHeader } from "@/components/admin/AdminShell";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { TrendChart } from "@/components/admin/charts/TrendChart";
import { FacultyBars } from "@/components/admin/charts/FacultyBars";

export default async function Dashboard({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  const d = t.admin.dashboard;
  const { supabase } = await requireAdminPage(locale);
  const [stats, review] = await Promise.all([
    getDashboardStats(supabase, 60),
    supabase.from("themes").select("id", { count: "exact", head: true }).eq("needs_review", true),
  ]);
  const flagged = review.count ?? 0;
  const base = `/${locale}/admin`;
  const tiles = [
    { label: d.totals.abstracts, value: stats.totals.abstracts.toLocaleString("en"), href: `${base}/abstracts` },
    { label: d.totals.projects, value: stats.totals.projects.toLocaleString("en"), href: `${base}/projects` },
    { label: d.totals.teams, value: stats.totals.teams.toLocaleString("en") },
    { label: d.totals.students, value: stats.totals.students.toLocaleString("en") },
    { label: d.totals.faculties, value: String(stats.totals.faculties_participating), suffix: format(d.facultiesOf, { total: stats.totals.faculties_total }) },
    { label: d.totals.pending, value: stats.totals.pending_review.toLocaleString("en"), href: `${base}/abstracts?status=submitted` },
  ];
  const empty = stats.totals.abstracts + stats.totals.projects === 0;

  return (
    <>
      <PageHeader title={d.title} />

      {flagged > 0 && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-brass-300 bg-brass-100 px-4 py-3 text-sm">
          <span className="flex items-center gap-2 font-medium text-brass-600">
            <TriangleAlert className="size-4" aria-hidden="true" />
            {format(d.needsReview, { n: flagged })}
          </span>
          <Link href={`${base}/faculties`} className="font-medium text-navy-800 underline underline-offset-4">
            {d.reviewThemes}
          </Link>
        </div>
      )}

      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
        {tiles.map((tile) => {
          const body = (
            <>
              <p className="text-sm text-muted">{tile.label}</p>
              <p className="mt-2 flex items-baseline gap-2 text-3xl font-semibold text-navy-900">
                {tile.value}
                {"suffix" in tile && tile.suffix && <span className="text-base font-normal text-muted">{tile.suffix}</span>}
              </p>
            </>
          );
          return (
            <li key={tile.label} className="card p-5">
              {tile.href ? (
                <Link href={tile.href} className="block hover:opacity-80">
                  {body}
                </Link>
              ) : (
                body
              )}
            </li>
          );
        })}
      </ul>

      {empty && <p className="mt-6 rounded-lg border border-dashed border-navy-200 bg-white p-6 text-center text-muted">{d.none}</p>}

      <div className="mt-6 grid gap-6 xl:grid-cols-5">
        <section className="card p-6 xl:col-span-3" aria-labelledby="trend-title">
          <h2 id="trend-title" className="text-lg font-semibold text-navy-900">{d.trend}</h2>
          <p className="mb-4 mt-1 text-sm text-muted">{format(d.trendRange, { n: stats.daily.length })}</p>
          <TrendChart
            data={stats.daily}
            locale={locale}
            labels={{ abstracts: d.abstractsSeries, projects: d.projectsSeries, date: d.date, table: d.showTable }}
          />
        </section>

        <section className="card p-6 xl:col-span-2" aria-labelledby="faculty-title">
          <h2 id="faculty-title" className="text-lg font-semibold text-navy-900">{d.byFaculty}</h2>
          <p className="mb-4 mt-1 text-sm text-muted">{d.byFacultyNote}</p>
          <FacultyBars
            labels={{ abstracts: d.abstractsSeries, projects: d.projectsSeries }}
            rows={stats.by_faculty.map((f) => ({
              id: f.id,
              label: (locale === "ar" ? f.short_name_ar ?? f.name_ar : f.short_name_en ?? f.name_en) as string,
              abstracts: f.abstracts,
              projects: f.projects,
            }))}
          />
        </section>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-5">
        <section className="card p-6 xl:col-span-2" aria-labelledby="status-title">
          <h2 id="status-title" className="mb-4 text-lg font-semibold text-navy-900">{d.byStatus}</h2>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-muted">
                <th className="py-2 text-start font-medium">{d.statusTable}</th>
                <th className="py-2 text-end font-medium">{d.abstractsSeries}</th>
                <th className="py-2 text-end font-medium">{d.projectsSeries}</th>
              </tr>
            </thead>
            <tbody>
              {SUBMISSION_STATUSES.map((s) => (
                <tr key={s} className="border-b border-line last:border-0">
                  <td className="py-2.5">
                    <StatusBadge status={s} label={t.statuses[s]} />
                  </td>
                  <td className="py-2.5 text-end tabular-nums">
                    <Link className="hover:underline" href={`${base}/abstracts?status=${s}`}>{stats.by_status.abstract[s] ?? 0}</Link>
                  </td>
                  <td className="py-2.5 text-end tabular-nums">
                    <Link className="hover:underline" href={`${base}/projects?status=${s}`}>{stats.by_status.project[s] ?? 0}</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="card p-6 xl:col-span-3" aria-labelledby="recent-title">
          <h2 id="recent-title" className="mb-4 text-lg font-semibold text-navy-900">{d.recent}</h2>
          {stats.recent.length === 0 ? (
            <p className="text-sm text-muted">{d.none}</p>
          ) : (
            <ul className="divide-y divide-line">
              {stats.recent.map((r) => (
                <li key={r.id}>
                  <Link
                    href={`${base}/${r.type === "project" ? "projects" : "abstracts"}/${r.id}`}
                    className="flex flex-wrap items-center justify-between gap-2 py-3 hover:bg-navy-50/60"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-navy-900">{r.title ?? r.group_name}</span>
                      <span className="text-xs text-muted">
                        <span className="ltr-isolate">{r.reference_code}</span> — {r.type === "project" ? d.projectsSeries : d.abstractsSeries} — {formatDateTime(r.submitted_at, locale)}
                      </span>
                    </span>
                    <StatusBadge status={r.status} label={t.statuses[r.status]} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
