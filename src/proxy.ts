import { NextResponse, type NextRequest } from "next/server";
import { LOCALE_COOKIE, defaultLocale, isLocale, type Locale } from "@/lib/i18n/config";
import { refreshSession } from "@/lib/supabase/proxy-session";
import { isSupabaseConfigured } from "@/lib/env";

/** Admin pages reachable without a session. */
const PUBLIC_ADMIN_PAGES = new Set(["login", "forgot-password", "reset-password"]);

function preferredLocale(request: NextRequest): Locale {
  const fromCookie = request.cookies.get(LOCALE_COOKIE)?.value;
  if (isLocale(fromCookie)) return fromCookie;
  const header = request.headers.get("accept-language") ?? "";
  const ranked = header
    .split(",")
    .map((part) => {
      const [tag, q] = part.trim().split(";q=");
      return { tag: tag.toLowerCase(), q: q ? Number(q) : 1 };
    })
    .filter((x) => x.tag)
    .sort((a, b) => b.q - a.q);
  for (const { tag } of ranked) {
    if (tag.startsWith("ar")) return "ar";
    if (tag.startsWith("en")) return "en";
  }
  return defaultLocale;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const segments = pathname.split("/");
  const locale = segments[1];

  // 1. Every page lives under /en or /ar.
  if (!isLocale(locale)) {
    const url = request.nextUrl.clone();
    url.pathname = `/${preferredLocale(request)}${pathname === "/" ? "" : pathname}`;
    return NextResponse.redirect(url);
  }

  let response = NextResponse.next({ request });

  // 2. Admin area: refresh the auth session and require sign-in.
  if (segments[2] === "admin" && isSupabaseConfigured()) {
    const { user, response: refreshed } = await refreshSession(request);
    response = refreshed;
    if (!user && !PUBLIC_ADMIN_PAGES.has(segments[3] ?? "")) {
      const url = request.nextUrl.clone();
      url.pathname = `/${locale}/admin/login`;
      url.search = `?next=${encodeURIComponent(pathname)}`;
      const redirect = NextResponse.redirect(url);
      for (const cookie of refreshed.cookies.getAll()) redirect.cookies.set(cookie);
      return redirect;
    }
  }

  // 3. Remember the chosen language for the next visit to "/".
  if (request.cookies.get(LOCALE_COOKIE)?.value !== locale) {
    response.cookies.set(LOCALE_COOKIE, locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/|api/|auth/|favicon.ico|icon|apple-icon|robots.txt|sitemap.xml|.*\\..*).*)"],
};
