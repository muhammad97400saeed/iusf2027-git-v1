import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, Crown, ExternalLink, MessageCircle } from "lucide-react";
import { format, pick, type Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n";
import { requireAdminPage } from "@/lib/auth/admin";
import { getSubmission, type SubmissionType } from "@/lib/data/admin";
import { formatDateTime } from "@/lib/format";
import { whatsappLink } from "@/lib/validation/text";
import { StatusBadge } from "./StatusBadge";
import { DeleteSubmissionButton, NotesForm, StatusForm } from "./ReviewForms";
import { deleteSubmission } from "@/actions/admin/submissions";

export async function SubmissionDetailView({ type, id, locale }: { type: SubmissionType; id: string; locale: Locale }) {
  const t = getDictionary(locale);
  const d = t.admin.detail;
  const { supabase, admin } = await requireAdminPage(locale);
  const s = await getSubmission(supabase, type, id);
  if (!s) notFound();
  const back = `/${locale}/admin/${type === "project" ? "projects" : "abstracts"}`;
  const Back = locale === "ar" ? ArrowRight : ArrowLeft;
  const link = (href: string) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 break-all text-navy-700 underline underline-offset-4 ltr-isolate">
      {href}
      <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
    </a>
  );

  return (
    <>
      <Link href={back} className="mb-4 inline-flex items-center gap-2 text-sm text-navy-700 hover:underline">
        <Back className="size-4" aria-hidden="true" />
        {type === "project" ? d.backProjects : d.backAbstracts}
      </Link>
      <div className="mb-8 flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <p className="text-sm text-muted ltr-isolate">{s.reference_code}</p>
          <h1 className="mt-1 text-2xl font-semibold text-navy-900 md:text-3xl" dir="auto">{s.title ?? s.team.group_name}</h1>
          <p className="mt-2 text-sm text-muted">
            {d.submittedAt}: {formatDateTime(s.submitted_at, locale)} — {d.language}: {s.locale === "ar" ? "العربية" : "English"}
          </p>
        </div>
        <StatusBadge status={s.status} label={t.statuses[s.status]} />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <section className="card p-6">
            <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted">{s.faculties.length > 1 ? d.faculties : d.faculty}</dt>
                <dd className="mt-1 font-medium">
                  <ul>{s.faculties.map((f) => <li key={f.id}>{pick(f, "name", locale)}</li>)}</ul>
                </dd>
              </div>
              <div>
                <dt className="text-muted">{d.theme}{s.theme.is_conference ? ` (${d.conferenceTheme})` : ""}</dt>
                <dd className="mt-1 font-medium">{pick(s.theme, "title", locale)}</dd>
              </div>
              {type === "project" && (
                <>
                  <div>
                    <dt className="text-muted">{d.video}</dt>
                    <dd className="mt-1">{s.video_url ? link(s.video_url) : <span className="text-muted">{d.notProvided}</span>}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">{d.github}</dt>
                    <dd className="mt-1">{s.github_url ? link(s.github_url) : <span className="text-muted">{d.notProvided}</span>}</dd>
                  </div>
                </>
              )}
            </dl>
          </section>

          <section className="card p-6" aria-labelledby="text-title">
            <div className="mb-3 flex items-center justify-between">
              <h2 id="text-title" className="text-lg font-semibold text-navy-900">{type === "project" ? d.description : d.abstract}</h2>
              <span className="text-sm text-muted">{format(d.words, { n: s.word_count })}</span>
            </div>
            <p className="whitespace-pre-wrap leading-relaxed" dir="auto">{s.text}</p>
          </section>

          <section className="card p-6" aria-labelledby="team-title">
            <h2 id="team-title" className="mb-4 text-lg font-semibold text-navy-900">{d.team}</h2>
            <dl className="mb-5 grid gap-4 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-muted">{d.group}</dt>
                <dd className="mt-1 font-medium" dir="auto">{s.team.group_name}</dd>
              </div>
              <div>
                <dt className="text-muted">{d.supervisor}</dt>
                <dd className="mt-1 font-medium" dir="auto">{s.team.supervisor_name}</dd>
              </div>
              <div>
                <dt className="text-muted">{d.whatsapp}</dt>
                <dd className="mt-1">
                  <a href={whatsappLink(s.team.whatsapp)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-medium text-verdigris-700 hover:underline">
                    <MessageCircle className="size-4" aria-hidden="true" />
                    <span className="ltr-isolate">{s.team.whatsapp}</span>
                  </a>
                </dd>
              </div>
            </dl>
            <h3 className="mb-2 text-sm font-medium text-muted">{d.members} ({s.members.length})</h3>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-muted">
                  <th className="py-2 text-start font-medium">#</th>
                  <th className="py-2 text-start font-medium">{d.studentId}</th>
                  <th className="py-2 text-start font-medium">{d.fullName}</th>
                  <th className="py-2 text-start font-medium"><span className="sr-only">{d.leader}</span></th>
                </tr>
              </thead>
              <tbody>
                {s.members.map((m, i) => (
                  <tr key={`${m.student_id}-${i}`} className={`border-b border-line last:border-0 ${m.is_leader ? "bg-verdigris-100/50" : ""}`}>
                    <td className="py-2.5 tabular-nums text-muted">{i + 1}</td>
                    <td className="py-2.5 font-medium ltr-isolate">{m.student_id}</td>
                    <td className="py-2.5" dir="auto">{m.full_name}</td>
                    <td className="py-2.5">
                      {m.is_leader && (
                        <span className="badge bg-verdigris-100 text-verdigris-700">
                          <Crown className="size-3.5" aria-hidden="true" />
                          {d.leader}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>

        <aside className="space-y-6">
          <section className="card p-6" aria-labelledby="review-title">
            <h2 id="review-title" className="mb-4 text-lg font-semibold text-navy-900">{d.review}</h2>
            <StatusForm type={type} id={s.id} current={s.status} locale={locale} t={d} statuses={t.statuses} />
            <hr className="my-6 border-line" />
            <NotesForm type={type} id={s.id} notes={s.admin_notes ?? ""} locale={locale} t={d} />
          </section>

          <section className="card p-6" aria-labelledby="history-title">
            <h2 id="history-title" className="mb-4 text-lg font-semibold text-navy-900">{d.history}</h2>
            <ol className="space-y-4 border-s border-line ps-4">
              {s.history.map((h, i) => (
                <li key={i} className="relative text-sm">
                  <span className="absolute -start-[1.3rem] top-1.5 size-2 rounded-full bg-navy-700" aria-hidden="true" />
                  <div className="flex flex-wrap items-center gap-2">
                    {h.from_status && <StatusBadge status={h.from_status} label={t.statuses[h.from_status]} />}
                    {h.from_status && <span className="text-muted" aria-hidden="true">{locale === "ar" ? "←" : "→"}</span>}
                    <StatusBadge status={h.to_status} label={t.statuses[h.to_status]} />
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {formatDateTime(h.changed_at, locale)} — {h.changed_by ? format(d.by, { name: h.changed_by }) : d.system}
                  </p>
                  {h.note && <p className="mt-1 rounded bg-navy-50 px-2 py-1" dir="auto">{h.note}</p>}
                </li>
              ))}
            </ol>
          </section>

          {admin?.role === "super_admin" && (
            <section className="card border-danger-700/30 p-6">
              <h2 className="mb-3 text-sm font-semibold text-danger-700">{d.danger}</h2>
              <form action={deleteSubmission}>
                <input type="hidden" name="locale" value={locale} />
                <input type="hidden" name="type" value={type} />
                <input type="hidden" name="id" value={s.id} />
                <DeleteSubmissionButton label={d.delete} confirm={d.deleteConfirm} />
              </form>
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
