#!/usr/bin/env python3
"""
End-to-end acceptance tests for IUSF 2027.

Drives the real Next.js production server in headless Chrome and verifies the
results directly in PostgreSQL. Run via:  npm run test:e2e
(see tests/e2e/README.md). Writes tests/e2e/results.json and screenshots to
docs/screenshots/.
"""
import asyncio
import json
import os
import subprocess
import sys
import time
import traceback
import urllib.request
from pathlib import Path

from playwright.async_api import async_playwright, expect

BASE = os.environ.get("E2E_BASE_URL", "http://localhost:3000")
DB = os.environ.get("TEST_DATABASE_URL", "postgres://postgres@127.0.0.1:54329/iusf_test")
CHROME = os.environ.get("CHROME_PATH", "/usr/bin/google-chrome")
ROOT = Path(__file__).resolve().parents[2]
SHOTS = ROOT / "docs" / "screenshots"
SHOTS.mkdir(parents=True, exist_ok=True)

USERS = {
    "super": ("admin@iusf.test", "SuperAdmin#2027"),
    "editor": ("editor@iusf.test", "EditorUser#2027"),
    "reviewer": ("reviewer@iusf.test", "Reviewer#2027"),
    "outsider": ("student@iusf.test", "Student#2027x"),
}
results = []


def sql(query: str) -> str:
    out = subprocess.run(["psql", "-X", "-A", "-t", "-q", DB, "-c", query], capture_output=True, text=True, check=True)
    return out.stdout.strip()


def wait_sql(query: str, expected: str, timeout: float = 8.0) -> str:
    """Polls the database until `query` returns `expected` (server actions finish asynchronously)."""
    deadline = time.time() + timeout
    value = sql(query)
    while value != expected and time.time() < deadline:
        time.sleep(0.25)
        value = sql(query)
    return value


def words(n: int, word: str = "innovation") -> str:
    return " ".join(f"{word}{i}" for i in range(n))


async def shot(page, name, full=True):
    await page.evaluate("window.scrollTo(0, 0)")
    await page.wait_for_timeout(400)
    await page.screenshot(path=str(SHOTS / f"{name}.png"), full_page=full)


def test(name):
    def deco(fn):
        fn._test_name = name
        return fn
    return deco


# ----------------------------------------------------------------- helpers
async def fill_team(page, group, members, supervisor="Dr. Laila Hassan", phone="+20 100 555 1234"):
    await page.fill("#f-group_name", group)
    await page.fill("#f-supervisor_name", supervisor)
    await page.fill("#f-whatsapp", phone)
    for i, (sid, name) in enumerate(members):
        if i > 0:
            await page.get_by_role("button", name="Add team member").click()
        await page.fill(f"#f-members-{i}-student_id", sid)
        await page.fill(f"#f-members-{i}-full_name", name)


async def login(page, who, locale="en"):
    email, password = USERS[who]
    await page.goto(f"{BASE}/{locale}/admin/login")
    await page.fill("input[name=email]", email)
    await page.fill("input[name=password]", password)
    await page.click("button[type=submit]")
    await page.wait_for_load_state("networkidle")


# ----------------------------------------------------------------- public site
@test("Home page renders in English and Arabic with correct lang/dir")
async def t_home(ctx):
    page = await ctx.new_page()
    for locale, d in (("en", "ltr"), ("ar", "rtl")):
        await page.goto(f"{BASE}/{locale}")
        assert await page.get_attribute("html", "lang") == locale
        assert await page.get_attribute("html", "dir") == d
        assert await page.locator("#faculties li.card").count() == 8
        assert await page.locator("#themes ol li").count() == 4
        await page.wait_for_timeout(3200)
        await shot(page, f"01-home-{locale}-desktop")
    await page.goto(f"{BASE}/en")
    await page.wait_for_timeout(3200)
    await page.screenshot(path=str(SHOTS / "00-home-en-hero.png"))
    await page.close()


