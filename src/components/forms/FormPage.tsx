import Link from "next/link";
import { CalendarClock } from "lucide-react";
import { SubmissionForm } from "./SubmissionForm";
import { RichText } from "@/components/ui/RichText";
import { format, pick, type Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n";
import { getContent, getFaculties, getSettings, getThemes } from "@/lib/data/public";
import { toFormSettings } from "@/lib/data/types";
import { contentText } from "@/lib/content";
import { formatDeadline, isPast } from "@/lib/format";

/** Server wrapper shared by the abstract and project submission pages. */
export async function FormPage({
  kind,
  locale,
  facultySlug,
}: {
  kind: "abstract" | "project";
  locale: Locale;
  facultySlug?: string;
}) {
  const t = getDictionary(locale);
  const [settings, faculties, themes, content] = await Promise.all([getSettings(), getFaculties(), getThemes(), getContent()]);
  const deadline = kind === "abstract" ? settings.abstract_deadline : settings.project_deadline ?? settings.abstract_deadline;
  const closed = !settings.submissions_open || isPast(deadline);
  const preselect = facultySlug ? faculties.find((f) => f.slug === facultySlug)?.id ?? null : null;
  const title = kind === "abstract" ? t.forms.abstractTitle : t.forms.projectTitle;
  const other = kind === "abstract" ? "project" : "abstract";

  return (
    <div className="bg-navy-50/60 pb-8">
      <div className="border-b border-line bg-white">
        <div className="container-page flex flex-col gap-4 py-10 md:flex-row md:items-end md:justify-between md:py-12">
          <div>
            <h1 className="text-3xl font-semibold text-navy-900 md:text-4xl">{title}</h1>
            {deadline && (
              <p className="mt-3 inline-flex items-center gap-2 text-md font-medium text-brass-600">
                <CalendarClock className="size-5" aria-hidden="true" />
                {format(t.forms.deadlineNote, { date: formatDeadline(deadline, locale, true) })}
              </p>
            )}
          </div>
          <Link href={`/${locale}/submit/${other}`} className="text-sm font-medium text-navy-700 underline underline-offset-4">
            {kind === "abstract" ? t.home.ctaProject : t.home.ctaAbstract}
          </Link>
        </div>
      </div>
      <div className="container-page max-w-4xl py-10">
        {closed ? (
          <div className="card p-8" role="status">
            <h2 className="text-xl font-semibold text-navy-900">{t.forms.closedTitle}</h2>
            <RichText text={contentText(content, "submissions.closed_message", locale, settings)} className="prose-body mt-3 text-muted" />
          </div>
        ) : (
          <SubmissionForm
            kind={kind}
            locale={locale}
            settings={toFormSettings(settings)}
            faculties={faculties.map((f) => ({
              id: f.id,
              slug: f.slug,
              name: pick(f, "name", locale),
              shortName: pick(f, "short_name", locale) || pick(f, "name", locale),
              icon: f.icon,
            }))}
            themes={themes.map((th) => ({ id: th.id, faculty_id: th.faculty_id, title: pick(th, "title", locale) }))}
            preselectFacultyId={preselect}
            intro={contentText(content, kind === "abstract" ? "form.abstract_intro" : "form.project_intro", locale, settings)}
            nextSteps={contentText(content, "confirmation.next_steps", locale, settings)}
            t={{ forms: t.forms, errors: t.errors, common: t.common }}
          />
        )}
      </div>
    </div>
  );
}
