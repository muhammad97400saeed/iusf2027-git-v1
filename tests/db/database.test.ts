import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "pg";
import { randomUUID } from "node:crypto";
import {
  abstractPayload,
  asRole,
  connect,
  expectPgError,
  FACULTY,
  projectPayload,
  THEME,
  words,
} from "./helpers";
import { countWords } from "@/lib/validation/text";

let db: Client;
const users = {
  superAdmin: randomUUID(),
  secondSuper: randomUUID(),
  editor: randomUUID(),
  reviewer: randomUUID(),
  student: randomUUID(), // authenticated, but not an admin
  inactive: randomUUID(),
};

async function submit(fn: "submit_abstract" | "submit_project", payload: unknown) {
  return asRole(db, "service_role", null, async (q) => {
    const { rows } = await q(`select public.${fn}($1::jsonb) as r`, [JSON.stringify(payload)]);
    return rows[0].r as { ok: boolean; code?: string; field?: string; reference_code?: string; duplicate?: boolean; id?: string };
  }, { commit: true });
}

beforeAll(async () => {
  db = await connect();
  for (const [name, id] of Object.entries(users)) {
    await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `${name}@test.local`]);
  }
  await db.query(
    `insert into public.admin_users (user_id, email, role, is_active) values
       ($1, 'superAdmin@test.local', 'super_admin', true),
       ($2, 'editor@test.local', 'editor', true),
       ($3, 'reviewer@test.local', 'reviewer', true),
       ($4, 'inactive@test.local', 'editor', false)`,
    [users.superAdmin, users.editor, users.reviewer, users.inactive],
  );
});

afterAll(async () => {
  await db?.end();
});

// ---------------------------------------------------------------------------
describe("public (anon) access", () => {
  it("reads all published faculties and themes", async () => {
    const r = await asRole(db, "anon", null, async (q) => ({
      faculties: (await q("select count(*)::int n from public.faculties")).rows[0].n,
      themes: (await q("select count(*)::int n from public.themes")).rows[0].n,
      settings: (await q("select short_name from public.site_settings")).rows[0].short_name,
      content: (await q("select count(*)::int n from public.content_blocks")).rows[0].n,
    }));
    expect(r.faculties).toBe(8);
    expect(r.themes).toBe(27);
    expect(r.settings).toBe("IUSF 2027");
    expect(r.content).toBeGreaterThan(5);
  });

  it("hides unpublished faculties and their themes", async () => {
    await db.query("begin");
    await db.query("update public.faculties set is_published = false where id = $1", [FACULTY.cs]);
    await db.query("set local role anon");
    const f = await db.query("select count(*)::int n from public.faculties");
    const t = await db.query("select count(*)::int n from public.themes where faculty_id = $1", [FACULTY.cs]);
    await db.query("rollback");
    expect(f.rows[0].n).toBe(7);
    expect(t.rows[0].n).toBe(0);
  });

  it("hides unpublished themes", async () => {
    await db.query("begin");
    await db.query("update public.themes set is_published = false where id = $1", [THEME.cs1]);
    await db.query("set local role anon");
    const t = await db.query("select count(*)::int n from public.themes where id = $1", [THEME.cs1]);
    await db.query("rollback");
    expect(t.rows[0].n).toBe(0);
  });

  it.each([
    "teams",
    "team_members",
    "abstract_submissions",
    "project_submissions",
    "project_faculties",
    "submission_status_history",
    "admin_users",
  ])("cannot read %s", async (table) => {
    await expectPgError(asRole(db, "anon", null, (q) => q(`select * from public.${table}`)), "42501");
  });

  it("cannot write website content", async () => {
    await expectPgError(
      asRole(db, "anon", null, (q) => q("update public.faculties set name_en = 'x'")),
      "42501",
    );
    await expectPgError(
      asRole(db, "anon", null, (q) =>
        q("insert into public.themes (title_en, title_ar) values ('x1','x1')"),
      ),
      "42501",
    );
  });

  it("cannot call the submission or admin functions directly", async () => {
    const payload = JSON.stringify(abstractPayload());
    for (const role of ["anon", "authenticated"] as const) {
      await expectPgError(
        asRole(db, role, role === "authenticated" ? users.student : null, (q) =>
          q("select public.submit_abstract($1::jsonb)", [payload]),
        ),
        "42501",
      );
    }
    await expectPgError(
      asRole(db, "anon", null, (q) => q("select public.admin_dashboard_stats()")),
      "42501",
    );
    await expectPgError(
      asRole(db, "anon", null, (q) => q("select public.check_rate_limit('x', 1, 60)")),
      "42501",
    );
  });

  it("cannot reach private schema tables", async () => {
    await expectPgError(
      asRole(db, "anon", null, (q) => q("select * from private.rate_limit_hits")),
      "42501",
    );
  });
});