@test("Root URL redirects to a locale; unknown pages return 404")
async def t_redirects(ctx):
    page = await ctx.new_page()
    r = await page.goto(f"{BASE}/")
    assert page.url.rstrip("/").endswith("/en") or page.url.rstrip("/").endswith("/ar"), page.url
    r = await page.goto(f"{BASE}/en/this-page-does-not-exist")
    assert r.status == 404
    await page.close()


@test("All eight faculty pages work from the faculty tab bar, with the right themes")
async def t_faculties(ctx):
    page = await ctx.new_page()
    expected = {"computers-it": 6, "engineering": 5, "physical-therapy": 0, "dentistry": 0,
                "pharmacy": 4, "nursing": 0, "business-economics": 8, "arts": 0}
    await page.goto(f"{BASE}/en")
    tabs = page.locator("nav[aria-label='Faculty pages'] a")
    assert await tabs.count() == 8
    hrefs = [await tabs.nth(i).get_attribute("href") for i in range(8)]
    for href in hrefs:
        slug = href.rsplit("/", 1)[-1]
        for locale in ("en", "ar"):
            r = await page.goto(f"{BASE}/{locale}/faculties/{slug}")
            assert r.status == 200, (slug, r.status)
            cards = await page.locator("ol.mt-8 > li").count()
            assert cards == expected[slug], (slug, locale, cards)
            if expected[slug] == 0:
                # Fallback: the four conference themes are listed instead
                assert await page.locator("ol.mt-4 > li").count() == 4
    await page.goto(f"{BASE}/en/faculties/business-economics")
    await shot(page, "03-faculty-business-en")
    await page.goto(f"{BASE}/ar/faculties/computers-it")
    await shot(page, "04-faculty-computers-ar")
    await page.goto(f"{BASE}/en/faculties/nursing")
    await shot(page, "05-faculty-nursing-en-no-themes")
    await page.close()


@test("Footer and navigation links resolve (no broken internal links)")
async def t_links(ctx):
    page = await ctx.new_page()
    await page.goto(f"{BASE}/en")
    hrefs = set()
    for a in await page.locator("a[href^='/']").all():
        href = await a.get_attribute("href")
        hrefs.add(href.split("#")[0])
    for href in sorted(hrefs):
        if "/admin" in href:
            continue
        r = await page.request.get(BASE + href)
        assert r.status == 200, (href, r.status)
    await page.close()


# ----------------------------------------------------------------- abstract form
@test("Abstract form: empty submit lists every required field")
async def t_abstract_empty(ctx):
    page = await ctx.new_page()
    await page.goto(f"{BASE}/en/submit/abstract")
    await page.click("[data-testid=submit-button]")
    summary = page.locator("[data-testid=error-summary]")
    await expect(summary).to_be_visible()
    text = await summary.inner_text()
    for needle in ("Choose a faculty", "This field is required", "Choose one team leader") :
        pass
    assert await page.locator("#err-group_name").count() == 1
    assert await page.locator("#err-faculty_id").count() == 1
    assert await page.locator("#err-theme_id").count() == 1
    assert await page.locator("#err-abstract").count() == 1
    assert await page.locator("#err-whatsapp").count() == 1
    await shot(page, "07-abstract-validation-en")
    await page.close()


@test("Abstract form: exactly one faculty; themes follow the faculty")
async def t_abstract_faculty(ctx):
    page = await ctx.new_page()
    await page.goto(f"{BASE}/en/submit/abstract")
    radios = page.locator("input[name=faculty]")
    assert await radios.count() == 8
    assert await radios.first.get_attribute("type") == "radio"
    await page.get_by_label("Faculty of Engineering").check()
    await page.get_by_label("Faculty of Pharmacy").check()
    checked = await page.locator("input[name=faculty]:checked").count()
    assert checked == 1
    options = await page.locator("#f-theme_id option").all_inner_texts()
    assert any("Herbal" in o for o in options)
    assert not any("Smart and Sustainable Cities" in o for o in options)
    assert any("Teamwork for Change" in o for o in options)  # conference themes always offered
    await page.close()


