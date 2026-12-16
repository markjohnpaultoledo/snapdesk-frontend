import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import express from "express";
import pg from "pg";
import { userInfo } from "node:os";
import { rootCertificates } from "node:tls";
import { createApp, databaseOptions } from "../server/bootstrap.mjs";
import { loadEnvironment } from "../server/configuration.mjs";
import { createRegistrationRouter } from "../server/registration.mjs";
import { digest, hashPassword, randomToken, validateRegistration, validPaymongoSignature, validVerificationToken, verificationToken } from "../server/registration-security.mjs";

const details = {
  fullName: "Example Person",
  email: "person@example.com",
  address: "123 Example Street",
  city: "Manila",
  country: "Philippines",
  postalCode: "1000",
  phoneCountry: "PH",
  contactNumber: "0912 345 6789",
  username: "example.user",
  birthday: "1990-01-01",
  gender: "female",
  accountRole: "talent",
  password: "a long enough password",
};

test("accepts direct Lambda environment configuration and still validates required settings", async () => {
  const env = {
    NODE_ENV: "production",
    REGISTRATION_ENABLED: "true",
    REGISTRATION_SECRET_ARN: "",
    APP_ORIGIN: "https://example.com",
    DATABASE_URL: "postgresql://localhost/test?sslmode=verify-full",
    PAYMONGO_MODE: "test",
    PAYMONGO_SECRET_KEY: "sk_test_placeholder",
    PAYMONGO_WEBHOOK_SECRET: "placeholder",
    EMAIL_VERIFICATION_KEY: Buffer.alloc(32, 1).toString("base64"),
    SMTP_HOST: "localhost",
    SMTP_PORT: "587",
    SMTP_USER: "placeholder",
    SMTP_PASSWORD: "placeholder",
    SMTP_FROM: "sender@example.com",
  };
  const loaded = await loadEnvironment(env);
  assert.doesNotThrow(() => createApp(loaded));
  assert.doesNotThrow(() => createApp({ ...loaded, DATABASE_CA_CERT_BASE64: Buffer.from(rootCertificates[0]).toString("base64") }));
  assert.throws(() => createApp({ ...loaded, PAYMONGO_WEBHOOK_SECRET: "" }), /PAYMONGO_WEBHOOK_SECRET/);
  assert.throws(() => createApp({ ...loaded, EMAIL_VERIFICATION_REQUIRED: "invalid" }), /EMAIL_VERIFICATION_REQUIRED/);
});

test("configures and validates an explicit PostgreSQL schema", () => {
  const options = databaseOptions("postgresql://localhost/test?schema=snapdesk&sslmode=verify-full", "production");
  assert.equal(options.options, "-c search_path=snapdesk");
  assert.equal(new URL(options.connectionString).searchParams.has("schema"), false);
  assert.throws(() => databaseOptions("postgresql://localhost/test?schema=bad%2Cpublic"));
  assert.throws(() => databaseOptions("postgresql://localhost/test?schema=a&schema=b"));
  assert.throws(() => databaseOptions("postgresql://localhost/test?schema=a&options=-c%20search_path%3Dpublic"));
  assert.throws(() => databaseOptions("postgresql://localhost/test?schema=snapdesk", "production"));
  assert.deepEqual(databaseOptions("postgresql://localhost/test"), { connectionString: "postgresql://localhost/test" });
});

test("uses a supplied database CA without disabling certificate or hostname verification", () => {
  const ca = rootCertificates[0];
  const options = databaseOptions("postgresql://localhost/test?schema=snapdesk&sslmode=verify-full", "production", ca);
  const client = new pg.Client(options);
  assert.equal(client.connectionParameters.ssl.ca, ca);
  assert.equal(client.connectionParameters.ssl.rejectUnauthorized, true);
  assert.equal(client.connectionParameters.ssl.checkServerIdentity, undefined);
  assert.equal(options.options, "-c search_path=snapdesk");
  const encoded = Buffer.from(ca).toString("base64");
  const encodedOptions = databaseOptions("postgresql://localhost/test?sslmode=verify-full", "production", undefined, encoded);
  assert.equal(new pg.Client(encodedOptions).connectionParameters.ssl.ca, ca);
  assert.throws(() => databaseOptions("postgresql://localhost/test?sslmode=verify-full", "production", ca, encoded), /Set only one/);
  assert.throws(() => databaseOptions("postgresql://localhost/test?sslmode=verify-full", "production", undefined, "invalid!"), /valid Base64/);
  assert.throws(() => databaseOptions("postgresql://localhost/test?sslmode=verify-full", "production", undefined, Buffer.from("invalid").toString("base64")), /valid PEM/);
  assert.throws(() => databaseOptions("postgresql://localhost/test?sslmode=verify-full&sslrootcert=other", "production", ca), /conflict/);
  assert.throws(() => databaseOptions("postgresql://localhost/test?sslmode=verify-full&sslmode=no-verify", "production", ca), /verify-full/);
  assert.throws(() => databaseOptions("postgresql://localhost/test?sslmode=verify-full", "production", "invalid certificate"));
});

