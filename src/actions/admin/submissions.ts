"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { guardAction, SUPER_ROLES } from "@/lib/auth/admin";
import { getDictionary } from "@/lib/i18n";
import { format } from "@/lib/i18n/config";
import { SUBMISSION_STATUSES, type SubmissionStatus } from "@/lib/data/types";
import { done, failed, localeOf, str, type ActionState } from "@/lib/action-state";

const UUID = /^[0-9a-f-]{36}$/i;
const typeOf = (form: FormData) => (str(form, "type") === "project" ? "project" : "abstract");

export async function setStatus(_prev: ActionState, form: FormData): Promise<ActionState> {
  const locale = localeOf(form);
  const t = getDictionary(locale).admin;
  const guard = await guardAction();
  if (!guard.ok) return failed(t.errors.forbidden);
  const type = typeOf(form);
  const ids = form.getAll("ids").map(String).filter((id) => UUID.test(id)).slice(0, 500);
  const status = str(form, "status") as SubmissionStatus;
  if (!ids.length || !SUBMISSION_STATUSES.includes(status)) return failed(t.errors.validation);
  const { data, error } = await guard.supabase.rpc("admin_set_status", {
    p_type: type,
    p_ids: ids,
    p_status: status,
    p_note: str(form, "note", 2000) || null,
  });
  if (error) return failed(error.code === "42501" ? t.errors.forbidden : t.errors.generic);
  revalidatePath(`/${locale}/admin`, "layout");
  return ids.length === 1 && form.get("single") === "1"
    ? done(t.detail.statusSaved)
    : done(format(t.submissions.statusUpdated, { n: Number(data ?? 0) }));
}

export async function setNotes(_prev: ActionState, form: FormData): Promise<ActionState> {
  const locale = localeOf(form);
  const t = getDictionary(locale).admin;
  const guard = await guardAction();
  if (!guard.ok) return failed(t.errors.forbidden);
  const id = str(form, "id");
  if (!UUID.test(id)) return failed(t.errors.validation);
  const { error } = await guard.supabase.rpc("admin_set_notes", { p_type: typeOf(form), p_id: id, p_notes: str(form, "notes", 5000) });
  if (error) return failed(t.errors.generic);
  revalidatePath(`/${locale}/admin`, "layout");
  return done(t.detail.notesSaved);
}

export async function deleteSubmission(form: FormData) {
  const locale = localeOf(form);
  const guard = await guardAction(SUPER_ROLES);
  const type = typeOf(form);
  const id = str(form, "id");
  if (guard.ok && UUID.test(id)) {
    await guard.supabase.rpc("admin_delete_submission", { p_type: type, p_id: id });
    revalidatePath(`/${locale}/admin`, "layout");
  }
  redirect(`/${locale}/admin/${type === "project" ? "projects" : "abstracts"}`);
}