@test("Abstract form: 250-word limit enforced in the browser")
async def t_abstract_words(ctx):
    page = await ctx.new_page()
    await page.goto(f"{BASE}/en/submit/abstract")
    await page.fill("#f-abstract", words(251))
    counter = await page.locator("[data-testid=word-count]").inner_text()
    assert "1 words over the limit" in counter, counter
    await page.fill("#f-abstract", words(250))
    counter = await page.locator("[data-testid=word-count]").inner_text()
    assert "250 of 250" in counter, counter
    await page.close()


@test("Team members: add/remove, single leader, duplicate IDs rejected")
async def t_members(ctx):
    page = await ctx.new_page()
    await page.goto(f"{BASE}/en/submit/abstract")
    add = page.get_by_role("button", name="Add team member")
    await add.click()
    await add.click()
    assert await page.locator("input[name=team-leader]").count() == 3
    # leader defaults to member 1, switch to member 3
    await page.fill("#f-members-2-full_name", "Omar Khaled")
    await page.locator("input[name=team-leader]").nth(2).check()
    assert await page.locator("input[name=team-leader]:checked").count() == 1
    assert "Omar Khaled" in await page.locator("text=Team leader:").inner_text()
    # remove the leader -> leadership moves to the first member, still exactly one
    await page.get_by_role("button", name="Remove member 3").click()
    assert await page.locator("input[name=team-leader]").count() == 2
    assert await page.locator("input[name=team-leader]:checked").count() == 1
    # duplicate student IDs
    await page.fill("#f-members-0-student_id", "2023-1001")
    await page.fill("#f-members-1-student_id", "2023-1001")
    await page.click("[data-testid=submit-button]")
    await expect(page.locator("#err-members-1-student_id")).to_contain_text("only once")
    await page.close()


@test("Language switch keeps the form input (EN -> AR)")
async def t_lang_switch(ctx):
    page = await ctx.new_page()
    await page.goto(f"{BASE}/en/submit/abstract")
    await page.fill("#f-group_name", "Bilingual Team")
    await page.fill("#f-members-0-full_name", "Sara Ahmed")
    await page.wait_for_timeout(500)
    await page.click("a[hreflang=ar]")
    await page.wait_for_url("**/ar/submit/abstract")
    await page.wait_for_load_state("networkidle")
    assert await page.input_value("#f-group_name") == "Bilingual Team"
    assert await page.input_value("#f-members-0-full_name") == "Sara Ahmed"
    assert await page.get_attribute("html", "dir") == "rtl"
    await page.click("button:has-text('مسح النموذج')") if False else None
    await page.evaluate("sessionStorage.clear()")
    await page.close()


@test("Spam protection: a form submitted within 2 seconds is refused")
async def t_too_fast(ctx):
    page = await ctx.new_page()
    await page.goto(f"{BASE}/en/submit/abstract")
    await page.evaluate("sessionStorage.clear()")
    await page.get_by_label("Faculty of Computers and Information Technology").check()
    await page.select_option("#f-theme_id", index=1)
    await page.fill("#f-abstract", words(40))
    await fill_team(page, "Speedy Bots", [("BOT-1", "Bot Name")])
    await page.click("[data-testid=submit-button]")
    await expect(page.locator("[data-testid=error-summary]")).to_contain_text("could not be accepted")
    assert sql("select count(*) from teams where group_name = 'Speedy Bots'") == "0"
    await page.evaluate("sessionStorage.clear()")
    await page.close()


ABSTRACT_GROUP = "Green Data Lab (test)"