test("validates the age boundary, dates, and required fields", () => {
  const now = new Date("2026-03-01T12:00:00Z");
  assert.ok(validateRegistration({ ...details, birthday: "2008-03-01" }, now));
  assert.equal(validateRegistration({ ...details, birthday: "2008-03-02" }, now), null);
  assert.equal(validateRegistration({ ...details, birthday: "2007-02-29" }, now), null);
  assert.equal(validateRegistration({ ...details, gender: "" }, now), null);
  assert.equal(validateRegistration({ ...details, accountRole: "admin" }, now), null);
  assert.equal(validateRegistration({ ...details, accountRole: undefined }, now), null);
  assert.equal(validateRegistration({ ...details, accountRole: "client" }, now).accountRole, "client");
  assert.equal(validateRegistration({ ...details, username: " " }, now), null);
  assert.equal(validateRegistration({ ...details, email: "attacker@example.com,other@example.com" }, now), null);
});

test("validates structured addresses and international contact numbers", () => {
  const normalized = validateRegistration({ ...details, address: "  123 Example Street  ", city: " Manila ", postalCode: " 1000 " });
  assert.equal(normalized.address, "123 Example Street");
  assert.equal(normalized.city, "Manila");
  assert.equal(normalized.postalCode, "1000");
  assert.equal(normalized.contactNumber, "+639123456789");
  assert.equal(validateRegistration({ ...details, phoneCountry: "US", contactNumber: "(202) 555-0123", postalCode: "" }).contactNumber, "+12025550123");
  assert.equal(validateRegistration({ ...details, contactNumber: "+63 912 345 6789", postalCode: undefined }).contactNumber, "+639123456789");
  assert.equal(validateRegistration({ ...details, address: "  " }), null);
  assert.equal(validateRegistration({ ...details, address: "address\0" }), null);
  assert.equal(validateRegistration({ ...details, address: "a".repeat(501) }), null);
  assert.equal(validateRegistration({ ...details, address: undefined }), null);
  assert.equal(validateRegistration({ ...details, city: " " }), null);
  assert.equal(validateRegistration({ ...details, country: " " }), null);
  assert.equal(validateRegistration({ ...details, postalCode: "a".repeat(33) }), null);
  assert.equal(validateRegistration({ ...details, phoneCountry: "ZZ" }), null);
  assert.equal(validateRegistration({ ...details, contactNumber: "" }), null);
  assert.equal(validateRegistration({ ...details, contactNumber: "123" }), null);
  assert.equal(validateRegistration({ ...details, contactNumber: "+1 202 555 0123" }), null);
  assert.equal(validateRegistration({ ...details, contactNumber: "not a phone number" }), null);
  assert.equal(validateRegistration({ ...details, contactNumber: "1".repeat(21) }), null);
});

