# IUSF 2027 — Deployment Guide

This guide takes the project from a ZIP file to a live website on **Vercel** backed by **Supabase**, step by step. Every command says **where** to run it.

> **Where commands run**
> - 💻 **Terminal** — a terminal on your computer, opened **inside the project folder** (`iusf2027/`) unless stated otherwise.
> - 🗄️ **Supabase SQL Editor** — Supabase Dashboard → your project → **SQL Editor** → *New query*.
> - 🌐 **Dashboard** — a page in the Supabase / Vercel / GitHub website.

Contents

1. Required software and accounts
2. Local project setup
3. Environment variable configuration
4. Supabase project creation
5. Database setup and migrations
6. Supabase authentication configuration (and the first admin)
7. Storage bucket setup and policies
8. GitHub repository setup
9. Vercel project creation
10. GitHub-to-Vercel integration
11. Production environment variables
12. Deployment
13. Custom domain configuration
14. Supabase redirect URLs
15. Testing the deployed website
16. Backup and maintenance recommendations
17. Common deployment errors and solutions

---

## 1. Required software and accounts

| Item | Version / notes | Check (💻 Terminal) |
|---|---|---|
| Node.js | **20.9 or newer** (22 LTS recommended) — <https://nodejs.org> | `node -v` |
| npm | comes with Node.js | `npm -v` |
| Git | any recent version — <https://git-scm.com> | `git --version` |
| Supabase account | <https://supabase.com> (free tier works for testing; see §16 for production) | — |
| GitHub account | <https://github.com> | — |
| Vercel account | <https://vercel.com> — sign up **with your GitHub account** | — |
| Supabase CLI *(optional)* | run through `npx`, nothing to install | `npx supabase --version` |

Optional, only for the automated test-suites (§15): PostgreSQL 15+ server binaries, Python 3.10+ with `pip install playwright`, Google Chrome.

---

## 2. Local project setup

💻 Terminal (in the folder where you keep projects):

```bash
unzip iusf2027.zip        # or extract with your file manager
cd iusf2027
npm ci                    # installs the exact dependency versions from package-lock.json
```

After §3–§6 are done you can run the site locally:

```bash
npm run dev               # http://localhost:3000  (redirects to /en or /ar)
```

Useful commands (💻 Terminal, project folder):

| Command | What it does |
|---|---|
| `npm run dev` | development server with hot reload |
| `npm run build` then `npm start` | production build and server |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |
| `npm test` | unit tests (validation, translations, dates, CSV) |
| `npm run test:db` | database / Row Level Security tests on a local PostgreSQL |
| `npm run test:e2e` | full browser tests (see `tests/e2e/README.md`) |
| `npm run admin:create -- …` | create the first super admin (§6.4) |
| `npm run db:bundle` | regenerate `supabase/setup-all-in-one.sql` from the migrations |

---

## 3. Environment variable configuration

The code reads exactly **four** variables (see `src/lib/env.ts`):

| Name | Where to find the value | Exposed to browsers? |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → **Project Settings → Data API** → *Project URL* (e.g. `https://abcd1234.supabase.co`) | yes (safe) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → **Project Settings → API Keys** → *Publishable key* (`sb_publishable_…`) **or** the *Legacy API keys* tab → `anon` `public` | yes (safe — RLS protects data) |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → **Project Settings → API Keys** → *Secret key* (`sb_secret_…`) **or** *Legacy API keys* → `service_role` | **NO — server only** |
| `NEXT_PUBLIC_SITE_URL` | the public address of the site, no trailing slash (`http://localhost:3000` locally, `https://iusf2027.example.edu.eg` in production) | yes |

💻 Terminal:

```bash
cp .env.example .env.local
```

Open `.env.local` in a text editor and paste the values. **Never** commit `.env.local` (it is already in `.gitignore`), never paste the service role / secret key into any variable that starts with `NEXT_PUBLIC_`, and never share it in chat or e-mail.

> `NEXT_PUBLIC_*` values are embedded at **build time**. After changing them on Vercel you must **redeploy** (§12).

---

## 4. Supabase project creation

🌐 <https://supabase.com/dashboard>

