# IUSF 2027 — Testing Report

**Date:** 12 December 2026 · **Build:** Next.js 16.5.1, React 19.3, Supabase JS 2.120, PostgreSQL 16 · **Result: all automated checks pass.**

| Check | Command | Result |
|---|---|---|
| TypeScript (strict) | `npm run typecheck` | ✅ 0 errors |
| ESLint (Next.js + React Compiler rules) | `npm run lint` | ✅ 0 problems |
| Production build | `npm run build` | ✅ succeeds (also succeeds with **no** environment variables set) |
| Unit tests | `npm test` | ✅ **51 / 51** |
| Database & RLS tests | `npm run test:db` | ✅ **57 / 57** |
| End-to-end browser tests | `npm run test:e2e` | ✅ **23 / 23** |
| Accessibility scan (axe-core, WCAG 2.1 A/AA) | `npm run test:a11y` | ✅ **0 violations** on 11 pages (EN + AR, public + admin) |
| Dependency audit (`npm audit --omit=dev`) | — | ⚠️ 5 *moderate* advisories, see §6 |

## 1. Test environment — what was real and what was emulated

| Component | In these tests |
|---|---|
| Next.js application | **Real** production build (`next build` + `next start`) |
| `@supabase/supabase-js` / `@supabase/ssr` | **Real** libraries, unchanged code paths |
| PostgreSQL schema, constraints, triggers, functions, **Row Level Security**, grants | **Real** — PostgreSQL 16 with the five project migrations applied |
| Supabase roles (`anon`, `authenticated`, `service_role`), `auth.uid()`, storage tables | Emulated in `tests/db/supabase-stub.sql` (same names and semantics as Supabase) |
| Supabase HTTP APIs (PostgREST, GoTrue auth, Storage) | **Emulated** by `tests/e2e/supabase-shim.mjs`: each request runs in a transaction as the JWT's role with `request.jwt.claims` set — exactly how PostgREST applies RLS |
| Browser | Google Chrome (headless) via Playwright |

The real Supabase CLI (Docker) and the PostgREST/GoTrue binaries could not be downloaded in the build environment, hence the HTTP emulation. Everything security-relevant (RLS, grants, SQL validation) ran on real PostgreSQL. **Not covered automatically:** real e-mail delivery (password reset), Vercel hosting, DNS/HTTPS. These are covered by the manual checklist in `DEPLOYMENT_GUIDE.md §15`, which should be run once on the production project.

## 2. Acceptance criteria (brief §12) → evidence

### Website
| Criterion | Evidence | Status |
|---|---|---|
| All eight faculty pages work | E2E *All eight faculty pages…* opens every tab in EN and AR and counts themes (6/5/0/0/4/0/8/0) | ✅ |
| All navigation links work | E2E *Footer and navigation links resolve* requests every internal link (200) | ✅ |
| Faculty themes display correctly | Same test + unit/DB counts (27 themes: 4 conference + 23 faculty) | ✅ |
| Arabic and English layouts work | E2E checks `lang`/`dir`, Arabic form submission, Arabic admin list; screenshots 01, 04, 10, 11, 27 | ✅ |
| Mobile layouts are responsive | E2E at 390 px and 820 px: no horizontal overflow on 5 pages; screenshots 02, 06 | ✅ |

### Abstract form
| Criterion | Evidence | Status |
|---|---|---|
| Exactly one faculty | E2E: radio group, checking a second faculty unchecks the first; DB test rejects unknown faculty | ✅ |
| Abstract ≤ 250 words | E2E counter (251 → "1 words over the limit"); unit + DB: 251 refused, exactly 250 (Arabic, mixed whitespace) accepted; JS and SQL word counters proven identical | ✅ |
| Dynamic team members | E2E add ×2 / remove / leader moves | ✅ |
| Exactly one team leader | E2E radio group; unit + DB: 0 and 2 leaders refused; DB direct insert of 2 leaders → unique violation; 0 leaders → commit-time trigger error | ✅ |
| Duplicate student IDs rejected | E2E inline error; unit + DB (case-insensitive) | ✅ |
| Data saved in Supabase | E2E verifies the row, team, 3 members, leader name, normalised WhatsApp, word count in PostgreSQL | ✅ |