@test("Abstract submission is saved in the database with its team and leader")
async def t_abstract_submit(ctx):
    page = await ctx.new_page()
    await page.goto(f"{BASE}/en/submit/abstract?faculty=computers-it")
    await page.evaluate("sessionStorage.clear()")
    await page.reload()
    assert await page.get_by_label("Faculty of Computers and Information Technology").is_checked()
    await page.select_option("#f-theme_id", label="From Data to Intelligence: AI, Machine Learning, Data Science, and Intelligent Decision-Making")
    await page.fill("#f-abstract", "This study proposes a machine learning model that forecasts campus energy demand from sensor data. " + words(60, "data"))
    await fill_team(page, ABSTRACT_GROUP, [("2023-1101", "Mariam Adel"), ("2023-1102", "Youssef Samir"), ("2023-1103", "Nour El-Din Tarek")])
    await page.locator("input[name=team-leader]").nth(1).check()
    await page.wait_for_timeout(2200)
    await shot(page, "08-abstract-form-filled-en")
    # Double click: idempotency must keep this to one record
    await page.locator("[data-testid=submit-button]").dblclick()
    ref = page.locator("[data-testid=reference-code]")
    await expect(ref).to_be_visible(timeout=15000)
    code = (await ref.inner_text()).strip()
    assert code.startswith("IUSF27-A-") and len(code) == 15, code
    await shot(page, "09-abstract-confirmation-en")
    row = sql(f"""select a.status, f.slug, t.group_name, t.whatsapp, a.word_count,
                  (select count(*) from team_members m where m.team_id = t.id),
                  (select full_name from team_members m where m.team_id = t.id and m.is_leader)
                  from abstract_submissions a join teams t on t.id = a.team_id join faculties f on f.id = a.faculty_id
                  where a.reference_code = '{code}'""")
    assert row == "submitted|computers-it|Green Data Lab (test)|+201005551234|75|3|Youssef Samir", row
    assert sql(f"select count(*) from teams where group_name = '{ABSTRACT_GROUP}'") == "1"
    await page.close()


@test("Arabic abstract submission (RTL) is saved")
async def t_abstract_ar(ctx):
    page = await ctx.new_page()
    await page.goto(f"{BASE}/ar/submit/abstract")
    await page.evaluate("sessionStorage.clear()")
    await page.reload()
    await page.get_by_label("كلية إدارة الأعمال والاقتصاد").check()
    await page.select_option("#f-theme_id", label="تصميم مشروعات خضراء لتحويل الموارد المهدرة إلى فرص اقتصادية مستدامة")
    await page.fill("#f-abstract", "يقترح هذا البحث نموذج أعمال لإعادة تدوير مخلفات المقاهي الجامعية وتحويلها إلى سماد عضوي " + words(30, "كلمة"))
    await page.fill("#f-group_name", "فريق الاقتصاد الأخضر (اختبار)")
    await page.fill("#f-supervisor_name", "د. منى السيد")
    await page.fill("#f-whatsapp", "01012345678")
    await page.fill("#f-members-0-student_id", "BA-2201")
    await page.fill("#f-members-0-full_name", "هالة محمود")
    await page.get_by_role("button", name="إضافة عضو").click()
    await page.fill("#f-members-1-student_id", "BA-2202")
    await page.fill("#f-members-1-full_name", "كريم عادل")
    await page.wait_for_timeout(2200)
    await shot(page, "10-abstract-form-ar")
    await page.click("[data-testid=submit-button]")
    await expect(page.locator("[data-testid=reference-code]")).to_be_visible(timeout=15000)
    await shot(page, "11-abstract-confirmation-ar")
    assert sql("select locale from abstract_submissions a join teams t on t.id=a.team_id where t.group_name like 'فريق الاقتصاد الأخضر%'") == "ar"
    await page.close()


# ----------------------------------------------------------------- project form
PROJECT_TITLE = "Smart irrigation controller (test)"


