import { notFound } from "next/navigation";
import { isLocale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n";
import { requireAdminPage, SUPER_ROLES, type AdminUser } from "@/lib/auth/admin";
import { Forbidden, PageHeader } from "@/components/admin/AdminShell";
import { UsersManager } from "@/components/admin/Editors";

export default async function UsersAdmin({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale).admin;
  const { supabase, allowed, user } = await requireAdminPage(locale, SUPER_ROLES);
  if (!allowed) return <Forbidden message={t.errors.forbidden} />;
  const { data } = await supabase.from("admin_users").select("user_id, email, full_name, role, is_active").order("created_at");
  return (
    <>
      <PageHeader title={t.users.title} intro={t.users.intro} />
      <UsersManager locale={locale} users={(data ?? []) as AdminUser[]} currentUserId={user?.id ?? ""} t={t} />
    </>
  );
}
