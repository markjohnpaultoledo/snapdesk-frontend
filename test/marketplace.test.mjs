import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { userInfo } from "node:os";
import express from "express";
import pg from "pg";
import { databaseOptions } from "../server/bootstrap.mjs";
import { createRegistrationRouter } from "../server/registration.mjs";
import { digest, randomToken } from "../server/registration-security.mjs";

test("authenticated marketplace supports staff jobs and private applications", { skip: process.env.RUN_REGISTRATION_DB_TESTS !== "1" }, async () => {
  const schema = `marketplace_test_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Pool();
  await admin.query(`CREATE SCHEMA ${schema}`);
  const url = new URL("postgresql://localhost/");
  url.pathname = `/${encodeURIComponent(process.env.PGDATABASE || process.env.PGUSER || userInfo().username)}`;
  if (process.env.PGHOST) url.searchParams.set("host", process.env.PGHOST);
  if (process.env.PGPORT) url.searchParams.set("port", process.env.PGPORT);
  url.searchParams.set("schema", schema);
  const pool = new pg.Pool(databaseOptions(url.toString()));
  const config = { origin: "https://snapdesk.test", webhookSecret: "webhook-key", verificationKey: "test-key", live: false, requireEmailVerification: false };
  let server;
  try {
    await pool.query(await readFile(new URL("../server/registration-schema.sql", import.meta.url), "utf8"));
    const marketplaceSchema = await readFile(new URL("../server/marketplace-schema.sql", import.meta.url), "utf8");
    await pool.query(marketplaceSchema);
    await pool.query(marketplaceSchema);
    const users = {};
    for (const [name, isAdmin, role] of [["staff", true, null], ["candidate", false, "talent"], ["other", false, "talent"], ["client", false, "client"], ["client2", false, "client"], ["legacy", false, null]]) {
      const id = randomUUID();
      const session = randomToken();
      await pool.query(
        `INSERT INTO registration_attempts (id, full_name, email, username, birthday, gender, password_hash, status_token_hash, paid_at, contact_number, account_role)
         VALUES ($1, $2, $3, $4, '1990-01-01', 'female', 'unused', $5, now(), $6, $7)`,
        [id, `${name} person`, `${name}@example.com`, name, digest(randomToken()), "+63 912 345 6789", role]
      );
      await pool.query("INSERT INTO accounts (id, verification_nonce, verification_expires_at, is_admin) VALUES ($1, $2, now() + interval '1 day', $3)", [id, randomToken(), isAdmin]);
      await pool.query("INSERT INTO account_sessions (token_hash, account_id, expires_at) VALUES ($1, $2, now() + interval '1 day')", [digest(session), id]);
      users[name] = { id, cookie: `session=${session}` };
    }

    const app = express();
    app.use("/api", createRegistrationRouter({
      pool, config,
      sendMail: async () => { throw new Error("Unexpected email"); },
      createCheckout: async () => { throw new Error("Unexpected checkout"); },
    }));
    server = await new Promise((resolve) => {
      const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    });
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const get = (path, user) => fetch(`${base}${path}`, { headers: user ? { cookie: users[user].cookie } : {} });
    const post = (path, body, user, origin = config.origin) => fetch(`${base}${path}`, {
      method: "POST",
      headers: { origin, "content-type": "application/json", ...(user ? { cookie: users[user].cookie } : {}) },
      body: JSON.stringify(body),
    });

    assert.equal((await get("/marketplace/jobs")).status, 401);
    assert.equal((await get("/marketplace/jobs", "legacy")).status, 403);
    assert.equal((await post("/auth/role", { accountRole: "admin" }, "legacy")).status, 400);
    assert.equal((await post("/auth/role", { accountRole: "talent" }, "legacy", "https://other.example")).status, 403);
    assert.equal((await post("/auth/role", { accountRole: "talent" }, "legacy")).status, 200);
    assert.equal((await post("/auth/role", { accountRole: "client" }, "legacy")).status, 409);
    assert.equal((await (await get("/auth/session", "legacy")).json()).accountRole, "talent");
    assert.equal((await get("/marketplace/admin/jobs", "candidate")).status, 403);
    const job = {
      title: "TypeScript developer", clientName: "Example client", description: "Help build an accessible interface.",
      location: "Remote", skills: ["TypeScript", "React"], jobType: "hourly",
      currency: "USD", budgetMin: "20.00", budgetMax: "30.00",
    };
    assert.equal((await post("/marketplace/admin/jobs", job, "candidate")).status, 403);
    assert.equal((await post("/marketplace/client/jobs", job, "candidate")).status, 403);
    assert.equal((await get("/marketplace/jobs", "client")).status, 403);
    assert.equal((await post("/marketplace/admin/jobs", job, "staff", "https://other.example")).status, 403);
    assert.equal((await post("/marketplace/admin/jobs", { ...job, budgetMin: "31" }, "staff")).status, 400);
    let response = await post("/marketplace/admin/jobs", job, "staff");
    assert.equal(response.status, 201);
    const jobId = (await response.json()).id;
    response = await post("/marketplace/admin/jobs", { ...job, title: "Long description", description: "字".repeat(10000) }, "staff");
    assert.equal(response.status, 201);
    const longJobId = (await response.json()).id;
    assert.equal((await post(`/marketplace/admin/jobs/${longJobId}/close`, {}, "staff")).status, 200);

    assert.equal((await get("/marketplace/jobs?min=10", "candidate")).status, 400);
    response = await get("/marketplace/jobs?search=typescript&type=hourly&currency=USD&min=25&max=40", "candidate");
    assert.deepEqual((await response.json()).items.map((item) => item.id), [jobId]);
    response = await get("/marketplace/jobs?currency=PHP&min=25", "candidate");
    assert.equal((await response.json()).items.length, 0);

    const profile = { headline: "Developer", bio: "I build interfaces.", skills: ["React"], portfolioUrl: "https://example.com/portfolio" };
    assert.equal((await post("/marketplace/profile", { ...profile, headline: "Client company", skills: [] }, "client")).status, 200);
    assert.equal((await (await get("/marketplace/profile", "client")).json()).headline, "Client company");
    assert.equal((await post("/marketplace/profile", { ...profile, portfolioUrl: "javascript:alert(1)" }, "candidate")).status, 400);
    assert.equal((await post("/marketplace/profile", profile, "candidate")).status, 200);
    response = await get("/marketplace/profile", "candidate");
    const savedProfile = await response.json();
    assert.equal(savedProfile.headline, profile.headline);
    assert.equal(savedProfile.is_discoverable, false);
    assert.equal((await get("/marketplace/talent")).status, 401);
    assert.equal((await get("/marketplace/talent", "candidate")).status, 403);
    assert.equal((await get(`/marketplace/talent/${users.candidate.id}`, "candidate")).status, 403);
    assert.equal((await (await get("/marketplace/talent", "client")).json()).items.length, 0);
    assert.equal((await get(`/marketplace/talent/${users.candidate.id}`, "client")).status, 404);
    assert.equal((await post("/marketplace/profile", { ...profile, isDiscoverable: "true" }, "candidate")).status, 400);
    assert.equal((await post("/marketplace/profile", { ...profile, isDiscoverable: true }, "client")).status, 400);
    assert.equal((await post("/marketplace/profile", { ...profile, isDiscoverable: true }, "candidate")).status, 200);
    response = await get("/marketplace/talent?search=react", "client");
    const directory = await response.json();
    assert.deepEqual(directory.items.map((item) => item.id), [users.candidate.id]);
    assert.deepEqual(Object.keys(directory.items[0]).sort(), ["bio", "full_name", "headline", "id", "skills"]);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal((await (await get("/marketplace/talent?search=%25", "client")).json()).items.length, 0);
    assert.equal((await get("/marketplace/talent?page=0", "client")).status, 400);
    response = await get(`/marketplace/talent/${users.candidate.id}`, "client");
    const directoryProfile = await response.json();
    assert.deepEqual(Object.keys(directoryProfile).sort(), ["bio", "full_name", "headline", "id", "portfolio_url", "skills"]);
    assert.equal(directoryProfile.portfolio_url, profile.portfolioUrl);
    assert.equal((await post("/marketplace/profile", profile, "candidate")).status, 200);
    assert.equal((await (await get(`/marketplace/talent/${users.candidate.id}`, "client")).json()).id, users.candidate.id);
    assert.equal((await post("/marketplace/profile", { ...profile, isDiscoverable: false }, "candidate")).status, 200);
    assert.equal((await (await get("/marketplace/talent", "client")).json()).items.length, 0);
    assert.equal((await get(`/marketplace/talent/${users.candidate.id}`, "client")).status, 404);
    for (let i = 0; i < 21; i++) {
      const id = randomUUID();
      await pool.query(
        `INSERT INTO registration_attempts (id, full_name, email, username, birthday, gender, password_hash, status_token_hash, paid_at, account_role)
         VALUES ($1, $2, $3, $4, '1990-01-01', 'female', 'unused', $5, now(), 'talent')`,
        [id, `Directory talent ${i}`, `directory${i}@example.com`, `directory${i}`, digest(randomToken())]
      );
      await pool.query("INSERT INTO accounts (id, verification_nonce, verification_expires_at) VALUES ($1, $2, now() + interval '1 day')", [id, randomToken()]);
      await pool.query("INSERT INTO freelancer_profiles (account_id, is_discoverable) VALUES ($1, true)", [id]);
    }
    const firstTalentPage = await (await get("/marketplace/talent?page=1", "client")).json();
    const secondTalentPage = await (await get("/marketplace/talent?page=2", "client")).json();
    assert.equal(firstTalentPage.items.length, 20);
    assert.equal(firstTalentPage.hasMore, true);
    assert.equal(secondTalentPage.items.length, 1);
    assert.equal(secondTalentPage.hasMore, false);
    assert.ok(secondTalentPage.items.every((item) => !firstTalentPage.items.some((first) => first.id === item.id)));
    assert.equal((await post(`/marketplace/jobs/${jobId}/applications`, { coverLetter: "I can help." }, "candidate")).status, 201);
    assert.equal((await post(`/marketplace/jobs/${jobId}/applications`, { coverLetter: "Again" }, "candidate")).status, 409);
    response = await get("/marketplace/applications", "other");
    assert.equal((await response.json()).items.length, 0);
    assert.equal((await get(`/marketplace/admin/jobs/${jobId}/applications`, "candidate")).status, 403);
    response = await get(`/marketplace/admin/jobs/${jobId}/applications`, "staff");
    const application = (await response.json()).items[0];
    assert.equal(application.email, "candidate@example.com");
    assert.equal(application.contact_number, "+63 912 345 6789");
    assert.equal(application.headline, profile.headline);
    assert.equal(Object.hasOwn(application, "address"), false);
    assert.equal((await post(`/marketplace/admin/applications/${application.id}/status`, { status: "shortlisted" }, "candidate")).status, 403);
    assert.equal((await post(`/marketplace/admin/applications/${application.id}/status`, { status: "shortlisted" }, "staff")).status, 200);
    response = await get("/marketplace/applications", "candidate");
    assert.equal((await response.json()).items[0].status, "shortlisted");

    response = await post("/marketplace/client/jobs", { ...job, title: "Client-owned job" }, "client");
    assert.equal(response.status, 201);
    const clientJobId = (await response.json()).id;
    assert.equal((await post(`/marketplace/jobs/${clientJobId}/applications`, { coverLetter: "I can help." }, "client")).status, 403);
    assert.equal((await post(`/marketplace/jobs/${clientJobId}/applications`, { coverLetter: "I can help." }, "candidate")).status, 201);
    assert.equal((await get(`/marketplace/client/jobs/${clientJobId}/applications`, "client2")).status, 404);
    assert.equal((await get(`/marketplace/client/jobs/${jobId}/applications`, "client")).status, 404);
    response = await get(`/marketplace/client/jobs/${clientJobId}/applications`, "client");
    const clientApplication = (await response.json()).items[0];
    assert.equal(clientApplication.email, "candidate@example.com");
    assert.equal(clientApplication.contact_number, "+63 912 345 6789");
    assert.equal(Object.hasOwn(clientApplication, "address"), false);
    assert.equal((await post(`/marketplace/client/applications/${clientApplication.id}/status`, { status: "reviewed" }, "client2")).status, 404);
    assert.equal((await post(`/marketplace/client/applications/${clientApplication.id}/status`, { status: "reviewed" }, "client")).status, 200);
    assert.equal((await post(`/marketplace/client/jobs/${clientJobId}/close`, {}, "client2")).status, 404);
    assert.equal((await post(`/marketplace/client/jobs/${clientJobId}/close`, {}, "client")).status, 200);
    response = await get("/marketplace/client/jobs", "client2");
    assert.equal((await response.json()).items.length, 0);

    for (let i = 0; i < 21; i++) {
      await pool.query(
        `INSERT INTO job_posts (id, created_by, title, client_name, description, location, job_type, currency, budget_min, budget_max)
         VALUES ($1, $2, $3, 'Client', 'Description', 'Remote', 'fixed', 'PHP', 1, 2)`,
        [randomUUID(), users.staff.id, `Other job ${i}`]
      );
    }
    response = await get("/marketplace/jobs?page=1", "candidate");
    const firstPage = await response.json();
    assert.equal(firstPage.items.length, 20);
    assert.equal(firstPage.hasMore, true);
    response = await get("/marketplace/jobs?page=2", "candidate");
    const secondPage = await response.json();
    assert.equal(secondPage.items.length, 2);
    assert.equal(secondPage.hasMore, false);
    assert.ok(secondPage.items.every((item) => !firstPage.items.some((first) => first.id === item.id)));

    assert.equal((await post(`/marketplace/admin/jobs/${jobId}/close`, {}, "staff")).status, 200);
    assert.equal((await get(`/marketplace/jobs/${jobId}`, "candidate")).status, 404);
    assert.equal((await post(`/marketplace/jobs/${jobId}/applications`, { coverLetter: "Please consider me." }, "other")).status, 409);
    await pool.query("UPDATE accounts SET is_admin = false WHERE id = $1", [users.staff.id]);
    assert.equal((await get("/marketplace/admin/jobs", "staff")).status, 403);
    config.requireEmailVerification = true;
    assert.equal((await get("/marketplace/jobs", "candidate")).status, 401);
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await pool.end();
    await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
  }
});
