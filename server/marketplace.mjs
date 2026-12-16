import express from "express";
import { randomUUID } from "node:crypto";

const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const currencies = ["PHP", "USD", "AUD"];
const jobTypes = ["fixed", "hourly"];
const applicationStatuses = ["submitted", "reviewed", "shortlisted", "declined"];
const pageSize = 20;

function text(value, max, required = true) {
  if (typeof value !== "string") return null;
  const result = value.trim();
  if ((required && !result) || result.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(result)) return null;
  return result;
}

function skillsList(value) {
  if (!Array.isArray(value) || value.length > 10) return null;
  const skills = value.map((item) => text(item, 40));
  if (skills.some((item) => item === null) || new Set(skills.map((item) => item.toLowerCase())).size !== skills.length) return null;
  return skills;
}

function amount(value) {
  if (typeof value !== "string" || !/^\d{1,10}(?:\.\d{1,2})?$/.test(value)) return null;
  return value;
}

function pageNumber(value) {
  if (value === undefined) return 1;
  if (typeof value !== "string" || !/^[1-9]\d{0,3}$/.test(value)) return null;
  return Number(value);
}

function pageResult(rows) {
  return { items: rows.slice(0, pageSize), hasMore: rows.length > pageSize };
}

export function createMarketplaceRouter({ pool, requireSession, allowedOrigin, rateLimit }) {
  const router = express.Router();
  router.use(requireSession);
  router.use(express.json({ limit: "64kb" }));

  const requireAdmin = (req, res, next) => {
    if (!req.account.is_admin) return res.status(403).json({ error: "Staff access required." });
    next();
  };
  const requireRole = (role) => (req, res, next) => {
    if (req.account.account_role !== role) return res.status(403).json({ error: `${role === "client" ? "Client" : "Talent"} account required.` });
    next();
  };
  const requireProfileRole = (req, res, next) => {
    if (!req.account.account_role) return res.status(403).json({ error: "Choose an account type first." });
    next();
  };

  router.get("/talent", requireRole("client"), asyncRoute(async (req, res) => {
    const page = pageNumber(req.query.page);
    const search = req.query.search === undefined ? "" : text(req.query.search, 100, false);
    if (!page || search === null) return res.status(400).json({ error: "Check your search filters." });
    const escapedSearch = search.replace(/[\\%_]/g, "\\$&");
    const result = await pool.query(
      `SELECT r.id, r.full_name, p.headline, p.bio, p.skills
       FROM freelancer_profiles p
       JOIN accounts a ON a.id = p.account_id
       JOIN registration_attempts r ON r.id = a.id
       WHERE r.account_role = 'talent' AND r.paid_at IS NOT NULL AND p.is_discoverable
         AND ($1 = '' OR r.full_name ILIKE '%' || $1 || '%' OR p.headline ILIKE '%' || $1 || '%'
              OR p.bio ILIKE '%' || $1 || '%'
              OR EXISTS (SELECT 1 FROM unnest(p.skills) skill WHERE skill ILIKE '%' || $1 || '%'))
       ORDER BY p.updated_at DESC, p.account_id DESC LIMIT $2 OFFSET $3`,
      [escapedSearch, pageSize + 1, (page - 1) * pageSize]
    );
    res.set("Cache-Control", "private, no-store").json(pageResult(result.rows));
  }));

  router.get("/talent/:id", requireRole("client"), asyncRoute(async (req, res) => {
    if (!uuid.test(req.params.id)) return res.status(404).json({ error: "Profile not found." });
    const result = await pool.query(
      `SELECT r.id, r.full_name, p.headline, p.bio, p.skills, p.portfolio_url
       FROM freelancer_profiles p
       JOIN accounts a ON a.id = p.account_id
       JOIN registration_attempts r ON r.id = a.id
       WHERE r.id = $1 AND r.account_role = 'talent' AND r.paid_at IS NOT NULL AND p.is_discoverable`,
      [req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: "Profile not found or no longer available." });
    res.set("Cache-Control", "private, no-store").json(result.rows[0]);
  }));

  router.get("/jobs", requireRole("talent"), asyncRoute(async (req, res) => {
    const page = pageNumber(req.query.page);
    const search = req.query.search === undefined ? "" : text(req.query.search, 100, false);
    const type = req.query.type === undefined ? "" : req.query.type;
    const currency = req.query.currency === undefined ? "" : req.query.currency;
    const min = req.query.min === undefined || req.query.min === "" ? null : amount(req.query.min);
    const max = req.query.max === undefined || req.query.max === "" ? null : amount(req.query.max);
    if (!page || search === null || (type && !jobTypes.includes(type)) || (currency && !currencies.includes(currency)) ||
        (req.query.min && min === null) || (req.query.max && max === null) ||
        ((min !== null || max !== null) && !currency) || (min !== null && max !== null && Number(min) > Number(max))) {
      return res.status(400).json({ error: "Check your search filters." });
    }
    const escapedSearch = search.replace(/[\\%_]/g, "\\$&");
    const result = await pool.query(
      `SELECT j.id, j.title, j.client_name, j.description, j.skills, j.location, j.job_type, j.currency,
              j.budget_min, j.budget_max, j.created_at,
              EXISTS (SELECT 1 FROM job_applications a WHERE a.job_id = j.id AND a.account_id = $1) AS applied
       FROM job_posts j
       WHERE j.status = 'open'
         AND ($2 = '' OR j.title ILIKE '%' || $2 || '%' OR j.description ILIKE '%' || $2 || '%'
              OR EXISTS (SELECT 1 FROM unnest(j.skills) skill WHERE skill ILIKE '%' || $2 || '%'))
         AND ($3 = '' OR j.job_type = $3) AND ($4 = '' OR j.currency = $4)
         AND ($5::numeric IS NULL OR j.budget_max >= $5::numeric)
         AND ($6::numeric IS NULL OR j.budget_min <= $6::numeric)
       ORDER BY j.created_at DESC, j.id DESC LIMIT $7 OFFSET $8`,
      [req.account.id, escapedSearch, type, currency, min, max, pageSize + 1, (page - 1) * pageSize]
    );
    res.json(pageResult(result.rows));
  }));

  router.get("/jobs/:id", requireRole("talent"), asyncRoute(async (req, res) => {
    if (!uuid.test(req.params.id)) return res.status(404).json({ error: "Job not found." });
    const result = await pool.query(
      `SELECT j.id, j.title, j.client_name, j.description, j.skills, j.location, j.job_type, j.currency,
              j.budget_min, j.budget_max, j.created_at,
              EXISTS (SELECT 1 FROM job_applications a WHERE a.job_id = j.id AND a.account_id = $1) AS applied
       FROM job_posts j WHERE j.id = $2 AND j.status = 'open'`, [req.account.id, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: "Job not found or no longer open." });
    res.json(result.rows[0]);
  }));

  router.get("/profile", requireProfileRole, asyncRoute(async (req, res) => {
    const result = await pool.query(
      `SELECT r.full_name, r.username, r.email, r.contact_number, r.account_role,
              COALESCE(p.headline, '') AS headline, COALESCE(p.bio, '') AS bio,
              COALESCE(p.skills, '{}') AS skills, COALESCE(p.portfolio_url, '') AS portfolio_url,
              COALESCE(p.is_discoverable, false) AS is_discoverable
       FROM registration_attempts r LEFT JOIN freelancer_profiles p ON p.account_id = r.id WHERE r.id = $1`,
      [req.account.id]
    );
    res.json(result.rows[0]);
  }));

  router.post("/profile", allowedOrigin, requireProfileRole, rateLimit("marketplace-profile", 60), asyncRoute(async (req, res) => {
    const headline = text(req.body?.headline, 120, false);
    const bio = text(req.body?.bio, 5000, false);
    const skills = skillsList(req.body?.skills);
    const portfolio = text(req.body?.portfolioUrl, 2048, false);
    const discoverable = req.body?.isDiscoverable;
    let validPortfolio = portfolio === "";
    if (portfolio) {
      try {
        const url = new URL(portfolio);
        validPortfolio = url.protocol === "https:" && !url.username && !url.password;
      } catch {
        validPortfolio = false;
      }
    }
    if (headline === null || bio === null || !skills || portfolio === null || !validPortfolio ||
        (discoverable !== undefined && typeof discoverable !== "boolean") ||
        (req.account.account_role !== "talent" && discoverable === true)) {
      return res.status(400).json({ error: "Check your profile. Use up to 10 unique skills and an HTTPS portfolio link." });
    }
    await pool.query(
      `INSERT INTO freelancer_profiles (account_id, headline, bio, skills, portfolio_url, is_discoverable)
       VALUES ($1, $2, $3, $4, $5, COALESCE($6, false))
       ON CONFLICT (account_id) DO UPDATE SET headline = EXCLUDED.headline, bio = EXCLUDED.bio,
         skills = EXCLUDED.skills, portfolio_url = EXCLUDED.portfolio_url,
         is_discoverable = COALESCE($6, freelancer_profiles.is_discoverable), updated_at = now()`,
      [req.account.id, headline, bio, skills, portfolio, discoverable ?? null]
    );
    res.json({ saved: true });
  }));

  router.post("/jobs/:id/applications", allowedOrigin, requireRole("talent"), rateLimit("marketplace-apply", 30), asyncRoute(async (req, res) => {
    const coverLetter = text(req.body?.coverLetter, 5000);
    if (!uuid.test(req.params.id) || !coverLetter) return res.status(400).json({ error: "Enter a cover letter for a valid job." });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const job = await client.query("SELECT status FROM job_posts WHERE id = $1 FOR UPDATE", [req.params.id]);
      if (!job.rows.length || job.rows[0].status !== "open") {
        await client.query("ROLLBACK");
        return res.status(409).json({ error: "This job is no longer open." });
      }
      const result = await client.query(
        `INSERT INTO job_applications (id, job_id, account_id, cover_letter) VALUES ($1, $2, $3, $4)
         ON CONFLICT (job_id, account_id) DO NOTHING RETURNING id`,
        [randomUUID(), req.params.id, req.account.id, coverLetter]
      );
      if (!result.rows.length) {
        await client.query("ROLLBACK");
        return res.status(409).json({ error: "You have already applied for this job." });
      }
      await client.query("COMMIT");
      res.status(201).json({ submitted: true });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }));

  router.get("/applications", requireRole("talent"), asyncRoute(async (req, res) => {
    const page = pageNumber(req.query.page);
    if (!page) return res.status(400).json({ error: "Invalid page." });
    const result = await pool.query(
      `SELECT a.id, a.cover_letter, a.status, a.created_at, a.updated_at, j.title, j.client_name,
              j.id AS job_id, j.status AS job_status
       FROM job_applications a JOIN job_posts j ON j.id = a.job_id WHERE a.account_id = $1
       ORDER BY a.created_at DESC, a.id DESC LIMIT $2 OFFSET $3`,
      [req.account.id, pageSize + 1, (page - 1) * pageSize]
    );
    res.json(pageResult(result.rows));
  }));

  router.use("/admin", requireAdmin);
  router.use("/client", requireRole("client"));

  router.get(["/admin/jobs", "/client/jobs"], asyncRoute(async (req, res) => {
    const page = pageNumber(req.query.page);
    if (!page) return res.status(400).json({ error: "Invalid page." });
    const result = await pool.query(
      `SELECT j.id, j.title, j.client_name, j.status, j.created_at,
              (SELECT count(*)::int FROM job_applications a WHERE a.job_id = j.id) AS application_count
       FROM job_posts j WHERE ($1::uuid IS NULL OR j.created_by = $1)
       ORDER BY j.created_at DESC, j.id DESC LIMIT $2 OFFSET $3`,
      [req.path.startsWith("/client/") ? req.account.id : null, pageSize + 1, (page - 1) * pageSize]
    );
    res.json(pageResult(result.rows));
  }));

  router.post(["/admin/jobs", "/client/jobs"], allowedOrigin, rateLimit("marketplace-create-job", 30), asyncRoute(async (req, res) => {
    const title = text(req.body?.title, 160);
    const clientName = text(req.body?.clientName, 160);
    const description = text(req.body?.description, 10000);
    const location = text(req.body?.location, 160);
    const skills = skillsList(req.body?.skills);
    const { jobType, currency } = req.body || {};
    const min = amount(req.body?.budgetMin);
    const max = amount(req.body?.budgetMax);
    if (!title || !clientName || !description || !location || !skills || !jobTypes.includes(jobType) ||
        !currencies.includes(currency) || min === null || max === null || Number(min) > Number(max)) {
      return res.status(400).json({ error: "Check the job details, skills and budget range." });
    }
    const id = randomUUID();
    await pool.query(
      `INSERT INTO job_posts (id, created_by, title, client_name, description, skills, location, job_type, currency, budget_min, budget_max)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [id, req.account.id, title, clientName, description, skills, location, jobType, currency, min, max]
    );
    res.status(201).json({ id });
  }));

  router.post(["/admin/jobs/:id/close", "/client/jobs/:id/close"], allowedOrigin, rateLimit("marketplace-close-job", 60), asyncRoute(async (req, res) => {
    if (!uuid.test(req.params.id)) return res.status(404).json({ error: "Job not found." });
    const result = await pool.query("UPDATE job_posts SET status = 'closed' WHERE id = $1 AND ($2::uuid IS NULL OR created_by = $2) RETURNING id", [req.params.id, req.path.startsWith("/client/") ? req.account.id : null]);
    if (!result.rows.length) return res.status(404).json({ error: "Job not found." });
    res.json({ closed: true });
  }));

  router.get(["/admin/jobs/:id/applications", "/client/jobs/:id/applications"], asyncRoute(async (req, res) => {
    const page = pageNumber(req.query.page);
    if (!uuid.test(req.params.id)) return res.status(404).json({ error: "Job not found." });
    if (!page) return res.status(400).json({ error: "Invalid page." });
    const job = await pool.query("SELECT title FROM job_posts WHERE id = $1 AND ($2::uuid IS NULL OR created_by = $2)", [req.params.id, req.path.startsWith("/client/") ? req.account.id : null]);
    if (!job.rows.length) return res.status(404).json({ error: "Job not found." });
    const result = await pool.query(
      `SELECT a.id, a.cover_letter, a.status, a.created_at, r.full_name, r.email, r.contact_number,
              COALESCE(p.headline, '') AS headline, COALESCE(p.bio, '') AS bio,
              COALESCE(p.skills, '{}') AS skills, COALESCE(p.portfolio_url, '') AS portfolio_url
       FROM job_applications a JOIN registration_attempts r ON r.id = a.account_id
       LEFT JOIN freelancer_profiles p ON p.account_id = a.account_id
       WHERE a.job_id = $1 ORDER BY a.created_at DESC, a.id DESC LIMIT $2 OFFSET $3`,
      [req.params.id, pageSize + 1, (page - 1) * pageSize]
    );
    res.json({ jobTitle: job.rows[0].title, ...pageResult(result.rows) });
  }));

  router.post(["/admin/applications/:id/status", "/client/applications/:id/status"], allowedOrigin, rateLimit("marketplace-review", 120), asyncRoute(async (req, res) => {
    if (!uuid.test(req.params.id)) return res.status(404).json({ error: "Application not found." });
    if (!applicationStatuses.includes(req.body?.status)) return res.status(400).json({ error: "Invalid application status." });
    const result = await pool.query(
      `UPDATE job_applications a SET status = $1, updated_at = now()
       FROM job_posts j WHERE a.id = $2 AND j.id = a.job_id AND ($3::uuid IS NULL OR j.created_by = $3) RETURNING a.id`,
      [req.body.status, req.params.id, req.path.startsWith("/client/") ? req.account.id : null]
    );
    if (!result.rows.length) return res.status(404).json({ error: "Application not found." });
    res.json({ updated: true });
  }));

  return router;
}
