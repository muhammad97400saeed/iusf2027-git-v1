import { NextResponse, type NextRequest } from "next/server";
import { createSessionClient } from "@/lib/supabase/server";

/**
 * Supabase Auth redirect target (password-recovery and invitation e-mails).
 * Exchanges the one-time code for a session cookie, then continues to `next`.
 * Add <site>/auth/callback to Supabase → Authentication → URL Configuration.
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const nextParam = url.searchParams.get("next") ?? "/en/admin";
  const next = /^\/(en|ar)\/admin(\/|$)/.test(nextParam) ? nextParam : "/en/admin";
  const locale = next.slice(1, 3);

  if (code) {
    const supabase = await createSessionClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, url.origin));
  }
  return NextResponse.redirect(new URL(`/${locale}/admin/reset-password`, url.origin));
}
