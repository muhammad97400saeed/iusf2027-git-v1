"use server";

import { revalidatePath } from "next/cache";
import { guardAction, SUPER_ROLES } from "@/lib/auth/admin";
import { createServiceClient } from "@/lib/supabase/admin";
import { getDictionary } from "@/lib/i18n";
import { ADMIN_ROLES, type AdminRole } from "@/lib/data/types";
import { done, failed, localeOf, str, type ActionState } from "@/lib/action-state";

const roleOf = (v: string): AdminRole => ((ADMIN_ROLES as string[]).includes(v) ? (v as AdminRole) : "reviewer");

export async function createAdmin(_prev: ActionState, form: FormData): Promise<ActionState> {
  const locale = localeOf(form);
  const t = getDictionary(locale).admin;
  const guard = await guardAction(SUPER_ROLES);
  if (!guard.ok) return failed(t.errors.forbidden);
  const service = createServiceClient();
  if (!service) return failed(t.users.serviceKeyMissing);

  const email = str(form, "email", 320).toLowerCase();
  const fullName = str(form, "full_name", 200);
  const password = String(form.get("password") ?? "");
  const role = roleOf(str(form, "role"));
  const errors: Record<string, string> = {};
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errors.email = t.errors.validation;
  if (password.length < 10) errors.password = t.users.passwordHint;
  if (Object.keys(errors).length) return failed(t.errors.validation, errors);

  let userId: string | null = null;
  const created = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (created.data.user) {
    userId = created.data.user.id;
  } else {
    // Existing account: find it and grant access instead of failing.
    const list = await service.auth.admin.listUsers({ page: 1, perPage: 1000 });
    userId = list.data?.users.find((u) => u.email?.toLowerCase() === email)?.id ?? null;
    if (!userId) return failed(created.error?.message ?? t.errors.generic);
  }

  // Insert as the signed-in super admin so RLS stays the gatekeeper.
  const { error } = await guard.supabase.from("admin_users").upsert(
    { user_id: userId, email, full_name: fullName || null, role, is_active: true, created_by: guard.admin.user_id },
    { onConflict: "user_id" },
  );
  if (error) return failed(error.code === "42501" ? t.errors.forbidden : t.errors.generic);
  revalidatePath(`/${locale}/admin/users`);
  return done(created.data.user ? t.users.created : t.users.exists, { created: true });
}

export async function updateAdmin(_prev: ActionState, form: FormData): Promise<ActionState> {
  const locale = localeOf(form);
  const t = getDictionary(locale).admin;
  const guard = await guardAction(SUPER_ROLES);
  if (!guard.ok) return failed(t.errors.forbidden);
  const userId = str(form, "user_id");
  const intent = str(form, "intent");
  let result;
  if (intent === "remove") {
    result = await guard.supabase.from("admin_users").delete().eq("user_id", userId).select("user_id");
  } else {
    const patch: Record<string, unknown> = {};
    if (intent === "role") patch.role = roleOf(str(form, "role"));
    if (intent === "activate") patch.is_active = true;
    if (intent === "deactivate") patch.is_active = false;
    result = await guard.supabase.from("admin_users").update(patch).eq("user_id", userId).select("user_id");
  }
  if (result.error) {
    return failed(/last active super_admin/.test(result.error.message) ? t.users.lastSuperAdmin : t.errors.generic);
  }
  revalidatePath(`/${locale}/admin/users`);
  return done(t.users.updated);
}