// ---------------------------------------------------------------------------
describe("submit_abstract", () => {
  it("accepts a valid abstract and returns a reference number", async () => {
    const r = await submit("submit_abstract", abstractPayload());
    expect(r.ok).toBe(true);
    expect(r.duplicate).toBe(false);
    expect(r.reference_code).toMatch(/^IUSF27-A-[2-9A-HJ-NP-Z]{6}$/);
    const row = await db.query(
      `select a.word_count, a.status, t.whatsapp, count(m.*)::int members, count(m.*) filter (where m.is_leader)::int leaders
         from public.abstract_submissions a join public.teams t on t.id = a.team_id
         join public.team_members m on m.team_id = t.id
        where a.reference_code = $1 group by a.word_count, a.status, t.whatsapp`,
      [r.reference_code],
    );
    expect(row.rows[0]).toMatchObject({ word_count: 120, status: "submitted", whatsapp: "+201001234567", members: 2, leaders: 1 });
    const history = await db.query(
      "select to_status from public.submission_status_history where submission_id = $1",
      [r.id],
    );
    expect(history.rows).toEqual([{ to_status: "submitted" }]);
  });

  it("accepts an official conference theme for any faculty", async () => {
    const r = await submit("submit_abstract", abstractPayload({ faculty_id: FACULTY.pt, theme_id: THEME.conf1 }));
    expect(r.ok).toBe(true);
  });

  it("is idempotent for the same form session", async () => {
    const p = abstractPayload();
    const a = await submit("submit_abstract", p);
    const b = await submit("submit_abstract", p);
    expect(b).toMatchObject({ ok: true, duplicate: true, reference_code: a.reference_code });
  });

  it("detects the same content sent again with a new session key", async () => {
    const p = abstractPayload();
    const a = await submit("submit_abstract", p);
    const b = await submit("submit_abstract", { ...p, idempotency_key: randomUUID(), group_name: `  ${p.group_name.toUpperCase()} ` });
    expect(b).toMatchObject({ ok: true, duplicate: true, reference_code: a.reference_code });
  });

  it.each<[string, Record<string, unknown>, string, string]>([
    ["theme from another faculty", { theme_id: THEME.eng1 }, "theme_id", "invalid_theme"],
    ["missing theme", { theme_id: "" }, "theme_id", "required"],
    ["unknown faculty", { faculty_id: randomUUID() }, "faculty_id", "invalid_faculty"],
    ["abstract over the word limit", { abstract: words(251) }, "abstract", "word_limit"],
    ["abstract too short", { abstract: words(9) }, "abstract", "too_short"],
    ["empty abstract", { abstract: "   " }, "abstract", "required"],
    ["invalid WhatsApp number", { whatsapp: "12ab" }, "whatsapp", "invalid_phone"],
    ["missing group name", { group_name: " " }, "group_name", "required"],
    ["missing supervisor", { supervisor_name: "" }, "supervisor_name", "required"],
    ["no members", { members: [] }, "members", "too_few"],
    [
      "two leaders",
      { members: [{ student_id: "A100", full_name: "One", is_leader: true }, { student_id: "A101", full_name: "Two", is_leader: true }] },
      "members",
      "single_leader",
    ],
    [
      "no leader",
      { members: [{ student_id: "A100", full_name: "One", is_leader: false }] },
      "members",
      "leader_required",
    ],
    [
      "duplicate student IDs (case-insensitive)",
      { members: [{ student_id: "ab-12", full_name: "One", is_leader: true }, { student_id: "AB-12", full_name: "Two", is_leader: false }] },
      "members",
      "duplicate_student_id",
    ],
    [
      "invalid student ID",
      { members: [{ student_id: "x", full_name: "One", is_leader: true }] },
      "members.0.student_id",
      "invalid_student_id",
    ],
    [
      "missing member name",
      { members: [{ student_id: "A100", full_name: "", is_leader: true }] },
      "members.0.full_name",
      "required",
    ],
    ["missing idempotency key", { idempotency_key: "nope" }, "form", "invalid_payload"],
  ])("rejects %s", async (_label, overrides, field, code) => {
    const r = await submit("submit_abstract", abstractPayload(overrides));
    expect(r).toMatchObject({ ok: false, field, code });
  });

  it("counts exactly 250 words as within the limit (Arabic text, mixed whitespace)", async () => {
    const arabic = Array.from({ length: 250 }, (_, i) => (i % 3 === 0 ? "الابتكار\n" : i % 3 === 1 ? "والاستدامة " : "بحث\t")).join("");
    expect(countWords(arabic)).toBe(250);
    const r = await submit("submit_abstract", abstractPayload({ abstract: arabic }));
    expect(r.ok).toBe(true);
  });

  it("enforces the deadline, the open/closed switch and team-size limits from settings", async () => {
    await db.query("update public.site_settings set abstract_deadline = now() - interval '1 minute'");
    expect(await submit("submit_abstract", abstractPayload())).toMatchObject({ ok: false, code: "deadline_passed" });
    await db.query("update public.site_settings set abstract_deadline = now() + interval '1 day', submissions_open = false");
    expect(await submit("submit_abstract", abstractPayload())).toMatchObject({ ok: false, code: "submissions_closed" });
    await db.query("update public.site_settings set submissions_open = true, max_team_members = 1");
    expect(await submit("submit_abstract", abstractPayload())).toMatchObject({ ok: false, code: "too_many" });
    await db.query("update public.site_settings set max_team_members = null, min_team_members = 3");
    expect(await submit("submit_abstract", abstractPayload())).toMatchObject({ ok: false, code: "too_few" });
    await db.query("update public.site_settings set min_team_members = 1, abstract_deadline = '2027-02-01 23:59:59+02'");
  });

  it("matches the JavaScript word counter", async () => {
    const samples = ["", "  one ", "a\nb\tc", "مرحبا  بالعالم", "x y​z", "  الذكاء الاصطناعي — AI  "];
    for (const s of samples) {
      const { rows } = await db.query("select private.word_count($1) n", [s]);
      expect(rows[0].n).toBe(countWords(s));
    }
  });
});

