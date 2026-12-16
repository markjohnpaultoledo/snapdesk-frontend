import express from "express";
import { randomUUID } from "node:crypto";
import { digest, hashPassword, randomToken, resetSigningKey, validPaymongoSignature, validVerificationToken, validateRegistration, verificationToken, verifyPassword } from "./registration-security.mjs";
import { createMarketplaceRouter } from "./marketplace.mjs";

const AMOUNT = 10000;
const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function cookieValue(req, name) {
  const entry = (req.headers.cookie || "").split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  const value = entry?.slice(name.length + 1);
  return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}

function cookieOptions(config, maxAge) {
  return { httpOnly: true, secure: config.origin.startsWith("https:"), sameSite: "lax", path: "/api", maxAge };
}

export function createRegistrationRouter({ pool, config, sendMail, createCheckout }) {
  const router = express.Router();
  const cookie = (res, name, value, maxAge) => res.cookie(name, value, cookieOptions(config, maxAge));
  const allowedOrigin = (req, res, next) => {
    if (req.get("origin") !== config.origin) return res.status(403).json({ error: "Request origin not allowed." });
    next();
  };
  const rateLimit = (kind, limit) => asyncRoute(async (req, res, next) => {
    const identity = req.account?.id || (typeof req.body?.username === "string" ? req.body.username.trim().toLowerCase().slice(0, 64)
      : typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase().slice(0, 254)
        : typeof req.body?.token === "string" ? req.body.token.slice(0, 36)
        : cookieValue(req, "registration") || req.ip);
    const key = digest(`${kind}:${identity}`);
    const result = await pool.query(
      `INSERT INTO registration_rate_limits (key) VALUES ($1)
       ON CONFLICT (key) DO UPDATE SET
         attempts = CASE WHEN registration_rate_limits.window_start < now() - interval '15 minutes' THEN 1 ELSE registration_rate_limits.attempts + 1 END,
         window_start = CASE WHEN registration_rate_limits.window_start < now() - interval '15 minutes' THEN now() ELSE registration_rate_limits.window_start END
       RETURNING attempts`, [key]
    );
    if (result.rows[0].attempts > limit) return res.status(429).json({ error: "Too many attempts. Please try again later." });
    next();
  });

  async function getAttempt(req) {
    const token = cookieValue(req, "registration");
    if (!token) return null;
    const result = await pool.query("SELECT * FROM registration_attempts WHERE status_token_hash = $1", [digest(token)]);
    return result.rows[0] || null;
  }

  async function ensureCheckout(id) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query("SELECT * FROM registration_attempts WHERE id = $1 FOR UPDATE", [id]);
      const attempt = rows[0];
      if (!attempt) throw new Error("Registration attempt not found");
      if (attempt.paid_at) {
        await client.query("COMMIT");
        return null;
      }
      if (attempt.checkout_url) {
        await client.query("COMMIT");
        return attempt.checkout_url;
      }
      if (Date.now() - new Date(attempt.created_at).getTime() > 23 * 60 * 60 * 1000) {
        const error = new Error("Checkout requires manual reconciliation");
        error.code = "CHECKOUT_RECONCILIATION_REQUIRED";
        throw error;
      }
      const session = await createCheckout(attempt.id);
      const url = new URL(session.url);
      if (url.protocol !== "https:" || url.hostname !== "checkout.paymongo.com" || !/^cs_[A-Za-z0-9]+$/.test(session.id)) {
        throw new Error("Invalid PayMongo checkout response");
      }
      await client.query("UPDATE registration_attempts SET checkout_id = $1, checkout_url = $2 WHERE id = $3", [session.id, url.href, id]);
      await client.query("COMMIT");
      return url.href;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async function sendVerification(id, resend = false) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(
        `SELECT a.*, r.email FROM accounts a JOIN registration_attempts r ON r.id = a.id
         WHERE a.id = $1 FOR UPDATE OF a`, [id]
      );
      const account = rows[0];
      if (!account || account.email_verified_at ||
          (account.verification_sent_at && (!resend || Date.now() - new Date(account.verification_sent_at).getTime() < 60000))) {
        await client.query("COMMIT");
        return;
      }
      const expired = new Date(account.verification_expires_at).getTime() <= Date.now();
      const nonce = expired ? randomToken() : account.verification_nonce;
      const token = verificationToken(id, nonce, config.verificationKey);
      await sendMail(account.email, { type: "verification", link: `${config.origin}/verify-email#${token}` });
      await client.query(
        `UPDATE accounts SET verification_nonce = $2,
         verification_expires_at = CASE WHEN $3 THEN now() + interval '24 hours' ELSE verification_expires_at END,
         verification_sent_at = now() WHERE id = $1`, [id, nonce, expired]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  router.post("/webhooks/paymongo", express.raw({ type: "application/json", limit: "256kb" }), asyncRoute(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !validPaymongoSignature(req.body, req.get("paymongo-signature"), config.webhookSecret, config.live)) {
      return res.status(401).json({ error: "Invalid webhook signature." });
    }
    let payload;
    try {
      payload = JSON.parse(req.body.toString("utf8"));
    } catch {
      return res.status(400).json({ error: "Invalid webhook payload." });
    }
    const event = payload?.data?.attributes?.type ? payload.data.attributes : payload?.data;
    if (event?.type !== "checkout_session.payment.paid") return res.json({ received: true });
    const session = event.data;
    const id = session?.attributes?.reference_number;
    const paid = session?.attributes?.payments?.filter((payment) => payment.attributes?.status === "paid") || [];
    if (event.livemode !== config.live || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id || "") ||
        !/^cs_[A-Za-z0-9]+$/.test(session?.id || "") || paid.length !== 1 ||
        paid[0].attributes.amount !== AMOUNT || paid[0].attributes.currency !== "PHP") {
      return res.status(400).json({ error: "Invalid payment details." });
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query("SELECT checkout_id, paid_at FROM registration_attempts WHERE id = $1 FOR UPDATE", [id]);
      if (!result.rows.length || (result.rows[0].checkout_id && result.rows[0].checkout_id !== session.id)) {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: "Unrecognized checkout." });
      }
      await client.query("UPDATE registration_attempts SET paid_at = COALESCE(paid_at, now()), checkout_id = COALESCE(checkout_id, $2) WHERE id = $1", [id, session.id]);
      await client.query(
        `INSERT INTO accounts (id, verification_nonce, verification_expires_at)
         VALUES ($1, $2, now() + interval '24 hours') ON CONFLICT (id) DO NOTHING`, [id, randomToken()]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    if (config.requireEmailVerification) await sendVerification(id);
    res.json({ received: true });
  }));

  const requireSession = asyncRoute(async (req, res, next) => {
    const token = cookieValue(req, "session");
    if (!token) return res.status(401).json({ error: "Not signed in." });
    const result = await pool.query(
      `SELECT a.id, a.is_admin, r.full_name, r.username, r.account_role FROM account_sessions s
       JOIN accounts a ON a.id = s.account_id JOIN registration_attempts r ON r.id = a.id
       WHERE s.token_hash = $1 AND s.expires_at > now()
         AND (NOT $2::boolean OR a.email_verified_at IS NOT NULL)`, [digest(token), config.requireEmailVerification]
    );
    if (!result.rows.length) return res.status(401).json({ error: "Not signed in." });
    req.account = result.rows[0];
    next();
  });
  router.use("/marketplace", createMarketplaceRouter({ pool, requireSession, allowedOrigin, rateLimit }));
  router.use(express.json({ limit: "16kb" }));
  router.get("/registration/config", (req, res) => res.json({ enabled: true, verificationRequired: config.requireEmailVerification }));

  router.post("/registration", allowedOrigin, rateLimit("register", 20), asyncRoute(async (req, res) => {
    const data = validateRegistration(req.body);
    if (!data) return res.status(400).json({ error: "Please check your details, including your address and contact number. You must be 18 or older, and your username must use 3–64 letters, numbers, dots, underscores or hyphens." });
    const id = randomUUID();
    const token = randomToken();
    const passwordHash = await hashPassword(data.password);
    try {
      await pool.query(
        `INSERT INTO registration_attempts (id, full_name, email, address, city, country, postal_code, phone_country, contact_number, username, birthday, gender, password_hash, status_token_hash, account_role)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [id, data.fullName, data.email, data.address, data.city, data.country, data.postalCode || null, data.phoneCountry, data.contactNumber, data.username, data.birthday, data.gender, passwordHash, digest(token), data.accountRole]
      );
    } catch (error) {
      if (error.code === "23505") return res.status(409).json({ error: "Registration could not be started. If you already registered, sign in to continue." });
      throw error;
    }
    cookie(res, "registration", token, 30 * 24 * 60 * 60 * 1000);
    const checkoutUrl = await ensureCheckout(id);
    res.status(201).json({ checkoutUrl });
  }));

  router.get("/registration/status", asyncRoute(async (req, res) => {
    const attempt = await getAttempt(req);
    res.set("Cache-Control", "no-store");
    if (!attempt) return res.status(404).json({ error: "Registration not found. Sign in to continue." });
    res.json({ status: attempt.paid_at ? "paid" : "pending", verificationRequired: config.requireEmailVerification });
  }));

  router.post("/registration/checkout", allowedOrigin, rateLimit("checkout", 30), asyncRoute(async (req, res) => {
    const attempt = await getAttempt(req);
    if (!attempt) return res.status(404).json({ error: "Registration not found. Sign in to continue." });
    const checkoutUrl = await ensureCheckout(attempt.id);
    res.json({ checkoutUrl, status: checkoutUrl ? "pending" : "paid", verificationRequired: config.requireEmailVerification });
  }));

  router.post("/auth/verify-email", allowedOrigin, rateLimit("verify", 30), asyncRoute(async (req, res) => {
    const parsed = validVerificationToken(req.body?.token, config.verificationKey);
    if (!parsed) return res.status(400).json({ error: "This verification link is invalid or expired." });
    const result = await pool.query(
      `UPDATE accounts SET email_verified_at = COALESCE(email_verified_at, now())
       WHERE id = $1 AND verification_nonce = $2 AND (email_verified_at IS NOT NULL OR verification_expires_at > now())
       RETURNING id`, [parsed.id, parsed.nonce]
    );
    if (!result.rows.length) return res.status(400).json({ error: "This verification link is invalid or expired. Sign in to request another." });
    res.json({ verified: true });
  }));

  router.post("/auth/forgot-password", allowedOrigin, rateLimit("forgot-password", 10), asyncRoute(async (req, res) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase().slice(0, 254) : "";
    const nonce = randomToken();
    const result = await pool.query(
      `UPDATE accounts SET password_reset_nonce = $2, password_reset_expires_at = now() + interval '1 hour'
       WHERE id = (SELECT id FROM registration_attempts WHERE email = $1)
       RETURNING id`, [email, nonce]
    );
    if (result.rows.length) {
      const token = verificationToken(result.rows[0].id, nonce, resetSigningKey(config.verificationKey));
      await sendMail(email, { type: "password_reset", link: `${config.origin}/reset-password#${token}` });
    }
    res.json({ requested: true });
  }));

  router.post("/auth/reset-password", allowedOrigin, rateLimit("reset-password", 30), asyncRoute(async (req, res) => {
    const parsed = validVerificationToken(req.body?.token, resetSigningKey(config.verificationKey));
    const password = req.body?.password;
    if (!parsed || typeof password !== "string" || password.length < 12 || password.length > 128) {
      return res.status(400).json({ error: "This link is invalid or expired, or the password is invalid." });
    }
    const passwordHash = await hashPassword(password);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query(
        `UPDATE accounts SET password_reset_nonce = NULL, password_reset_expires_at = NULL,
         email_verified_at = COALESCE(email_verified_at, now())
         WHERE id = $1 AND password_reset_nonce = $2 AND password_reset_expires_at > now()
         RETURNING id`, [parsed.id, parsed.nonce]
      );
      if (!result.rows.length) {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: "This reset link is invalid or expired. Request another." });
      }
      await client.query("UPDATE registration_attempts SET password_hash = $1 WHERE id = $2", [passwordHash, parsed.id]);
      await client.query("DELETE FROM account_sessions WHERE account_id = $1", [parsed.id]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    res.json({ reset: true });
  }));

  router.post("/auth/sign-in", allowedOrigin, rateLimit("signin", 30), asyncRoute(async (req, res) => {
    const username = typeof req.body?.username === "string" ? req.body.username.trim().toLowerCase() : "";
    const password = typeof req.body?.password === "string" && req.body.password.length <= 128 ? req.body.password : "";
    const result = await pool.query(
      `SELECT r.*, a.id AS account_id, a.email_verified_at
       FROM registration_attempts r LEFT JOIN accounts a ON a.id = r.id WHERE r.username = $1`, [username]
    );
    const attempt = result.rows[0];
    if (!await verifyPassword(password, attempt?.password_hash) || !attempt) return res.status(401).json({ error: "Invalid username or password." });
    if (!attempt.account_id) {
      const token = randomToken();
      await pool.query("UPDATE registration_attempts SET status_token_hash = $1 WHERE id = $2", [digest(token), attempt.id]);
      cookie(res, "registration", token, 30 * 24 * 60 * 60 * 1000);
      return res.json({ status: "pending" });
    }
    if (config.requireEmailVerification && !attempt.email_verified_at) {
      await sendVerification(attempt.id, true);
      return res.json({ status: "verification_required" });
    }
    const token = randomToken();
    await pool.query("INSERT INTO account_sessions (token_hash, account_id, expires_at) VALUES ($1, $2, now() + interval '7 days')", [digest(token), attempt.id]);
    cookie(res, "session", token, 7 * 24 * 60 * 60 * 1000);
    res.json({ status: "signed_in" });
  }));

  router.get("/auth/session", requireSession, (req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({ fullName: req.account.full_name, username: req.account.username, isAdmin: req.account.is_admin, accountRole: req.account.account_role });
  });

  router.post("/auth/role", allowedOrigin, requireSession, rateLimit("account-role", 10), asyncRoute(async (req, res) => {
    if (!["client", "talent"].includes(req.body?.accountRole)) return res.status(400).json({ error: "Choose client or talent." });
    const result = await pool.query(
      "UPDATE registration_attempts SET account_role = $1 WHERE id = $2 AND account_role IS NULL RETURNING account_role",
      [req.body.accountRole, req.account.id]
    );
    if (!result.rows.length) return res.status(409).json({ error: "Your account type has already been selected." });
    res.json({ accountRole: result.rows[0].account_role });
  }));

  router.post("/auth/sign-out", allowedOrigin, asyncRoute(async (req, res) => {
    const token = cookieValue(req, "session");
    if (token) await pool.query("DELETE FROM account_sessions WHERE token_hash = $1", [digest(token)]);
    res.clearCookie("session", cookieOptions(config));
    res.json({ signedOut: true });
  }));

  router.use((error, req, res, next) => {
    console.error("Registration request failed:", error.code || error.name, error.stack?.split("\n").slice(1).join("\n"));
    if (res.headersSent) return next(error);
    if (error.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid request." });
    if (error.type === "entity.too.large") return res.status(413).json({ error: "Request is too large." });
    if (error.code === "CHECKOUT_RECONCILIATION_REQUIRED") {
      return res.status(503).json({ error: "We could not confirm your checkout. Please contact support before trying again." });
    }
    res.status(500).json({ error: "Something went wrong. Please try again or contact support." });
  });
  return router;
}
