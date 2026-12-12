# IUSF 2027 — Architecture

## 1. Overview

```
 Browser (EN / AR)                       Vercel (Node.js)                                   Supabase
┌───────────────────┐   HTML/RSC   ┌──────────────────────────────┐   anon key + RLS   ┌──────────────────────────┐
│ Public pages      │◀────────────▶│ Next.js 16 App Router         │──────────────────▶│ PostgreSQL               │
│ Submission forms  │              │  • Server Components (pages)  │                    │  • tables + constraints  │
│ Admin dashboard   │  Server      │  • Server Actions (forms)     │  user JWT + RLS    │  • Row Level Security    │
│                   │  Actions ───▶│  • Route handlers (export,    │──────────────────▶│  • SQL functions (RPC)   │
└───────────────────┘              │    auth callbacks)            │  service role      │ Auth (admins only)       │
                                   │  • proxy.ts (locale, session) │──────────────────▶│ Storage (public-media)   │
                                   └──────────────────────────────┘ (submit_* only)    └──────────────────────────┘
```

- **No secrets reach the browser.** Client components never talk to Supabase directly; all reads and writes go through Server Components, Server Actions and Route Handlers.
- **Three trust levels**
  1. *anon* — public pages read published content (RLS filters unpublished rows).
  2. *authenticated admin* — the admin dashboard uses the signed-in user's JWT, so **RLS and SQL role checks** decide what they can read or change.
  3. *service role* — used only for `submit_abstract`, `submit_project`, `check_rate_limit` (not executable by browsers) and for creating admin accounts after the caller was verified as `super_admin`.

## 2. Technology

| Layer | Choice |
|---|---|
| Framework | Next.js 16.5 (App Router, Server Actions, `proxy.ts`), React 19, TypeScript (strict) |
| Styling | Tailwind CSS 4 with a small token set in `src/app/globals.css` |
| Fonts | Readex Pro (Latin + Arabic, variable), Newsreader italic / Noto Naskh Arabic for the tagline — self-hosted via Fontsource (no Google Fonts requests) |
| Data | Supabase PostgreSQL, Supabase Auth, Supabase Storage; `@supabase/supabase-js` + `@supabase/ssr` |
| Validation | Shared rules in `src/lib/validation/` (zod + custom), re-checked in PostgreSQL |
| Export | CSV (UTF-8 BOM, formula-injection safe) and Excel via ExcelJS |
| Tests | Vitest (unit, database/RLS), Playwright + Chrome (end-to-end) |
| Hosting | Vercel (Node runtime), Supabase (any region; Frankfurt recommended) |

Rendering model: `cacheComponents` is **off** and pages are `force-dynamic`. Content is admin-editable and must appear immediately; every request reads from Supabase (a handful of indexed queries per page, de-duplicated per request with React `cache()`).

## 3. Sitemap and routes

```
/                         → 307 to /en or /ar (cookie, then Accept-Language)
/[locale]                 Home: hero, date band, about + committee, 4 conference themes, 8 faculties, submission tracks + guidelines
/[locale]/faculties       Faculty index
/[locale]/faculties/[slug]  8 faculty pages (computers-it, engineering, physical-therapy, dentistry, pharmacy, nursing, business-economics, arts)
/[locale]/submit/abstract  Abstract form (?faculty=slug preselects)
/[locale]/submit/project   Project form
/[locale]/admin/login | forgot-password | reset-password
/[locale]/admin            Dashboard (stats, trend, by faculty, by status, latest)
/[locale]/admin/abstracts[/id]   List (search, filters, sort, bulk status, export) / detail (team, review, notes, history, delete)
/[locale]/admin/projects[/id]    Same for projects (multi-faculty filter, video/GitHub links)
/[locale]/admin/faculties[/id|/new]  Faculty pages, images, research themes
/[locale]/admin/conference-themes | content | committee | settings | users
/api/admin/export          CSV / XLSX (admin session required)
/auth/callback, /auth/confirm   Supabase e-mail link handlers
/sitemap.xml, /robots.txt, /icon.svg
```

The eight faculty tabs are rendered from the database in `SiteHeader` (second navigation row on tablet/desktop, list in the mobile menu).

## 4. Source layout