1. **New project**.
2. *Organization*: your university organisation (create one if needed).
3. *Name*: `iusf2027`.
4. *Database password*: click **Generate**, then store it in your password manager (needed for the CLI and backups).
5. *Region*: the one closest to your users — for Egypt, **Central EU (Frankfurt)** (`eu-central-1`) is a good choice. Remember it; Vercel will use a matching region (§9).
6. **Create new project** and wait ~2 minutes until the status is *Healthy*.
7. Copy the URL and keys described in §3 into `.env.local`.

---

## 5. Database setup and migrations

The schema lives in `supabase/migrations/` and is applied in file-name order:

| File | Contents |
|---|---|
| `20261212000100_core_schema.sql` | tables, constraints, indexes, integrity triggers (exactly one leader, unique student IDs, theme ↔ faculty checks) |
| `20261212000200_security.sql` | roles helpers, **Row Level Security** on every table, grants |
| `20261212000300_functions.sql` | `submit_abstract`, `submit_project`, rate limiter, admin list/search/status/stats functions |
| `20261212000400_storage.sql` | `public-media` storage bucket + policies |
| `20261212000500_initial_content.sql` | the 8 faculties, 27 themes extracted from `proj.docx`, settings, homepage text, committee |

Every file is **idempotent** (safe to run twice) and the initial content never overwrites later edits made in the dashboard.

Choose **one** of the two options.

### Option A — Supabase SQL Editor (no tools needed)

1. 💻 Terminal (only if you edited a migration): `npm run db:bundle`
2. Open `supabase/setup-all-in-one.sql` in a text editor, select all, copy.
3. 🗄️ SQL Editor → *New query* → paste → **Run**. You should see *Success. No rows returned*.

### Option B — Supabase CLI

💻 Terminal (project folder):

```bash
npx supabase login                          # opens the browser once
npx supabase init                           # only if supabase/config.toml does not exist; answer "N" to VS Code / Deno prompts
npx supabase link --project-ref YOUR_REF    # YOUR_REF = the part before .supabase.co; enter the DB password from §4
npx supabase db push                        # applies all files in supabase/migrations
```

### Verify

🗄️ SQL Editor:

```sql
-- 8 faculties with their theme counts: 6, 5, 0, 0, 4, 0, 8, 0
select f.slug, count(t.id) as themes
from public.faculties f left join public.themes t on t.faculty_id = f.id
group by f.slug, f.sort_order order by f.sort_order;

-- every table must show rowsecurity = true
select tablename, rowsecurity from pg_tables where schemaname = 'public' order by 1;
```

---

## 6. Supabase authentication configuration

Only organisers sign in (students submit without accounts).

### 6.1 Email provider and sign-ups
🌐 Supabase → **Authentication → Sign In / Providers**

- **Email**: enabled.
- **Allow new users to sign up**: **disable**. Admin accounts are created by a super admin (dashboard → *Admin users*) or with the script in §6.4. Even if someone did sign up, they would have no admin role and see nothing — this setting simply removes the attack surface.
- **Confirm email**: may stay on; accounts created by the app/script are pre-confirmed.

### 6.2 Password-reset e-mail
🌐 Supabase → **Authentication → Emails → Templates → Reset Password**. Replace the link in the template body with:

```html
<a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/en/admin/reset-password">Reset your password</a>
```

(This form works even if the e-mail is opened on another device. The default `{{ .ConfirmationURL }}` also works, through `/auth/callback`, as long as it is opened in the same browser that requested it.)

### 6.3 SMTP (recommended for production)
Supabase's built-in mailer is rate-limited and meant for testing. 🌐 **Authentication → Emails → SMTP Settings**: enter your university SMTP server (host, port, user, password, sender `no-reply@your-domain`).

### 6.4 Create the first super admin

💻 Terminal (project folder, with `.env.local` pointing at the **production** Supabase project):

```bash
npm run admin:create -- --email "chair@your-university.edu.eg" --password "Choose-A-Strong-Password-2027" --name "Conference Chair" --role super_admin
```

Expected output: `✔ chair@… is now super_admin.`

