import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createSessionClient } from "@/lib/supabase/server";
import type { AdminRole } from "@/lib/data/types";
import type { Locale } from "@/lib/i18n/config";

export interface AdminUser {
  user_id: string;
  email: string;
  full_name: string | null;
  role: AdminRole;
  is_active: boolean;
}

/** Current Supabase user + their admin_users row (null if not an admin). */
export const getAdminContext = cache(async () => {
  const supabase = await createSessionClient();
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user) return { supabase, user: null, admin: null as AdminUser | null };
  const { data: admin } = await supabase
    .from("admin_users")
    .select("user_id, email, full_name, role, is_active")
    .eq("user_id", user.id)
    .maybeSingle();
  return { supabase, user, admin: admin && admin.is_active ? (admin as AdminUser) : null };
});

/** For admin pages: redirects to sign-in when there is no session. */
export async function requireAdminPage(locale: Locale, roles?: AdminRole[]) {
  const ctx = await getAdminContext();
  if (!ctx.user) redirect(`/${locale}/admin/login`);
  const allowed = Boolean(ctx.admin && (!roles || roles.includes(ctx.admin.role)));
  return { ...ctx, allowed };
}

export type ActionGuard =
  | { ok: true; supabase: Awaited<ReturnType<typeof createSessionClient>>; admin: AdminUser }
  | { ok: false };

/** For server actions: verifies the caller is an active admin with one of `roles`. */
export async function guardAction(roles?: AdminRole[]): Promise<ActionGuard> {
  const ctx = await getAdminContext();
  if (!ctx.user || !ctx.admin) return { ok: false };
  if (roles && !roles.includes(ctx.admin.role)) return { ok: false };
  return { ok: true, supabase: ctx.supabase, admin: ctx.admin };
}

export const CONTENT_ROLES: AdminRole[] = ["super_admin", "editor"];
export const SUPER_ROLES: AdminRole[] = ["super_admin"];