```
src/
  proxy.ts                     locale redirect, admin session refresh + sign-in gate
  app/
    [locale]/layout.tsx        <html lang dir>, fonts, metadata
    [locale]/(site)/…          public pages (header + footer layout)
    [locale]/admin/(auth)/…    sign-in, forgot/reset password
    [locale]/admin/(panel)/…   dashboard pages (role-aware shell)
    api/admin/export/route.ts  CSV/XLSX export
    auth/{callback,confirm}/route.ts
  actions/
    submit.ts                  public Server Actions: validation → honeypot/timing → rate limit → submit_* RPC
    admin/*.ts                 admin Server Actions (auth, submissions, content, users)
  components/{site,forms,admin,ui}/
  lib/
    i18n/                      config + complete EN/AR dictionaries (type-checked to match)
    supabase/                  public (anon), session (cookies), service-role, proxy clients
    data/                      typed queries (public + admin)
    validation/                shared rules (word count, phone, URLs, team rules)
    auth/admin.ts              role guards for pages and actions
    content.ts, format.ts, export.ts, action-state.ts
supabase/
  migrations/                  5 ordered, idempotent SQL files
  setup-all-in-one.sql         generated bundle for the SQL Editor
scripts/                       create-admin, bundle-migrations, local-postgres, run-e2e
tests/{unit,db,e2e}/
```

## 5. Database design

### Entity relationships

```
faculties 1───* themes (faculty_id NULL = conference-wide theme)
faculties 1───* abstract_submissions *───1 themes
faculties *───* project_submissions  (via project_faculties)   project_submissions *───1 themes
teams 1───1 abstract_submissions | project_submissions
teams 1───* team_members
submission_status_history  (audit trail per submission)
admin_users 1───1 auth.users
site_settings (singleton), content_blocks (bilingual CMS text), committee_members
private.rate_limit_hits (not exposed through the API)
```

### Tables (public schema)

| Table | Purpose | Key rules |
|---|---|---|
| `faculties` | 8 faculties, bilingual names, intros, page text, dean, icon, images, order, published | unique `slug` (kebab-case) |
| `themes` | research themes; conference themes when `faculty_id is null` | bilingual title/description/areas; `is_published`; `needs_review` + `review_note` + `source_ref` for provenance |
| `site_settings` | single row: names, tagline, dates, deadlines (Cairo time), open/closed, word limits, team size limits, mandatory links, contact, social, logos | check constraints on ranges |
| `content_blocks` | editable bilingual text (hero, about, guidelines, confirmation, footer…) | tokens like `{abstract_word_limit}` filled at render |
| `committee_members` | patronage and organising committee from the flyer | group `patron`/`committee` |
| `teams` | group name, supervisor, WhatsApp (normalised `+?digits`) | |
| `team_members` | student ID, full name, leader flag, position | **unique (team, lower(student_id))**, **partial unique index: one leader**, deferred trigger: **exactly one leader, ≥ 1 member** |
| `abstract_submissions` | one faculty, one theme, abstract text, word count, status, notes | trigger: theme belongs to the faculty or is a conference theme; unique `reference_code`, `idempotency_key`, `content_hash` |
| `project_submissions` | title, description, video URL, GitHub URL, theme, status | URL checks; deferred trigger: ≥ 1 faculty and theme belongs to one of them |
| `project_faculties` | many-to-many project ↔ faculty | PK (project, faculty) |
| `submission_status_history` | every status change with note, actor, time | written by functions |
| `admin_users` | role (`super_admin`/`editor`/`reviewer`), active flag | trigger: the last active super admin cannot be removed/demoted |

Status enum: `submitted`, `under_review`, `accepted`, `rejected`, `needs_revision`.

### Functions

| Function | Executable by | Purpose |
|---|---|---|
| `submit_abstract(jsonb)`, `submit_project(jsonb)` | service role only | full validation (deadline, open/closed, faculty/theme fit, word limits, team rules, URLs), atomic insert of team + members + submission + history, random reference `IUSF27-A/P-XXXXXX`, idempotent replay & content-duplicate detection |
| `check_rate_limit(key, max, window)` | service role only | fixed-window limiter (per hashed IP) |
| `admin_list_submissions(…)` | authenticated (admin check inside) | search (reference, group, supervisor, phone, any member ID/name), filters (faculty, theme, status), sort, paging, full export mode |
| `admin_get_submission`, `admin_set_status` (bulk + note), `admin_set_notes`, `admin_dashboard_stats` | authenticated (admin check inside) | review workflow and dashboard |
| `admin_delete_submission` | authenticated (super_admin check inside) | removes spam/test submissions |
| `private.is_admin()`, `private.has_admin_role(…)` | used by RLS policies | role checks (`SECURITY DEFINER`, fixed `search_path`) |

