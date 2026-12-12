"use client";

import Link from "next/link";
import { useState } from "react";
import { Crown, ExternalLink } from "lucide-react";
import { ActionForm, SubmitButton } from "./ActionForm";
import { StatusBadge } from "./StatusBadge";
import { setStatus } from "@/actions/admin/submissions";
import { format } from "@/lib/i18n/config";
import { SUBMISSION_STATUSES, type SubmissionStatus } from "@/lib/data/types";
import type { Dictionary } from "@/lib/i18n/dictionaries/en";

export interface TableRow {
  id: string;
  reference: string;
  group: string;
  faculties: string;
  theme: string;
  isConferenceTheme: boolean;
  title?: string;
  leader: string;
  members: number;
  status: SubmissionStatus;
  submitted: string;
  video?: string | null;
  github?: string | null;
}

export function SubmissionTable({
  type,
  locale,
  rows,
  t,
  statuses,
}: {
  type: "abstract" | "project";
  locale: string;
  rows: TableRow[];
  t: Dictionary["admin"];
  statuses: Dictionary["statuses"];
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const c = t.submissions.columns;
  const all = rows.length > 0 && selected.length === rows.length;
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const base = `/${locale}/admin/${type === "project" ? "projects" : "abstracts"}`;

  return (
    <div className="card overflow-hidden">
      <ActionForm action={setStatus} locale={locale} hidden={{ type }} messagePosition="top" className="border-b border-line bg-navy-50/60 p-3">
        {selected.map((id) => (
          <input key={id} type="hidden" name="ids" value={id} />
        ))}
        <div className="flex flex-wrap items-end gap-3">
          <p className="min-h-10 py-2 text-sm font-medium text-navy-900" aria-live="polite">
            {format(t.submissions.selected, { n: selected.length })}
          </p>
          <label className="text-sm">
            <span className="sr-only">{t.submissions.setStatus}</span>
            <select name="status" className="input !min-h-10 !py-1.5 text-sm" defaultValue="under_review" disabled={!selected.length}>
              {SUBMISSION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t.submissions.setStatus} {statuses[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-48 flex-1 text-sm">
            <span className="sr-only">{t.submissions.noteOptional}</span>
            <input name="note" className="input !min-h-10 !py-1.5 text-sm" placeholder={t.submissions.noteOptional} disabled={!selected.length} />
          </label>
          {selected.length > 0 && <SubmitButton className="btn btn-primary btn-sm">{t.submissions.apply}</SubmitButton>}
        </div>
      </ActionForm>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[960px] text-sm">
          <thead className="bg-white text-muted">
            <tr className="border-b border-line">
              <th className="w-10 px-3 py-3">
                <input
                  type="checkbox"
                  className="size-4 accent-navy-700"
                  aria-label={t.submissions.selectAll}
                  checked={all}
                  onChange={() => setSelected(all ? [] : rows.map((r) => r.id))}
                />
              </th>
              <th className="px-3 py-3 text-start font-medium">{c.reference}</th>
              <th className="px-3 py-3 text-start font-medium">{type === "project" ? c.title : c.group}</th>
              <th className="px-3 py-3 text-start font-medium">{type === "project" ? c.faculties : c.faculty}</th>
              <th className="px-3 py-3 text-start font-medium">{c.theme}</th>
              <th className="px-3 py-3 text-start font-medium">{c.leader}</th>
              <th className="px-3 py-3 text-end font-medium">{c.members}</th>
              {type === "project" && <th className="px-3 py-3 text-start font-medium">{c.links}</th>}
              <th className="px-3 py-3 text-start font-medium">{c.status}</th>
              <th className="px-3 py-3 text-start font-medium">{c.submitted}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={`border-b border-line last:border-0 hover:bg-navy-50/50 ${selected.includes(r.id) ? "bg-navy-50" : ""}`}>
                <td className="px-3 py-3">
                  <input
                    type="checkbox"
                    className="size-4 accent-navy-700"
                    aria-label={`${c.select} ${r.reference}`}
                    checked={selected.includes(r.id)}
                    onChange={() => toggle(r.id)}
                  />
                </td>
                <td className="whitespace-nowrap px-3 py-3">
                  <Link href={`${base}/${r.id}`} className="font-medium text-navy-700 underline-offset-4 hover:underline ltr-isolate">
                    {r.reference}
                  </Link>
                </td>
                <td className="max-w-56 px-3 py-3">
                  <span className="block truncate font-medium text-ink" title={r.title ?? r.group}>{r.title ?? r.group}</span>
                  {r.title && <span className="block truncate text-xs text-muted">{r.group}</span>}
                </td>
                <td className="max-w-52 px-3 py-3 text-muted">
                  <span className="line-clamp-2">{r.faculties}</span>
                </td>
                <td className="max-w-64 px-3 py-3 text-muted">
                  <span className="line-clamp-2" title={r.theme}>{r.theme}</span>
                </td>
                <td className="max-w-44 px-3 py-3">
                  <span className="flex items-center gap-1.5">
                    <Crown className="size-3.5 shrink-0 text-verdigris-600" aria-hidden="true" />
                    <span className="truncate">{r.leader}</span>
                  </span>
                </td>
                <td className="px-3 py-3 text-end tabular-nums">{r.members}</td>
                {type === "project" && (
                  <td className="whitespace-nowrap px-3 py-3">
                    <span className="flex gap-3">
                      {r.video && (
                        <a href={r.video} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-navy-700 hover:underline">
                          Video <ExternalLink className="size-3" aria-hidden="true" />
                        </a>
                      )}
                      {r.github && (
                        <a href={r.github} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-navy-700 hover:underline">
                          GitHub <ExternalLink className="size-3" aria-hidden="true" />
                        </a>
                      )}
                    </span>
                  </td>
                )}
                <td className="px-3 py-3">
                  <StatusBadge status={r.status} label={statuses[r.status]} />
                </td>
                <td className="whitespace-nowrap px-3 py-3 text-muted">{r.submitted}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