### Project form
| Criterion | Evidence | Status |
|---|---|---|
| Multiple faculties | E2E: 2 faculties saved in `project_faculties`; themes of both offered, others not | ✅ |
| Dynamic team / one leader | Same components and DB rules as abstracts | ✅ |
| Video and GitHub URLs validated | E2E: invalid values refused, `youtu.be/…` and `github.com/…/x.git` normalised; unit + DB tests; mandatory switch tested | ✅ |
| Data saved in Supabase | E2E checks URLs and faculties in PostgreSQL | ✅ |

### Admin
| Criterion | Evidence | Status |
|---|---|---|
| Admin can manage faculty themes | E2E editor adds a theme → visible on the faculty page and in the form → unpublishes → hidden | ✅ |
| Admin can review abstracts and projects | E2E reviewer changes status with note; history row with reviewer id verified | ✅ |
| Filters and search work | E2E search by member name, status filter (empty state), faculty filter on projects; DB test for search by reference / leader | ✅ |
| Status changes persist | Verified in PostgreSQL | ✅ |
| Exports work | E2E CSV (Arabic + English text) and Excel (valid XLSX, Arabic RTL sheets, members sheet) | ✅ |
| Unauthorised users cannot access admin functionality | E2E: redirect to login, wrong password, non-admin account → "No admin access", export API → 403, reviewer → settings forbidden; DB: anon/non-admin/inactive admin blocked from every table and function | ✅ |

### Production
| Criterion | Evidence | Status |
|---|---|---|
| Build succeeds | `next build` ✅ | ✅ |
| TypeScript checks pass | `tsc --noEmit` ✅ | ✅ |
| No critical runtime errors | E2E run with no server errors; error boundaries for failures | ✅ |
| No broken routes | link crawl + 404 test | ✅ |
| No exposed secrets | service key only read in `src/lib/env.ts` (throws if called in a browser) and server modules marked `server-only`; `.env*` git-ignored; grep shows no key in client code | ✅ |
| Supabase RLS policies verified | 57 database tests (§4) | ✅ |
| Vercel deployment configuration valid | standard Next.js project, no custom build settings, Node runtime, `serverExternalPackages` for ExcelJS; verified build without env vars | ✅ (live deploy is a manual step) |

## 3. Unit tests (51) — `tests/unit`

- **text.test.ts** — word counting (empty, whitespace, Arabic, mixed, NBSP, zero-width, exactly 250), phone normalisation, wa.me links (+20 for local numbers), GitHub/URL normalisation.
- **schemas.test.ts** — shared form validation: valid abstract; conference theme for any faculty; 14 rejection cases (word limit, too short, theme/faculty mismatch, unknown faculty, invalid phone, missing fields, no members, 0 or 2 leaders, duplicate IDs, invalid ID, missing name); team-size limits; malformed payload; project: multi-faculty, normalised links, 7 rejection cases, mandatory links.
- **i18n.test.ts** — EN and AR dictionaries have identical keys, no empty strings, matching `{placeholders}`, Arabic text in Arabic.
- **helpers.test.ts** — rich-text parsing, content tokens, date range/deadline formatting, days-left in Cairo time, deadline input round-trip incl. summer time, CSV BOM/escaping/formula-injection protection.

## 4. Database & RLS tests (57) — `tests/db/database.test.ts`