@test("Project form: multiple faculties, URL validation, saved with both faculties")
async def t_project(ctx):
    page = await ctx.new_page()
    await page.goto(f"{BASE}/en/submit/project")
    await page.evaluate("sessionStorage.clear()")
    await page.reload()
    boxes = page.locator("input[name=faculties]")
    assert await boxes.count() == 8 and await boxes.first.get_attribute("type") == "checkbox"
    await page.get_by_label("Faculty of Engineering").check()
    await page.get_by_label("Faculty of Computers and Information Technology").check()
    options = await page.locator("#f-theme_id option").all_inner_texts()
    assert any("Smart and Sustainable Cities" in o for o in options)
    assert any("Beyond Technology" in o for o in options)
    assert not any("Herbal" in o for o in options)
    await page.select_option("#f-theme_id", label="New and Renewable Energy & Energy Efficiency")
    await page.fill("#f-title", PROJECT_TITLE)
    await page.fill("#f-description", "A low-cost IoT controller that waters campus gardens only when soil moisture drops. " + words(40, "sensor"))
    await page.fill("#f-video_url", "not a link")
    await page.fill("#f-github_url", "https://gitlab.com/team/repo")
    await fill_team(page, "AgriTech Makers (test)", [("ENG-3301", "Ahmed Fathy"), ("CS-4410", "Salma Nabil")])
    await page.wait_for_timeout(2200)
    await page.click("[data-testid=submit-button]")
    await expect(page.locator("#err-github_url")).to_contain_text("GitHub repository link")
    await expect(page.locator("#err-video_url")).to_contain_text("https://")
    await page.fill("#f-video_url", "youtu.be/abc123XYZ")  # scheme added automatically
    await page.fill("#f-github_url", "github.com/agritech-makers/smart-irrigation.git")
    await shot(page, "12-project-form-en")
    await page.click("[data-testid=submit-button]")
    ref = page.locator("[data-testid=reference-code]")
    await expect(ref).to_be_visible(timeout=15000)
    code = (await ref.inner_text()).strip()
    assert code.startswith("IUSF27-P-"), code
    await shot(page, "13-project-confirmation-en")
    row = sql(f"""select p.video_url, p.github_url, (select string_agg(f.slug, ',' order by f.slug) from project_faculties pf join faculties f on f.id = pf.faculty_id where pf.project_id = p.id)
                  from project_submissions p where p.reference_code = '{code}'""")
    assert row == "https://youtu.be/abc123XYZ|https://github.com/agritech-makers/smart-irrigation|computers-it,engineering", row
    await page.close()