test("adds structured fields without changing existing registration records", { skip: process.env.RUN_REGISTRATION_DB_TESTS !== "1" }, async () => {
  const schema = `registration_migration_${randomUUID().replaceAll("-", "")}`;
  const pool = new pg.Pool();
  const client = await pool.connect();
  try {
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET search_path TO ${schema}`);
    await client.query("CREATE TABLE registration_attempts (id uuid PRIMARY KEY, full_name varchar(200) NOT NULL, address varchar(500), contact_number varchar(40))");
    const id = randomUUID();
    await client.query("INSERT INTO registration_attempts (id, full_name, address, contact_number) VALUES ($1, $2, $3, $4)", [id, "Existing Person", "Existing combined address", "+63 912 345 6789"]);
    const migration = await readFile(new URL("../server/registration-schema.sql", import.meta.url), "utf8");
    await client.query(migration);
    await client.query(migration);
    const result = await client.query("SELECT full_name, address, city, country, postal_code, phone_country, contact_number, account_role FROM registration_attempts WHERE id = $1", [id]);
    assert.deepEqual(result.rows[0], { full_name: "Existing Person", address: "Existing combined address", city: null, country: null, postal_code: null, phone_country: null, contact_number: "+63 912 345 6789", account_role: null });
    await assert.rejects(client.query("UPDATE registration_attempts SET account_role = 'admin' WHERE id = $1", [id]), { code: "23514" });
  } finally {
    await client.query("SET search_path TO public");
    await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    client.release();
    await pool.end();
  }
});

test("rejects modified and stale webhook signatures and verification tokens", () => {
  const body = Buffer.from('{"data":{}}');
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", "webhook-key").update(`${timestamp}.`).update(body).digest("hex");
  assert.equal(validPaymongoSignature(body, `t=${timestamp},te=${signature},li=`, "webhook-key", false), true);
  assert.equal(validPaymongoSignature(Buffer.from("{}"), `t=${timestamp},te=${signature},li=`, "webhook-key", false), false);
  assert.equal(validPaymongoSignature(body, `t=${timestamp - 1000},te=${signature},li=`, "webhook-key", false), false);
  const id = randomUUID();
  const nonce = "x".repeat(43);
  const token = verificationToken(id, nonce, "key");
  assert.deepEqual(validVerificationToken(token, "key"), { id, nonce });
  assert.equal(validVerificationToken(`${token.slice(0, -1)}!`, "key"), null);
});

test("paid checkout creates one account, retries email, and gates sign-in on verification", { skip: process.env.RUN_REGISTRATION_DB_TESTS !== "1" }, async () => {
  const schema = `registration_test_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Pool();
  await admin.query(`CREATE SCHEMA ${schema}`);
  const url = new URL("postgresql://localhost/");
  url.pathname = `/${encodeURIComponent(process.env.PGDATABASE || process.env.PGUSER || userInfo().username)}`;
  if (process.env.PGHOST) url.searchParams.set("host", process.env.PGHOST);
  if (process.env.PGPORT) url.searchParams.set("port", process.env.PGPORT);
  url.searchParams.set("schema", schema);
  const pool = new pg.Pool(databaseOptions(url.toString()));
  const config = { origin: "https://snapdesk.test", webhookSecret: "webhook-test-key", verificationKey: "verification-test-key", live: false, requireEmailVerification: true };
  let checkoutCount = 0;
  let mailAttempts = 0;
  const emails = [];
  let server;
  try {
    await pool.query(await readFile(new URL("../server/registration-schema.sql", import.meta.url), "utf8"));
    await pool.query(await readFile(new URL("../server/marketplace-schema.sql", import.meta.url), "utf8"));
    assert.equal((await pool.query("SELECT current_schema()")).rows[0].current_schema, schema);
    const app = express();
    app.use("/api", createRegistrationRouter({
      pool,
      config,
      createCheckout: async () => { checkoutCount++; return { id: "cs_test123", url: "https://checkout.paymongo.com/cs_test123" }; },
      sendMail: async (email, { type, link }) => {
        mailAttempts++;
        if (mailAttempts === 1) throw new Error("simulated mail outage");
        emails.push({ email, type, link });
      },
    }));
    server = await new Promise((resolve) => {
      const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    });
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const post = (path, body, headers = {}) => fetch(`${base}${path}`, {
      method: "POST",
      headers: { origin: config.origin, "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });

    let response = await post("/registration", { ...details, birthday: "2020-01-01" });
    assert.equal(response.status, 400);
    response = await post("/registration", { ...details, address: "" });
    assert.equal(response.status, 400);
    response = await post("/registration", { ...details, contactNumber: "123" });
    assert.equal(response.status, 400);
    assert.equal(checkoutCount, 0);
    response = await post("/registration", details);
    assert.equal(response.status, 201);
    assert.equal((await response.json()).checkoutUrl, "https://checkout.paymongo.com/cs_test123");
    const storedDetails = await pool.query("SELECT address, city, country, postal_code, phone_country, contact_number, account_role FROM registration_attempts WHERE username = $1", [details.username]);
    assert.deepEqual(storedDetails.rows[0], { address: details.address, city: details.city, country: details.country, postal_code: details.postalCode, phone_country: details.phoneCountry, contact_number: "+639123456789", account_role: "talent" });
    const cookie = response.headers.get("set-cookie").split(";")[0];
    response = await post("/registration/checkout", {}, { cookie });
    assert.equal(response.status, 200);
    assert.equal(checkoutCount, 1);
    response = await fetch(`${base}/registration/status`, { headers: { cookie } });
    assert.equal((await response.json()).status, "pending");
    response = await post("/auth/sign-in", { username: details.username, password: details.password }, { origin: "https://other.example" });
    assert.equal(response.status, 403);
    assert.equal(Number((await pool.query("SELECT count(*) FROM accounts")).rows[0].count), 0);

    const attempt = (await pool.query("SELECT id FROM registration_attempts")).rows[0];
    const webhook = (amount = 10000, id = attempt.id, checkoutId = "cs_test123") => ({
      event_type: "send.webhook",
      data: { type: "checkout_session.payment.paid", livemode: false, data: {
        id: checkoutId,
        attributes: { reference_number: id, payments: [{ attributes: { status: "paid", amount, currency: "PHP" } }] },
      } },
    });
    const sendWebhook = (payload, signatureOverride) => {
      const raw = JSON.stringify(payload);
      const timestamp = Math.floor(Date.now() / 1000);
      const signature = createHmac("sha256", config.webhookSecret).update(`${timestamp}.${raw}`).digest("hex");
      return fetch(`${base}/webhooks/paymongo`, {
        method: "POST",
        headers: { "content-type": "application/json", "paymongo-signature": signatureOverride || `t=${timestamp},te=${signature},li=` },
        body: raw,
      });
    };
    response = await sendWebhook(webhook(), "t=1,te=bad");
    assert.equal(response.status, 401);
    response = await sendWebhook(webhook(9999));
    assert.equal(response.status, 400);
    assert.equal(Number((await pool.query("SELECT count(*) FROM accounts")).rows[0].count), 0);

    response = await sendWebhook(webhook());
    assert.equal(response.status, 500);
    assert.equal(Number((await pool.query("SELECT count(*) FROM accounts")).rows[0].count), 1);
    response = await sendWebhook(webhook());
    assert.equal(response.status, 200);
    assert.equal(emails.length, 1);
    response = await sendWebhook(webhook());
    assert.equal(response.status, 200);
    assert.equal(emails.length, 1);
    response = await fetch(`${base}/registration/status`, { headers: { cookie } });
    assert.equal((await response.json()).status, "paid");
    response = await post("/auth/sign-in", { username: details.username, password: details.password });
    assert.equal((await response.json()).status, "verification_required");
    assert.equal(response.headers.get("set-cookie"), null);
    const token = emails[0].link.split("#")[1];
    response = await post("/auth/verify-email", { token });
    assert.equal(response.status, 200);
    response = await post("/auth/sign-in", { username: details.username, password: details.password });
    assert.equal((await response.json()).status, "signed_in");
    const sessionCookie = response.headers.get("set-cookie").split(";")[0];
    response = await fetch(`${base}/auth/session`, { headers: { cookie: sessionCookie } });
    assert.equal((await response.json()).username, details.username);
    response = await post("/auth/forgot-password", { email: details.email });
    assert.equal(response.status, 200);
    const resetToken = emails.find((email) => email.type === "password_reset").link.split("#")[1];
    response = await post("/auth/reset-password", { token: resetToken, password: "a different secure password" });
    assert.equal(response.status, 200);
    response = await post("/auth/reset-password", { token: resetToken, password: "a different secure password" });
    assert.equal(response.status, 400);
    response = await fetch(`${base}/auth/session`, { headers: { cookie: sessionCookie } });
    assert.equal(response.status, 401);
    response = await post("/auth/sign-in", { username: details.username, password: details.password });
    assert.equal(response.status, 401);
    response = await post("/auth/sign-in", { username: details.username, password: "a different secure password" });
    assert.equal((await response.json()).status, "signed_in");
    const newSession = response.headers.get("set-cookie").split(";")[0];
    response = await post("/auth/sign-out", {}, { cookie: newSession });
    assert.equal(response.status, 200);
    response = await fetch(`${base}/auth/session`, { headers: { cookie: newSession } });
    assert.equal(response.status, 401);
    response = await sendWebhook(webhook());
    assert.equal(response.status, 200);
    assert.equal(Number((await pool.query("SELECT count(*) FROM accounts")).rows[0].count), 1);

    const oldToken = randomToken();
    await pool.query(
      `INSERT INTO registration_attempts (id, full_name, email, username, birthday, gender, password_hash, status_token_hash, created_at)
       VALUES ($1, 'Old Attempt', 'old@example.com', 'old-user', '1990-01-01', 'male', 'unused', $2, now() - interval '24 hours')`,
      [randomUUID(), digest(oldToken)]
    );
    response = await post("/registration/checkout", {}, { cookie: `registration=${oldToken}` });
    assert.equal(response.status, 503);
    assert.equal(checkoutCount, 1);

    const unverifiedId = randomUUID();
    await pool.query(
      `INSERT INTO registration_attempts (id, full_name, email, username, birthday, gender, password_hash, status_token_hash, paid_at)
       VALUES ($1, 'Another Person', 'another@example.com', 'another', '1990-01-01', 'male', $2, $3, now())`,
      [unverifiedId, await hashPassword("initial secure password"), digest(randomToken())]
    );
    await pool.query("INSERT INTO accounts (id, verification_nonce, verification_expires_at) VALUES ($1, $2, now() + interval '24 hours')", [unverifiedId, randomToken()]);
    config.requireEmailVerification = false;
    response = await fetch(`${base}/registration/config`);
    assert.equal((await response.json()).verificationRequired, false);
    response = await fetch(`${base}/registration/status`, { headers: { cookie } });
    assert.equal((await response.json()).verificationRequired, false);
    const emailCount = emails.length;
    response = await post("/auth/sign-in", { username: "another", password: "initial secure password" });
    assert.equal((await response.json()).status, "signed_in");
    const unverifiedSession = response.headers.get("set-cookie").split(";")[0];
    response = await fetch(`${base}/auth/session`, { headers: { cookie: unverifiedSession } });
    assert.equal(response.status, 200);
    assert.equal(emails.length, emailCount);
    assert.equal((await pool.query("SELECT email_verified_at FROM accounts WHERE id = $1", [unverifiedId])).rows[0].email_verified_at, null);
    config.requireEmailVerification = true;
    response = await fetch(`${base}/registration/config`);
    assert.equal((await response.json()).verificationRequired, true);
    response = await fetch(`${base}/auth/session`, { headers: { cookie: unverifiedSession } });
    assert.equal(response.status, 401);
    response = await post("/auth/sign-in", { username: "another", password: "initial secure password" });
    assert.equal((await response.json()).status, "verification_required");
    config.requireEmailVerification = false;
    response = await post("/auth/forgot-password", { email: "another@example.com" });
    assert.equal(response.status, 200);
    const unverifiedReset = emails.at(-1).link.split("#")[1];
    response = await post("/auth/reset-password", { token: unverifiedReset, password: "replacement secure password" });
    assert.equal(response.status, 200);
    response = await post("/auth/sign-in", { username: "another", password: "replacement secure password" });
    assert.equal((await response.json()).status, "signed_in");

    const newId = randomUUID();
    await pool.query(
      `INSERT INTO registration_attempts (id, full_name, email, username, birthday, gender, password_hash, status_token_hash, checkout_id)
       VALUES ($1, 'New Person', 'new@example.com', 'new-user', '1990-01-01', 'female', $2, $3, 'cs_test456')`,
      [newId, await hashPassword("initial secure password"), digest(randomToken())]
    );
    response = await post("/auth/sign-in", { username: "new-user", password: "initial secure password" });
    assert.equal((await response.json()).status, "pending");
    const beforeWebhookEmails = emails.length;
    response = await sendWebhook(webhook(9999, newId, "cs_test456"));
    assert.equal(response.status, 400);
    response = await sendWebhook(webhook(10000, newId, "cs_test456"));
    assert.equal(response.status, 200);
    response = await sendWebhook(webhook(10000, newId, "cs_test456"));
    assert.equal(response.status, 200);
    assert.equal(emails.length, beforeWebhookEmails);
    assert.equal((await pool.query("SELECT email_verified_at FROM accounts WHERE id = $1", [newId])).rows[0].email_verified_at, null);
    response = await post("/auth/sign-in", { username: "new-user", password: "initial secure password" });
    assert.equal((await response.json()).status, "signed_in");
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await pool.end();
    await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
  }
});
