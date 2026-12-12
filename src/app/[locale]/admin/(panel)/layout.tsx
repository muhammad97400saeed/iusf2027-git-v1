import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { isLocale, format } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n";
import { requireAdminPage } from "@/lib/auth/admin";
import { AdminShell } from "@/components/admin/AdminShell";
import { signOut } from "@/actions/admin/auth";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function PanelLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  const ctx = await requireAdminPage(locale);

  if (!ctx.admin) {
    return (
      <main id="main" className="flex min-h-dvh items-center justify-center bg-navy-950 px-4">
        <div className="w-full max-w-md rounded-lg bg-white p-8">
          <h1 className="text-xl font-semibold text-navy-900">{t.admin.noAccess.title}</h1>
          <p className="mt-3 text-sm text-muted">{format(t.admin.noAccess.text, { email: ctx.user?.email ?? "" })}</p>
          <form action={signOut} className="mt-6">
            <input type="hidden" name="locale" value={locale} />
            <button type="submit" className="btn btn-secondary">{t.common.signOut}</button>
          </form>
        </div>
      </main>
    );
  }

  return (
    <AdminShell
      locale={locale}
      role={ctx.admin.role}
      name={ctx.admin.full_name || ctx.admin.email}
      t={t.admin}
      common={t.common}
      signOutAction={signOut}
    >
      {children}
    </AdminShell>
  );
}