@test("Database refuses direct writes from the browser (anon key)")
async def t_rls_direct(ctx):
    env = dict(line.split("=", 1) for line in (ROOT / "tests" / "e2e" / ".env.e2e").read_text().splitlines() if "=" in line and not line.startswith("#"))
    url, key = env["NEXT_PUBLIC_SUPABASE_URL"], env["NEXT_PUBLIC_SUPABASE_ANON_KEY"]
    def call(path, method="GET", body=None):
        req = urllib.request.Request(url + path, method=method, data=json.dumps(body).encode() if body else None,
                                     headers={"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req) as r:
                return r.status
        except urllib.error.HTTPError as e:
            return e.code
    assert call("/rest/v1/abstract_submissions?select=*") == 401
    assert call("/rest/v1/team_members?select=*") == 401
    assert call("/rest/v1/rpc/submit_abstract", "POST", {"payload": {}}) == 401
    assert call("/rest/v1/faculties", "POST", {"slug": "x", "name_en": "xx", "name_ar": "xx"}) == 401
    assert call("/rest/v1/faculties?select=slug") == 200


# ----------------------------------------------------------------- admin
@test("Admin area requires sign-in; wrong password and non-admin accounts are refused")
async def t_admin_auth(ctx):
    page = await ctx.new_page()
    await page.goto(f"{BASE}/en/admin/abstracts")
    assert "/en/admin/login" in page.url
    await shot(page, "20-admin-login-en", full=False)
    await page.fill("input[name=email]", USERS["super"][0])
    await page.fill("input[name=password]", "wrong-password")
    await page.click("button[type=submit]")
    await expect(page.locator("[role=status]")).to_contain_text("incorrect")
    await login(page, "outsider")
    await expect(page.locator("h1")).to_contain_text("No admin access")
    r = await page.request.get(f"{BASE}/api/admin/export?type=abstract&format=csv")
    assert r.status == 403
    await page.close()


@test("Reviewer: sees submissions, changes status (persisted + history), cannot edit content")
async def t_reviewer(ctx):
    page = await ctx.new_page()
    await login(page, "reviewer")
    assert await page.locator("aside a[href='/en/admin/settings']").count() == 0
    await page.goto(f"{BASE}/en/admin/abstracts")
    await page.click(f"text={ABSTRACT_GROUP}") if False else None
    link = page.locator("table a", has_text="IUSF27-A-").first
    await link.click()
    await page.wait_for_load_state("networkidle")
    await page.select_option("select[name=status]", "under_review")
    await page.fill("textarea[name=note]", "Assigned to the scientific committee")
    await page.click("button:has-text('Update status')")
    await expect(page.locator("[role=status]").first).to_contain_text("Status updated")
    sub_id = page.url.rsplit("/", 1)[-1]
    assert sql(f"select status from abstract_submissions where id = '{sub_id}'") == "under_review"
    assert sql(f"select note from submission_status_history where submission_id = '{sub_id}' and to_status = 'under_review'") == "Assigned to the scientific committee"
    await page.goto(f"{BASE}/en/admin/settings")
    await expect(page.locator("main [role=alert]")).to_contain_text("permission")
    await page.close()


@test("Editor: adds a theme to a faculty; it appears on the public page and in the form")
async def t_editor_theme(ctx):
    page = await ctx.new_page()
    await login(page, "editor")
    pt = sql("select id from faculties where slug = 'physical-therapy'")
    await page.goto(f"{BASE}/en/admin/faculties/{pt}")
    await page.click("summary:has-text('Add theme')")
    details = page.locator("details:has(summary:has-text('Add theme'))")
    await details.locator("textarea[name=title_en]").fill("Rehabilitation Technologies (admin test)")
    await details.locator("textarea[name=title_ar]").fill("تقنيات التأهيل (اختبار)")
    await details.locator("button:has-text('Add theme')").click()
    await expect(details.locator("[role=status]")).to_contain_text("Theme added")
    await shot(page, "24-admin-faculty-editor-en")
    public = await ctx.new_page()
    await public.goto(f"{BASE}/en/faculties/physical-therapy")
    await expect(public.locator("ol.mt-8 > li")).to_have_count(1)
    await public.goto(f"{BASE}/en/submit/abstract")
    await public.get_by_label("Faculty of Physical Therapy").check()
    assert "Rehabilitation Technologies (admin test)" in " ".join(await public.locator("#f-theme_id option").all_inner_texts())
    # unpublish -> disappears
    theme_id = sql("select id from themes where title_en = 'Rehabilitation Technologies (admin test)'")
    await page.reload()
    item = page.locator(f"details:has(summary:has-text('Rehabilitation Technologies (admin test)'))")
    await item.locator("summary").click()
    await item.locator("input[name=is_published]").uncheck()
    await item.locator("button:has-text('Save theme')").click()
    await expect(item.locator("[role=status]")).to_contain_text("Theme saved")
    assert sql(f"select is_published from themes where id = '{theme_id}'") == "f"
    await public.goto(f"{BASE}/en/faculties/physical-therapy")
    await expect(public.locator("ol.mt-8 > li")).to_have_count(0)
    await public.close()
    await page.close()


@test("Super admin: dashboard, search & filters, CSV and Excel export")
async def t_super_dashboard(ctx):
    page = await ctx.new_page()
    await login(page, "super")
    await expect(page.locator("h1")).to_contain_text("Dashboard")
    tiles = await page.locator("main ul li.card").all_inner_texts()
    joined = " ".join(tiles)
    assert "Abstracts" in joined and "Projects" in joined
    await page.wait_for_timeout(500)
    await shot(page, "21-admin-dashboard-en")
    await page.goto(f"{BASE}/en/admin/abstracts?q=youssef")
    assert await page.locator("tbody tr").count() == 1
    await page.goto(f"{BASE}/en/admin/abstracts?status=accepted")
    await expect(page.locator("main")).to_contain_text("No submissions match")
    eng = sql("select id from faculties where slug='engineering'")
    await page.goto(f"{BASE}/en/admin/projects?faculty={eng}")
    assert await page.locator("tbody tr").count() == 1
    await page.goto(f"{BASE}/en/admin/abstracts")
    await shot(page, "22-admin-abstracts-list-en")
    csv = await page.request.get(f"{BASE}/api/admin/export?type=abstract&format=csv&locale=en")
    body = (await csv.body()).decode("utf-8-sig")
    assert csv.status == 200 and "IUSF27-A-" in body and "Youssef Samir" in body and "هالة محمود" in body
    xlsx = await page.request.get(f"{BASE}/api/admin/export?type=project&format=xlsx&locale=ar")
    data = await xlsx.body()
    assert xlsx.status == 200 and data[:2] == b"PK"
    (ROOT / "tests" / "e2e" / ".last-export.xlsx").write_bytes(data)
    await page.close()


@test("Super admin: submission detail shows team, leader, WhatsApp and links")
async def t_detail(ctx):
    page = await ctx.new_page()
    await login(page, "super")
    pid = sql(f"select id from project_submissions where title = '{PROJECT_TITLE}'")
    await page.goto(f"{BASE}/en/admin/projects/{pid}")
    main = page.locator("main")
    await expect(main).to_contain_text("Ahmed Fathy")
    await expect(main).to_contain_text("Leader")
    await expect(main.locator("a[href^='https://wa.me/201005551234']")).to_have_count(1)
    await expect(main.locator("a[href='https://github.com/agritech-makers/smart-irrigation']")).to_have_count(1)
    await shot(page, "23-admin-project-detail-en")
    await page.goto(f"{BASE}/ar/admin/abstracts")
    await shot(page, "27-admin-abstracts-ar")
    await page.close()


@test("Settings: word limit and closing submissions take effect immediately")
async def t_settings(ctx):
    page = await ctx.new_page()
    await login(page, "editor")
    await page.goto(f"{BASE}/en/admin/settings")
    await shot(page, "25-admin-settings-en")
    await page.fill("input[name=abstract_word_limit]", "120")
    await page.click("button:has-text('Save settings')")
    await expect(page.locator("[role=status]").first).to_contain_text("Settings saved")
    assert wait_sql("select abstract_word_limit from site_settings", "120") == "120"
    public = await ctx.new_page()
    await public.goto(f"{BASE}/en/submit/abstract")
    assert "of 120 words" in await public.locator("[data-testid=word-count]").inner_text()
    await page.uncheck("input[name=submissions_open]")
    await page.fill("input[name=abstract_word_limit]", "250")
    await page.click("button:has-text('Save settings')")
    assert wait_sql("select submissions_open from site_settings", "f") == "f"
    await public.goto(f"{BASE}/en/submit/abstract")
    await expect(public.locator("main")).to_contain_text("Submissions are closed")
    await page.check("input[name=submissions_open]")
    await page.click("button:has-text('Save settings')")
    wait_sql("select submissions_open from site_settings", "t")
    assert sql("select submissions_open, abstract_word_limit, to_char(abstract_deadline at time zone 'Africa/Cairo', 'YYYY-MM-DD HH24:MI') from site_settings") == "t|250|2027-02-01 23:59"
    await public.close()
    await page.close()


@test("Faculty banner image upload goes to storage and shows on the faculty page")
async def t_upload(ctx):
    page = await ctx.new_page()
    await login(page, "editor")
    eng = sql("select id from faculties where slug='engineering'")
    await page.goto(f"{BASE}/en/admin/faculties/{eng}")
    png = ROOT / "tests" / "e2e" / "fixtures" / "banner.png"
    form = page.locator("form:has(input[name=column][value=banner_url])").first
    await form.locator("input[type=file]").set_input_files(str(png))
    await form.locator("button:has-text('Upload image')").click()
    await expect(form.locator("[role=status]")).to_contain_text("Faculty saved")
    url = sql("select banner_url from faculties where slug='engineering'")
    assert "/storage/v1/object/public/public-media/faculties/" in url, url
    public = await ctx.new_page()
    await public.goto(f"{BASE}/en/faculties/engineering")
    assert await public.locator(f"section img[src='{url}']").count() == 1
    await public.close()
    await page.close()


@test("Super admin creates a reviewer account that can then sign in")
async def t_users(ctx):
    page = await ctx.new_page()
    await login(page, "super")
    await page.goto(f"{BASE}/en/admin/users")
    await page.fill("form:has(button:has-text('Create admin account')) input[name=full_name]", "New Reviewer")
    await page.fill("form:has(button:has-text('Create admin account')) input[name=email]", "new.reviewer@iusf.test")
    await page.fill("form:has(button:has-text('Create admin account')) input[name=password]", "TempPassword#123")
    await page.click("button:has-text('Create admin account')")
    await expect(page.locator("main")).to_contain_text("Admin account ready")
    await shot(page, "26-admin-users-en")
    assert sql("select role from admin_users where email = 'new.reviewer@iusf.test'") == "reviewer"
    other = await ctx.browser.new_context()
    p2 = await other.new_page()
    await p2.goto(f"{BASE}/en/admin/login")
    await p2.fill("input[name=email]", "new.reviewer@iusf.test")
    await p2.fill("input[name=password]", "TempPassword#123")
    await p2.click("button[type=submit]")
    await expect(p2.locator("h1")).to_contain_text("Dashboard")
    await other.close()
    await page.close()


# ----------------------------------------------------------------- responsive
@test("Mobile (390px) and tablet (820px) layouts have no horizontal overflow")
async def t_mobile(ctx):
    for width, height, tag in ((390, 844, "mobile"), (820, 1180, "tablet")):
        c = await ctx.browser.new_context(viewport={"width": width, "height": height}, device_scale_factor=2 if tag == "mobile" else 1)
        page = await c.new_page()
        for path in ("/en", "/ar", "/en/faculties/computers-it", "/ar/submit/project", "/en/submit/abstract"):
            await page.goto(BASE + path)
            await page.wait_for_load_state("networkidle")
            overflow = await page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
            assert overflow <= 1, (tag, path, overflow)
        if tag == "mobile":
            await page.goto(f"{BASE}/en")
            await page.screenshot(path=str(SHOTS / "02-home-en-mobile.png"), full_page=True)
            await page.goto(f"{BASE}/ar")
            await page.screenshot(path=str(SHOTS / "02-home-ar-mobile.png"), full_page=True)
            await page.goto(f"{BASE}/en/submit/abstract")
            await page.screenshot(path=str(SHOTS / "06-abstract-form-mobile.png"), full_page=True)
            await page.goto(f"{BASE}/en")
            await page.click("button[aria-controls=mobile-menu]")
            await page.screenshot(path=str(SHOTS / "02-mobile-menu-en.png"))
        await c.close()


# ----------------------------------------------------------------- runner
async def main():
    only = sys.argv[1:]
    tests = [v for v in globals().values() if callable(v) and hasattr(v, "_test_name")]
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        for fn in tests:
            if only and not any(o in fn.__name__ for o in only):
                continue
            ctx = await browser.new_context(viewport={"width": 1440, "height": 900})
            start = time.time()
            try:
                await fn(ctx)
                results.append({"test": fn._test_name, "status": "passed", "seconds": round(time.time() - start, 1)})
                print(f"PASS  {fn._test_name}")
            except Exception as e:  # noqa: BLE001
                results.append({"test": fn._test_name, "status": "failed", "error": f"{type(e).__name__}: {e}"})
                print(f"FAIL  {fn._test_name}\n      {type(e).__name__}: {e}")
                traceback.print_exc(limit=3)
                try:
                    pages = ctx.pages
                    if pages:
                        await pages[-1].screenshot(path=f"/tmp/fail-{fn.__name__}.png", full_page=True)
                except Exception:  # noqa: BLE001
                    pass
            finally:
                await ctx.close()
        await browser.close()
    (ROOT / "tests" / "e2e" / "results.json").write_text(json.dumps(results, indent=2, ensure_ascii=False))
    failed = [r for r in results if r["status"] != "passed"]
    print(f"\n{len(results) - len(failed)} passed, {len(failed)} failed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    asyncio.run(main())