**Alternative without a terminal:**
1. 🌐 Supabase → **Authentication → Users → Add user → Create new user** → e-mail + password, tick *Auto Confirm User*.
2. 🗄️ SQL Editor:
   ```sql
   insert into public.admin_users (user_id, email, full_name, role)
   select id, email, 'Conference Chair', 'super_admin' from auth.users where email = 'chair@your-university.edu.eg'
   on conflict (user_id) do update set role = 'super_admin', is_active = true;
   ```

Roles: **super_admin** (everything, incl. admin users and deleting submissions), **editor** (website content, faculties, themes, settings + reviewing), **reviewer** (review submissions only).

---

## 7. Storage bucket setup and policies

The migration `20261212000400_storage.sql` already created everything. 🌐 Supabase → **Storage** should list a bucket **`public-media`** marked *Public*, 5 MB limit, PNG/JPEG/WebP only.

Policies (🌐 Storage → Policies, or Authentication → Policies → `storage.objects`):

| Policy | Who |
|---|---|
| `public-media: public read` | everyone can view images |
| `public-media: editors upload / update / delete` | only active `super_admin` and `editor` accounts |

If the bucket is missing (e.g. the storage schema was not ready when migrations ran), simply run `20261212000400_storage.sql` again in the 🗄️ SQL Editor.

After deployment, upload the **official university logo** in the dashboard → *Settings → University logo* (one version for light backgrounds, one for the dark footer). Until then the university name is shown as text.

---

## 8. GitHub repository setup

1. 🌐 <https://github.com/new> → name `iusf2027` → **Private** → *Create repository* (no README/licence, the project has its own).
2. 💻 Terminal (project folder):

```bash
git init
git add .
git status                       # make sure .env.local is NOT listed
git commit -m "IUSF 2027 website"
git branch -M main
git remote add origin https://github.com/YOUR-ORG/iusf2027.git
git push -u origin main
```

---

## 9. Vercel project creation

🌐 <https://vercel.com/new>

1. **Import Git Repository** → choose `iusf2027` (grant Vercel access to the repository if asked).
2. *Framework Preset*: **Next.js** (auto-detected). Leave *Build Command*, *Output Directory* and *Install Command* on their defaults.
3. *Root Directory*: `./`
4. Expand **Environment Variables** and add the four variables from §11 **before** the first deploy.
5. After the project is created: **Settings → Functions → Function Region** → choose the region nearest your Supabase region (e.g. **Frankfurt, Germany — fra1** for `eu-central-1`).
6. **Settings → General → Node.js Version**: 22.x (or 20.x).

---

## 10. GitHub-to-Vercel integration

Importing from GitHub connects the two automatically:

- every push to **`main`** → a **Production** deployment;
- every other branch / pull request → a **Preview** deployment with its own URL.

Check 🌐 Vercel → Project → **Settings → Git**: *Connected Git Repository* shows `YOUR-ORG/iusf2027`, *Production Branch* = `main`.

Recommended workflow (💻 Terminal):

```bash
git checkout -b content-update
# …edit code…
npm run typecheck && npm run lint && npm test
git commit -am "Describe the change"
git push -u origin content-update      # Vercel builds a Preview URL; review it, then merge the PR into main
```

(Website text, faculties, themes, deadlines and settings are edited in the admin dashboard — no deployment needed.)

---

## 11. Production environment variables

🌐 Vercel → Project → **Settings → Environment Variables** — add each name with the value, ticking the environments shown:

| Name | Production | Preview | Development |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | ✔ | ✔ | ✔ |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ✔ | ✔ | ✔ |
| `SUPABASE_SERVICE_ROLE_KEY` | ✔ (mark **Sensitive**) | ✔ (Sensitive) | ✔ |
| `NEXT_PUBLIC_SITE_URL` | `https://your-final-domain` | your preview URL or leave the production one | `http://localhost:3000` |

Tip: to use a separate Supabase project for previews, give Preview its own three Supabase values.

To pull the same values into a local `.env.local` later (💻 Terminal): `npx vercel link` then `npx vercel env pull .env.local`.

---

## 12. Deployment