- **Public (anon):** reads published faculties (8) and themes (27); unpublished faculty hides itself and its themes; unpublished theme hidden; **cannot read** teams, team members, abstracts, projects, project faculties, history, admin users; cannot write content; cannot call `submit_*`, admin functions or the rate limiter; cannot reach the private schema.
- **submit_abstract:** valid submission (reference format, normalised phone, 2 members, 1 leader, history row); conference theme accepted; idempotent replay; content duplicate detected even with different spacing/case; 16 rejection cases; 250-word Arabic text accepted; deadline, closed switch, min/max team size from settings; SQL and JS word counters agree.
- **submit_project:** multi-faculty save, GitHub URL normalisation, locale; 7 rejection cases; mandatory link settings.
- **Integrity (defence in depth, direct writes as service role):** two leaders, no leader, duplicate IDs, theme of another faculty — all refused by constraints/triggers.
- **Roles:** signed-in non-admin sees nothing and cannot update; inactive admin = non-admin; reviewer can review (history records actor + note) but not edit content/settings or delete; editor manages faculties/themes/settings/content (with `updated_by` stamping) but not admin users or faculty deletion; super admin manages admins but cannot demote the last super admin; listing/filters/search/detail/dashboard stats; storage uploads allowed for editors only.
- **Rate limiting:** allows up to the limit, then refuses.

## 5. End-to-end tests (23) — `tests/e2e/e2e.py`

1. Home EN/AR, `lang`/`dir`, 8 faculty cards, 4 themes
2. `/` redirects to a locale; unknown page → 404
3. All 8 faculty pages from the tab bar, EN + AR, correct theme counts, fallback list
4. Every internal link returns 200
5. Abstract: empty submit → error summary + field errors
6. Abstract: one faculty only; theme list follows the faculty
7. Abstract: 250-word counter
8. Team: add/remove, single leader, leader reassignment, duplicate IDs
9. Language switch keeps form input (EN → AR)
10. Spam protection: submit within 2 s refused, nothing stored
11. Abstract saved (double-click → one record) and verified in PostgreSQL
12. Arabic abstract saved (`locale = ar`)
13. Project: multi-faculty, URL validation and normalisation, saved with both faculties
14. Anonymous API calls to private tables/functions → 401
15. Admin sign-in required; wrong password; non-admin account; export API 403
16. Reviewer workflow and permissions
17. Editor theme management reflected on the public site and form
18. Super admin dashboard, search, filters, CSV + Excel export
19. Submission detail (team, leader, WhatsApp link, GitHub link)
20. Settings: word limit and open/closed apply immediately; deadline stored as 23:59 Cairo time
21. Banner upload to storage, shown on the faculty page
22. Super admin creates a reviewer who can then sign in
23. Mobile and tablet: no horizontal overflow

Screenshots captured by this run are in `docs/screenshots/` (submissions in them are test data created by the suite).

## 6. Findings fixed during testing

| Finding | Fix |
|---|---|
| React Compiler lint: state updates inside effects (menus, form re-validation, theme reset) | Derived state during render; theme cleared in the faculty change handler; live errors computed with `useMemo` |
| Brand link and language switch had accessible names that did not match their visible text (axe `label-content-name-mismatch`) | Visible text is now the accessible name; extra description moved to `title` |
| Admin file inputs had no accessible label (axe `label`) | `aria-label` added |
| Admin sidebar background stopped at viewport height on long pages | Sidebar wrapper carries the background; sticky inner panel |
| `unzipper` (high) and `uuid` (moderate) advisories via ExcelJS | `overrides` to patched versions; ExcelJS loaded as an external server package (`serverExternalPackages`) |
| Remaining: 5 moderate `glob` advisories via ExcelJS → archiver/rimraf | Not exploitable here (no globbing of user-controlled paths; workbooks are only written, in memory, for signed-in admins). Re-check with `npm audit` when ExcelJS publishes an update. |

## 7. How to re-run

```bash
npm run typecheck && npm run lint && npm test          # no external services needed
npm run test:db                                        # needs PostgreSQL 15+ server binaries (initdb/pg_ctl)
npm run test:e2e                                       # needs the above + Python 3 + Playwright + Google Chrome
```

See `tests/e2e/README.md` for details.