// ---------------------------------------------------------------------------
describe("submit_project", () => {
  it("accepts a multi-faculty project and normalises the GitHub URL", async () => {
    const r = await submit("submit_project", projectPayload());
    expect(r.ok).toBe(true);
    expect(r.reference_code).toMatch(/^IUSF27-P-[2-9A-HJ-NP-Z]{6}$/);
    const row = await db.query(
      `select p.github_url, p.locale, array_agg(pf.faculty_id order by pf.faculty_id) faculties
         from public.project_submissions p join public.project_faculties pf on pf.project_id = p.id
        where p.reference_code = $1 group by p.github_url, p.locale`,
      [r.reference_code],
    );
    expect(row.rows[0].github_url).toBe("https://github.com/iusf/energy-monitor");
    expect(row.rows[0].locale).toBe("ar");
    expect(row.rows[0].faculties.sort()).toEqual([FACULTY.cs, FACULTY.eng].sort());
  });

  it.each<[string, Record<string, unknown>, string, string]>([
    ["no faculties", { faculty_ids: [] }, "faculty_ids", "required"],
    ["repeated faculty", { faculty_ids: [FACULTY.cs, FACULTY.cs] }, "faculty_ids", "invalid_faculty"],
    ["theme outside the selected faculties", { theme_id: THEME.pharmacy2 }, "theme_id", "invalid_theme"],
    ["invalid GitHub URL", { github_url: "https://gitlab.com/a/b" }, "github_url", "invalid_github"],
    ["invalid video URL", { video_url: "ftp://video" }, "video_url", "invalid_url"],
    ["missing title", { title: "  " }, "title", "required"],
    ["description over the limit", { description: words(251) }, "description", "word_limit"],
  ])("rejects %s", async (_label, overrides, field, code) => {
    const r = await submit("submit_project", projectPayload(overrides));
    expect(r).toMatchObject({ ok: false, field, code });
  });

  it("makes video and GitHub links mandatory when configured", async () => {
    expect((await submit("submit_project", projectPayload({ video_url: "", github_url: "" }))).ok).toBe(true);
    await db.query("update public.site_settings set require_video_url = true, require_github_url = true");
    expect(await submit("submit_project", projectPayload({ video_url: "" }))).toMatchObject({ field: "video_url", code: "required" });
    expect(await submit("submit_project", projectPayload({ github_url: "" }))).toMatchObject({ field: "github_url", code: "required" });
    await db.query("update public.site_settings set require_video_url = false, require_github_url = false");
  });
});