- **First deployment**: 🌐 click **Deploy** at the end of §9. Wait for *Ready* (~1–2 minutes) and open the `*.vercel.app` URL.
- **Later deployments**: `git push` to `main` (💻 Terminal) or 🌐 Vercel → Deployments → ⋯ → **Redeploy** (needed after changing environment variables).
- **From the terminal without GitHub** (💻 Terminal): `npx vercel` (preview) / `npx vercel --prod` (production).
- **Rollback**: 🌐 Vercel → Deployments → choose an earlier *Ready* deployment → ⋯ → **Promote to Production** (instant).

The build runs `next build`; all pages render on demand, so the build itself does not need the database.

---

## 13. Custom domain configuration

Example: `iusf2027.iu.edu.eg` (a sub-domain of the university site).

1. 🌐 Vercel → Project → **Settings → Domains → Add** → `iusf2027.iu.edu.eg`.
2. Vercel shows the DNS record to create. Ask the university IT/DNS administrator to add:
   - sub-domain: **CNAME** `iusf2027` → `cname.vercel-dns.com` (use the exact target Vercel displays);
   - apex domain instead: **A** `@` → the IP address Vercel displays.
3. Wait until Vercel shows *Valid Configuration*; HTTPS certificates are issued automatically.
4. Update `NEXT_PUBLIC_SITE_URL` to `https://iusf2027.iu.edu.eg` (§11) and **Redeploy** (§12).
5. Update the Supabase URLs (§14).

Check DNS (💻 Terminal): `nslookup iusf2027.iu.edu.eg`

---

## 14. Supabase redirect URLs

🌐 Supabase → **Authentication → URL Configuration**

- **Site URL**: `https://iusf2027.iu.edu.eg` (your final domain).
- **Redirect URLs** — add:
  - `https://iusf2027.iu.edu.eg/auth/callback`
  - `https://iusf2027.iu.edu.eg/auth/confirm`
  - `https://*-YOUR-VERCEL-TEAM.vercel.app/**` (preview deployments)
  - `http://localhost:3000/**` (local development)

These are used by the password-reset e-mails.

---

## 15. Testing the deployed website

Work through this list on the production URL (desktop **and** phone):

**Public site**
- [ ] `/` redirects to `/en` or `/ar`; the language switch keeps you on the same page; Arabic is right-to-left.
- [ ] Each of the 8 faculty tabs opens its page; CS&IT shows 6 themes, Engineering 5, Pharmacy 4, Business 8; the other four show the "themes will be published here" message.
- [ ] Footer links work; dates show 19–20 April 2027 and the deadline 1 February 2027.

**Submissions**
- [ ] Abstract form: submit empty → error list; pick a faculty → only its themes + the 4 conference themes appear; >250 words is refused; duplicate student IDs are refused; exactly one leader.
- [ ] Submit a test abstract → a reference `IUSF27-A-XXXXXX` appears.
- [ ] Project form: several faculties; invalid GitHub link refused; submit → `IUSF27-P-XXXXXX`.

**Admin** (`/en/admin`)
- [ ] Sign in with the super admin; the test submissions appear on the dashboard and lists.
- [ ] Change a status → it appears in the history; export CSV and Excel open correctly (Arabic text intact).
- [ ] Settings → upload the university logo; it appears in the header and footer.
- [ ] Sign out; `/en/admin` redirects to the sign-in page.
- [ ] Delete the test submissions (super admin → submission → *Delete submission*).

**Security spot-check** (💻 Terminal) — must return an error (401/403), never data:
```bash
curl "https://YOUR-REF.supabase.co/rest/v1/abstract_submissions?select=*" \
  -H "apikey: YOUR_PUBLISHABLE_OR_ANON_KEY" -H "Authorization: Bearer YOUR_PUBLISHABLE_OR_ANON_KEY"
```

**Automated suites** (💻 Terminal, needs the optional tools from §1): `npm test`, `npm run test:db`, `npm run test:e2e`. See `docs/TESTING_REPORT.md`.

---

## 16. Backup and maintenance recommendations

