import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SubmissionStatus } from "./types";

export type SubmissionType = "abstract" | "project";

export interface ListFilters {
  search?: string;
  faculty?: string;
  theme?: string;
  status?: SubmissionStatus;
  sort?: "newest" | "oldest" | "group" | "status";
  page?: number;
  pageSize?: number;
}

export interface SubmissionRow {
  id: string;
  type: SubmissionType;
  reference_code: string;
  status: SubmissionStatus;
  submitted_at: string;
  group_name: string;
  supervisor_name: string;
  whatsapp: string;
  word_count: number;
  locale: "en" | "ar";
  title?: string;
  video_url?: string | null;
  github_url?: string | null;
  faculties: { id: string; name_en: string; name_ar: string }[];
  theme: { id: string; title_en: string; title_ar: string; is_conference: boolean };
  leader: { student_id: string; full_name: string } | null;
  member_count: number;
  members?: { student_id: string; full_name: string; is_leader: boolean }[] | null;
  text?: string | null;
  admin_notes?: string | null;
}

export interface SubmissionDetail extends SubmissionRow {
  updated_at: string;
  team: { group_name: string; supervisor_name: string; whatsapp: string };
  members: { student_id: string; full_name: string; is_leader: boolean }[];
  history: { from_status: SubmissionStatus | null; to_status: SubmissionStatus; note: string | null; changed_at: string; changed_by: string | null }[];
  faculties: { id: string; name_en: string; name_ar: string; slug: string }[];
}

const UUID = /^[0-9a-f-]{36}$/i;

export function cleanFilters(input: Record<string, string | string[] | undefined>): ListFilters {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const status = one(input.status);
  const sort = one(input.sort);
  const page = Math.max(1, Number.parseInt(one(input.page), 10) || 1);
  return {
    search: one(input.q).slice(0, 100) || undefined,
    faculty: UUID.test(one(input.faculty)) ? one(input.faculty) : undefined,
    theme: UUID.test(one(input.theme)) ? one(input.theme) : undefined,
    status: ["submitted", "under_review", "accepted", "rejected", "needs_revision"].includes(status)
      ? (status as SubmissionStatus)
      : undefined,
    sort: ["newest", "oldest", "group", "status"].includes(sort) ? (sort as ListFilters["sort"]) : "newest",
    page,
    pageSize: 25,
  };
}

export async function listSubmissions(
  supabase: SupabaseClient,
  type: SubmissionType,
  f: ListFilters,
  opts: { full?: boolean; limit?: number; offset?: number } = {},
) {
  const pageSize = f.pageSize ?? 25;
  const { data, error } = await supabase.rpc("admin_list_submissions", {
    p_type: type,
    p_search: f.search ?? null,
    p_faculty: f.faculty ?? null,
    p_theme: f.theme ?? null,
    p_status: f.status ?? null,
    p_sort: f.sort ?? "newest",
    p_limit: opts.limit ?? pageSize,
    p_offset: opts.offset ?? ((f.page ?? 1) - 1) * pageSize,
    p_full: opts.full ?? false,
  });
  if (error) throw new Error(error.message);
  return data as { total: number; rows: SubmissionRow[] };
}

export async function getSubmission(supabase: SupabaseClient, type: SubmissionType, id: string) {
  if (!UUID.test(id)) return null;
  const { data, error } = await supabase.rpc("admin_get_submission", { p_type: type, p_id: id });
  if (error) throw new Error(error.message);
  return (data ?? null) as SubmissionDetail | null;
}

export interface DashboardStats {
  totals: {
    abstracts: number;
    projects: number;
    teams: number;
    students: number;
    faculties_participating: number;
    faculties_total: number;
    pending_review: number;
  };
  by_status: { abstract: Partial<Record<SubmissionStatus, number>>; project: Partial<Record<SubmissionStatus, number>> };
  by_faculty: { id: string; slug: string; name_en: string; name_ar: string; short_name_en: string | null; short_name_ar: string | null; abstracts: number; projects: number }[];
  daily: { day: string; abstracts: number; projects: number }[];
  recent: { type: SubmissionType; id: string; reference_code: string; group_name: string; status: SubmissionStatus; submitted_at: string; title: string | null }[];
}

export async function getDashboardStats(supabase: SupabaseClient, days = 60) {
  const { data, error } = await supabase.rpc("admin_dashboard_stats", { p_days: days });
  if (error) throw new Error(error.message);
  return data as DashboardStats;
}