// ---------------------------------------------------------------------------
describe("database integrity constraints (defence in depth)", () => {
  it("rejects a team with two leaders even when written directly", async () => {
    await expectPgError(
      asRole(db, "service_role", null, async (q) => {
        const t = await q("insert into public.teams (group_name, supervisor_name, whatsapp) values ('G1','S1','+201001234567') returning id");
        await q("insert into public.team_members (team_id, student_id, full_name, is_leader, position) values ($1,'X1','Ann',true,1),($1,'X2','Bob',true,2)", [t.rows[0].id]);
      }),
      "23505",
    );
  });

  it("rejects a team without a leader at commit time", async () => {
    await expectPgError(
      asRole(db, "service_role", null, async (q) => {
        const t = await q("insert into public.teams (group_name, supervisor_name, whatsapp) values ('G1','S1','+201001234567') returning id");
        await q("insert into public.team_members (team_id, student_id, full_name, is_leader, position) values ($1,'X1','Ann',false,1)", [t.rows[0].id]);
      }),
      /exactly one leader/,
    );
  });

  it("rejects duplicate student IDs in one team", async () => {
    await expectPgError(
      asRole(db, "service_role", null, async (q) => {
        const t = await q("insert into public.teams (group_name, supervisor_name, whatsapp) values ('G1','S1','+201001234567') returning id");
        await q("insert into public.team_members (team_id, student_id, full_name, is_leader, position) values ($1,'abc1','Ann',true,1),($1,'ABC1','Bob',false,2)", [t.rows[0].id]);
      }),
      "23505",
    );
  });

  it("rejects an abstract whose theme belongs to another faculty", async () => {
    await expectPgError(
      asRole(db, "service_role", null, async (q) => {
        const t = await q("insert into public.teams (group_name, supervisor_name, whatsapp) values ('G1','S1','+201001234567') returning id");
        await q("insert into public.team_members (team_id, student_id, full_name, is_leader, position) values ($1,'X1','Ann',true,1)", [t.rows[0].id]);
        await q(
          `insert into public.abstract_submissions (reference_code, team_id, faculty_id, theme_id, abstract_text, word_count, idempotency_key, content_hash)
           values ('IUSF27-A-ZZZZZZ', $1, $2, $3, 'text', 1, gen_random_uuid(), 'h1')`,
          [t.rows[0].id, FACULTY.cs, THEME.eng1],
        );
      }),
      /does not belong/,
    );
  });
});

