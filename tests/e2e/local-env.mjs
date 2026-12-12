#!/usr/bin/env node
/**
 * Prepares a local end-to-end environment:
 *   - writes tests/e2e/.env.e2e with keys signed for the test shim
 *     (scripts/run-e2e.sh exports it; your own .env.local is left untouched)
 *   - creates test admin accounts (super admin, editor, reviewer, non-admin)
 * Usage: node tests/e2e/local-env.mjs
 */
import fs from "node:fs";
import pg from "pg";
import { signJwt, hashPassword } from "./supabase-shim.mjs";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/iusf_test";
const far = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 365 * 5;
const anon = signJwt({ role: "anon", iss: "supabase-test-shim", iat: 0, exp: far });
const service = signJwt({ role: "service_role", iss: "supabase-test-shim", iat: 0, exp: far });

const target = process.argv[2] ?? "tests/e2e/.env.e2e";
fs.writeFileSync(
  target,
  [
    "# Local end-to-end test environment (test shim) — not for production",
    "NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321",
    `NEXT_PUBLIC_SUPABASE_ANON_KEY=${anon}`,
    `SUPABASE_SERVICE_ROLE_KEY=${service}`,
    "NEXT_PUBLIC_SITE_URL=http://localhost:3000",
    "",
  ].join("\n"),
);

export const TEST_USERS = {
  super: { email: "admin@iusf.test", password: "SuperAdmin#2027", role: "super_admin", name: "Test Super Admin" },
  editor: { email: "editor@iusf.test", password: "EditorUser#2027", role: "editor", name: "Test Editor" },
  reviewer: { email: "reviewer@iusf.test", password: "Reviewer#2027", role: "reviewer", name: "Test Reviewer" },
  outsider: { email: "student@iusf.test", password: "Student#2027x", role: null, name: "Not An Admin" },
};

const client = new pg.Client({ connectionString: DATABASE_URL });
await client.connect();
for (const u of Object.values(TEST_USERS)) {
  const { rows } = await client.query(
    `insert into auth.users (email, encrypted_password, email_confirmed_at) values ($1, $2, now())
     on conflict (email) do update set encrypted_password = excluded.encrypted_password returning id`,
    [u.email, hashPassword(u.password)],
  );
  if (u.role) {
    await client.query(
      `insert into public.admin_users (user_id, email, full_name, role) values ($1, $2, $3, $4)
       on conflict (user_id) do update set role = excluded.role, is_active = true`,
      [rows[0].id, u.email, u.name, u.role],
    );
  }
}
await client.end();
console.log(`Wrote ${target} and created test users:`, Object.values(TEST_USERS).map((u) => u.email).join(", "));