### Row Level Security summary

| Table | anon | reviewer | editor | super_admin |
|---|---|---|---|---|
| faculties / themes / committee | read published | read all | read + write | read + write (+ delete faculty) |
| site_settings / content_blocks | read | read | update | update (+ insert/delete blocks) |
| teams, team_members, submissions, history | — | read | read | read |
| submission writes | via `submit_*` (server) | status/notes via functions | same | same + delete |
| admin_users | — | own row | own row | all |
| storage `public-media` | read | read | upload/replace/delete | upload/replace/delete |

Grants are explicit (not reliant on platform defaults) and `EXECUTE` on submission functions is revoked from `anon`/`authenticated`.

## 6. Submission flow

```
Browser form ──(client validation, live)──▶ Server Action submitAbstract()
   1. env configured? service key present?
   2. honeypot empty and form open ≥ 2 s (bot check)
   3. settings: submissions open, deadline not passed
   4. shared validation (same rules as the browser)
   5. rate limit: 8 per 10 min per hashed IP (check_rate_limit)
   6. rpc submit_abstract(payload) ── PostgreSQL validates again, inserts atomically,
                                       deferred triggers re-check leader/faculty rules at COMMIT
   7. → { reference_code, duplicate } ──▶ confirmation screen (print / copy)
```

Duplicate protection: the form carries an idempotency key (UUID per form session); the button is disabled while sending; the database returns the original reference for a replay or for identical content.

Input preservation: the form saves a draft to `sessionStorage` on every change; switching language (full page load to `/ar/...`) or reloading restores it; it is cleared after a successful submission.

## 7. Authentication and authorisation

- Supabase Auth e-mail + password, only for organisers. Sessions are stored in HTTP-only cookies by `@supabase/ssr`.
- `proxy.ts` refreshes the session on `/[locale]/admin/*` and redirects anonymous visitors to the sign-in page.
- Every admin page calls `requireAdminPage()`; every admin Server Action calls `guardAction(roles)`; the database enforces the same roles again through RLS and the role checks inside the admin functions.
- Password reset: `/[locale]/admin/forgot-password` → Supabase e-mail → `/auth/confirm` (token hash) or `/auth/callback` (PKCE code) → `/[locale]/admin/reset-password`.

## 8. Internationalisation

- Locale-prefixed routes (`/en`, `/ar`); `<html lang dir>` set in the root layout; logical CSS properties (`ms-`, `ps-`, `start-`, `text-end`) so one layout mirrors correctly.
- UI strings: `src/lib/i18n/dictionaries/en.ts` and `ar.ts`; the Arabic file is typed against the English one, and a unit test checks identical keys, no empty strings, matching placeholders and Arabic script.
- Content: every database field exists in `_en` and `_ar` versions; `pick()` falls back to the other language if one is empty.
- Dates use Cairo time and Latin digits in both languages (consistent with reference numbers); charts keep a left-to-right time axis.

## 9. Design system

| Token | Value | Use |
|---|---|---|
| Navy ink | `#0b1f3a` | text, date band, footer |
| Forum blue | `#1c4a8f` / `#2a5fb0` | interactive, chart series 1 |
| Brass | `#b88a2e` (text `#8a6416`) | deadline, numerals, chart series 2 (validated pair) |
| Verdigris | `#237f74` | leader, success |
| Mist | `#f3f6fb` | alternate sections |

Signature elements taken from the flyer: the full-width navy **date band**, the italic serif **tagline**, the numbered **conference themes**. The hero's "faculty constellation" links all eight faculties to the forum and to each other (the interdisciplinary idea behind multi-faculty projects); it is the only ambient motion and respects `prefers-reduced-motion`.

The university logo is **not redrawn**: a text wordmark is used until an admin uploads the official files (Settings → University logo).

## 10. Configuration points (no code changes needed)

Dates, deadlines, open/closed, word limits, team-size limits, mandatory video/GitHub links, contact details, social links, logos, all website text, faculties, themes, committee, admin users — all in the dashboard.

Code-level constants: rate limit (`src/actions/submit.ts`), minimum fill time (2 s), minimum text length (10 words, `MIN_TEXT_WORDS`), technical team cap (50).