// ---------------------------------------------------------------------------
describe("role-based access for administrators", () => {
  it("a signed-in non-admin sees no submissions and cannot call admin functions", async () => {
    const n = await asRole(db, "authenticated", users.student, async (q) =>
      (await q("select count(*)::int n from public.abstract_submissions")).rows[0].n,
    );
    expect(n).toBe(0);
    await expectPgError(
      asRole(db, "authenticated", users.student, (q) => q("select public.admin_dashboard_stats()")),
      "42501",
    );
    const updated = await asRole(db, "authenticated", users.student, async (q) =>
      (await q("update public.faculties set name_en = 'Hacked' returning id")).rowCount,
    );
    expect(updated).toBe(0);
  });

  it("an inactive admin is treated as a non-admin", async () => {
    await expectPgError(
      asRole(db, "authenticated", users.inactive, (q) => q("select public.admin_dashboard_stats()")),
      "42501",
    );
  });

  it("a reviewer can read and review submissions but not edit content", async () => {
    const ref = await submit("submit_abstract", abstractPayload());
    const r = await asRole(db, "authenticated", users.reviewer, async (q) => {
      const count = (await q("select count(*)::int n from public.abstract_submissions")).rows[0].n;
      const changed = (await q("select public.admin_set_status('abstract', array[$1]::uuid[], 'under_review', 'Assigned') n", [ref.id])).rows[0].n;
      const contentUpdated = (await q("update public.content_blocks set value_en = 'x' returning key")).rowCount;
      const settingsUpdated = (await q("update public.site_settings set short_name = 'x' returning id")).rowCount;
      return { count, changed, contentUpdated, settingsUpdated };
    }, { commit: true });
    expect(r.count).toBeGreaterThan(0);
    expect(r.changed).toBe(1);
    expect(r.contentUpdated).toBe(0);
    expect(r.settingsUpdated).toBe(0);

    const hist = await db.query(
      "select from_status, to_status, note, changed_by from public.submission_status_history where submission_id = $1 order by id",
      [ref.id],
    );
    expect(hist.rows.at(-1)).toEqual({ from_status: "submitted", to_status: "under_review", note: "Assigned", changed_by: users.reviewer });

    await expectPgError(
      asRole(db, "authenticated", users.reviewer, (q) => q("select public.admin_delete_submission('abstract', $1)", [ref.id])),
      "42501",
    );
  });

  it("an editor can manage faculties, themes, settings and content but not admin users", async () => {
    const r = await asRole(db, "authenticated", users.editor, async (q) => {
      const fac = (await q("update public.faculties set intro_en = intro_en where id = $1 returning id", [FACULTY.pt])).rowCount;
      const theme = await q(
        "insert into public.themes (faculty_id, title_en, title_ar, sort_order) values ($1, 'Rehabilitation technologies', 'تقنيات التأهيل', 1) returning id",
        [FACULTY.pt],
      );
      const settings = (await q("update public.site_settings set venue_en = 'Main campus' returning id")).rowCount;
      const content = (await q("update public.content_blocks set value_en = value_en where key = 'home.hero_intro' returning key")).rowCount;
      const facDelete = (await q("delete from public.faculties where id = $1 returning id", [FACULTY.pt])).rowCount;
      const updatedBy = (await q("select updated_by from public.site_settings")).rows[0].updated_by;
      return { fac, theme: theme.rowCount, settings, content, facDelete, updatedBy };
    });
    expect(r).toEqual({ fac: 1, theme: 1, settings: 1, content: 1, facDelete: 0, updatedBy: users.editor });

    await expectPgError(
      asRole(db, "authenticated", users.editor, (q) =>
        q("insert into public.admin_users (user_id, email, role) values ($1, 'student@test.local', 'super_admin')", [users.student]),
      ),
      "42501",
    );
  });

  it("a super admin manages admin users but cannot remove the last super admin", async () => {
    await expectPgError(
      asRole(db, "authenticated", users.superAdmin, (q) =>
        q("update public.admin_users set role = 'editor' where user_id = $1", [users.superAdmin]),
      ),
      /last active super_admin/,
    );

    const ok = await asRole(db, "authenticated", users.superAdmin, async (q) => {
      await q("insert into public.admin_users (user_id, email, role) values ($1, 'secondSuper@test.local', 'super_admin')", [users.secondSuper]);
      const demoted = (await q("update public.admin_users set role = 'editor' where user_id = $1 returning role", [users.superAdmin])).rows[0];
      return demoted.role;
    });
    expect(ok).toBe("editor");
  });

  it("lists, filters, searches and exports submissions with full team details", async () => {
    const leaderName = `Unique Leader ${randomUUID().slice(0, 6)}`;
    const p = abstractPayload({
      faculty_id: FACULTY.business,
      theme_id: "a7000000-0000-4000-8000-000000000003",
      members: [
        { student_id: "BUS-001", full_name: leaderName, is_leader: true },
        { student_id: "BUS-002", full_name: "Member Two", is_leader: false },
      ],
    });
    const sub = await submit("submit_abstract", p);
    const proj = await submit("submit_project", projectPayload({ faculty_ids: [FACULTY.business, FACULTY.cs], theme_id: THEME.conf1 }));

    const r = await asRole(db, "authenticated", users.reviewer, async (q) => {
      const byFaculty = (await q("select public.admin_list_submissions('abstract', null, $1) r", [FACULTY.business])).rows[0].r;
      const bySearch = (await q("select public.admin_list_submissions('abstract', $1, null, null, null, 'newest', 25, 0, true) r", [leaderName.toLowerCase()])).rows[0].r;
      const byRef = (await q("select public.admin_list_submissions('abstract', $1) r", [sub.reference_code])).rows[0].r;
      const byStatus = (await q("select public.admin_list_submissions('abstract', null, null, null, 'accepted') r")).rows[0].r;
      const projects = (await q("select public.admin_list_submissions('project', null, $1) r", [FACULTY.business])).rows[0].r;
      const detail = (await q("select public.admin_get_submission('project', $1) r", [proj.id])).rows[0].r;
      const stats = (await q("select public.admin_dashboard_stats() r")).rows[0].r;
      return { byFaculty, bySearch, byRef, byStatus, projects, detail, stats };
    });

    expect(r.byFaculty.total).toBeGreaterThanOrEqual(1);
    expect(r.byFaculty.rows.every((x: any) => x.faculties[0].id === FACULTY.business)).toBe(true);
    expect(r.bySearch.total).toBe(1);
    expect(r.bySearch.rows[0].leader).toEqual({ student_id: "BUS-001", full_name: leaderName });
    expect(r.bySearch.rows[0].members).toHaveLength(2);
    expect(r.bySearch.rows[0].text).toBe(p.abstract);
    expect(r.byRef.rows[0].reference_code).toBe(sub.reference_code);
    expect(r.byStatus.total).toBe(0);
    expect(r.projects.rows.some((x: any) => x.reference_code === proj.reference_code)).toBe(true);
    expect(r.detail.members[0].is_leader).toBe(true);
    expect(r.detail.faculties).toHaveLength(2);
    expect(r.detail.history[0].to_status).toBe("submitted");
    expect(r.stats.totals.abstracts).toBeGreaterThan(0);
    expect(r.stats.totals.projects).toBeGreaterThan(0);
    expect(r.stats.totals.faculties_total).toBe(8);
    expect(r.stats.daily.length).toBe(60);
    expect(r.stats.recent.length).toBeGreaterThan(0);
  });

  it("only editors can upload to the public media bucket", async () => {
    const insert = (q: any) =>
      q("insert into storage.objects (bucket_id, name) values ('public-media', $1)", [`faculties/${randomUUID()}.png`]);
    await expectPgError(asRole(db, "anon", null, insert), "42501");
    await expectPgError(asRole(db, "authenticated", users.reviewer, insert), "42501");
    await asRole(db, "authenticated", users.editor, insert); // succeeds
  });
});

// ---------------------------------------------------------------------------
describe("rate limiting", () => {
  it("allows up to the limit within one window", async () => {
    const key = `test:${randomUUID()}`;
    const results: boolean[] = [];
    for (let i = 0; i < 4; i++) {
      results.push(
        await asRole(db, "service_role", null, async (q) =>
          (await q("select public.check_rate_limit($1, 3, 600) ok", [key])).rows[0].ok, { commit: true }),
      );
    }
    expect(results).toEqual([true, true, true, false]);
  });
});