- **Plan.** For the live event use a paid Supabase plan: it includes daily backups, and free-tier projects can be **paused after a period of inactivity** (check Supabase's current plan terms). Upgrade at least for the submission period (now → April 2027).
- **Exports.** Before and after the 1 February 2027 deadline, export abstracts and projects (CSV + Excel) from the dashboard and store them in the university's document system.
- **Database dump** (💻 Terminal, any time; asks for the DB password):
  ```bash
  npx supabase db dump --linked -f backups/schema-$(date +%F).sql
  npx supabase db dump --linked --data-only -f backups/data-$(date +%F).sql
  ```
  Keep backups outside the Git repository (they contain personal data).
- **Restore** a data dump into an empty project that already has the migrations: 🗄️ SQL Editor → paste the data file → Run (or `psql "<connection string>" -f data.sql`).
- **Admin hygiene.** Review *Admin users* each month; deactivate people who no longer need access; keep at least two super admins.
- **Updates.** Monthly (💻 Terminal): `npm outdated`, update patch/minor versions, run the tests, deploy through a Preview first.
- **Monitoring.** Vercel → *Logs* for server errors; Supabase → *Logs* / *Reports* for the database. Watch the *Awaiting review* tile on the dashboard during the review period.
- **After the event.** Set *Accept new submissions* off (Settings), export everything, then decide with the university how long personal data (names, student IDs, WhatsApp numbers) is kept.

---

## 17. Common deployment errors and solutions

| Symptom | Cause | Fix |
|---|---|---|
| Site shows **"This site needs to be configured"** | `NEXT_PUBLIC_SUPABASE_URL` / `_ANON_KEY` missing at build time | Add them (§11) and **Redeploy** (§12). |
| Pages show "Something went wrong"; Vercel logs say `Could not load settings: relation "public.site_settings" does not exist` | Migrations not applied | Run §5. |
| Logs: `Invalid API key` / `JWT invalid` | Wrong key pasted, or keys from another project | Copy the keys again from the same project (§3); redeploy. |
| Form shows "The website is not connected to its database yet" | `SUPABASE_SERVICE_ROLE_KEY` missing on the server | Add it to Vercel (Production + Preview), redeploy. |
| Form shows "The submission could not be saved"; logs: `permission denied for function submit_abstract` | The *publishable/anon* key was pasted into `SUPABASE_SERVICE_ROLE_KEY` | Use the *secret* / `service_role` key there. |
| Admin sign-in loops back to the login page | Cookies blocked, or `NEXT_PUBLIC_SUPABASE_URL` differs between build and runtime | Same URL everywhere; redeploy; allow cookies for the domain. |
| "No admin access" after signing in | The account has no row in `admin_users` | §6.4 (script or SQL). |
| Password-reset link says the link expired | Link opened in another browser with the default template, or redirect URL not allowed | Use the template in §6.2 and add the URLs in §14. |
| Reset e-mails never arrive | Built-in mailer rate limit | Configure SMTP (§6.3); check Authentication → Logs. |
| Logo/banner upload: "The image could not be uploaded" | Bucket missing, file >5 MB, or not PNG/JPEG/WebP | Re-run `20261212000400_storage.sql`; use a smaller PNG/JPEG/WebP. |
| `supabase link` fails with password error | Wrong database password | Reset it in Supabase → Project Settings → Database. |
| `supabase db push`: "Remote migration versions not found in local migrations directory" | Migrations were first applied through the SQL Editor | Use Option A only, or run `npx supabase migration repair --status applied 20261212000100 20261212000200 20261212000300 20261212000400 20261212000500`. |
| Vercel build: `Node.js version … is not supported` | Old Node selected | Settings → General → Node.js 20.x or 22.x. |
| Domain stuck on *Invalid Configuration* | DNS record missing / not propagated | Check the CNAME/A record (§13); wait up to 24 h for DNS. |
| Students see "Too many submissions from this network" | Rate limit (8 submissions / 10 min per network) hit, e.g. a whole computer lab behind one IP | Wait 10 minutes, or raise `RATE_LIMIT.max` in `src/actions/submit.ts` and redeploy. |
| Deadline seems to close at the wrong hour | Deadlines are stored in Cairo time | Admin → Settings → *Abstract deadline (Cairo time)*. |
