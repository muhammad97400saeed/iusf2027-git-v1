"use client";

import { ActionForm, SubmitButton } from "./ActionForm";
import { setNotes, setStatus } from "@/actions/admin/submissions";
import { SUBMISSION_STATUSES, type SubmissionStatus } from "@/lib/data/types";
import type { Dictionary } from "@/lib/i18n/dictionaries/en";

export function StatusForm({
  type,
  id,
  current,
  locale,
  t,
  statuses,
}: {
  type: string;
  id: string;
  current: SubmissionStatus;
  locale: string;
  t: Dictionary["admin"]["detail"];
  statuses: Dictionary["statuses"];
}) {
  return (
    <ActionForm action={setStatus} locale={locale} hidden={{ type, ids: id, single: "1" }} resetOnSuccess className="space-y-3">
      <label className="block text-sm">
        <span className="field-label text-sm">{t.status}</span>
        <select name="status" defaultValue={current} className="input" key={current}>
          {SUBMISSION_STATUSES.map((s) => (
            <option key={s} value={s}>{statuses[s]}</option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        <span className="field-label text-sm">{t.note}</span>
        <textarea name="note" rows={2} maxLength={2000} className="input !min-h-0" />
      </label>
      <SubmitButton className="btn btn-primary w-full">{t.saveStatus}</SubmitButton>
    </ActionForm>
  );
}

export function NotesForm({ type, id, notes, locale, t }: { type: string; id: string; notes: string; locale: string; t: Dictionary["admin"]["detail"] }) {
  return (
    <ActionForm action={setNotes} locale={locale} hidden={{ type, id }} className="space-y-3">
      <label className="block text-sm">
        <span className="field-label text-sm">{t.notes}</span>
        <textarea name="notes" rows={4} maxLength={5000} defaultValue={notes} className="input !min-h-0" />
        <span className="field-hint">{t.notesHint}</span>
      </label>
      <SubmitButton className="btn btn-secondary w-full">{t.saveNotes}</SubmitButton>
    </ActionForm>
  );
}

export function DeleteSubmissionButton({ label, confirm }: { label: string; confirm: string }) {
  return (
    <button
      type="submit"
      className="btn btn-danger w-full"
      onClick={(e) => {
        if (!window.confirm(confirm)) e.preventDefault();
      }}
    >
      {label}
    </button>
  );
}
