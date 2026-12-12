"use server";

import { redirect } from "next/navigation";
import { createSessionClient } from "@/lib/supabase/server";
import { getDictionary } from "@/lib/i18n";
import { env } from "@/lib/env";
import { failed, done, localeOf, str, type ActionState } from "@/lib/action-state";

function safeNext(next: string, locale: string) {
  return next.startsWith(`/${locale}/admin`) && !next.startsWith("//") ? next : `/${locale}/admin`;
}

export async function signIn(_prev: ActionState, form: FormData): Promise<ActionState> {
  const locale = localeOf(form);
  const t = getDictionary(locale).admin.login;
  const email = str(form, "email", 320);
  const password = String(form.get("password") ?? "");
  if (!email || !password) return failed(t.invalid);
  const supabase = await createSessionClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    return failed(error.status === 429 ? t.rateLimited : t.invalid);
  }
  redirect(safeNext(str(form, "next", 500), locale));
}

export async function signOut(form: FormData) {
  const locale = localeOf(form);
  const supabase = await createSessionClient();
  await supabase.auth.signOut();
  redirect(`/${locale}/admin/login`);
}

export async function requestPasswordReset(_prev: ActionState, form: FormData): Promise<ActionState> {
  const locale = localeOf(form);
  const t = getDictionary(locale).admin.forgot;
  const email = str(form, "email", 320);
  if (email) {
    const supabase = await createSessionClient();
    // Always answer the same way, whether or not the account exists.
    await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${env.siteUrl}/auth/callback?next=${encodeURIComponent(`/${locale}/admin/reset-password`)}`,
    });
  }
  return done(t.sent);
}

export async function updatePassword(_prev: ActionState, form: FormData): Promise<ActionState> {
  const locale = localeOf(form);
  const t = getDictionary(locale).admin.reset;
  const password = String(form.get("password") ?? "");
  const confirm = String(form.get("confirm") ?? "");
  if (password.length < 10) return failed(t.tooShort, { password: t.tooShort });
  if (password !== confirm) return failed(t.mismatch, { confirm: t.mismatch });
  const supabase = await createSessionClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return failed(t.expired);
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return failed(error.message);
  return done(t.done);
}
