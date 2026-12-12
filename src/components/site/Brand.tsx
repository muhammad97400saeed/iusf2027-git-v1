import Link from "next/link";
import type { Locale } from "@/lib/i18n/config";
import type { SiteSettings } from "@/lib/data/types";

/**
 * University identity + forum mark. Uses the official logo once an admin
 * uploads it (Settings → University logo); until then the university name is
 * set as text — no logo is redrawn or invented.
 */
export function Brand({ locale, settings, tone = "dark" }: { locale: Locale; settings: SiteSettings; tone?: "dark" | "light" }) {
  const university = locale === "ar" ? settings.university_name_ar : settings.university_name_en;
  const logo = tone === "light" ? settings.logo_light_url ?? settings.logo_url : settings.logo_url;
  const text = tone === "light" ? "text-white" : "text-ink";
  const sub = tone === "light" ? "text-navy-200" : "text-muted";
  return (
    <Link href={`/${locale}`} className={`flex items-center gap-3 ${text}`}>
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logo} alt={university} className="h-10 w-auto max-w-[11rem] object-contain" />
      ) : (
        <span className={`hidden text-sm leading-tight sm:block ${sub}`}>
          {university.split(" ").length > 1 && locale === "en" ? (
            <>
              {university.split(" ").slice(0, -1).join(" ")}
              <br />
              {university.split(" ").slice(-1)}
            </>
          ) : (
            university
          )}
        </span>
      )}
      <span className={`h-8 w-px ${tone === "light" ? "bg-navy-700" : "bg-line"} hidden sm:block`} aria-hidden="true" />
      <span className="text-lg font-semibold tracking-tight ltr-isolate">{settings.short_name}</span>
    </Link>
  );
}
