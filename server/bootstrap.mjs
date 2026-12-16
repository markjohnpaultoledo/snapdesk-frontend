import express from "express";
import pg from "pg";
import nodemailer from "nodemailer";
import sirv from "sirv";
import { X509Certificate } from "node:crypto";
import { createSecureContext } from "node:tls";
import { createRegistrationRouter } from "./registration.mjs";

function required(env, name) {
  if (!env[name]) throw new Error(`Missing required environment variable: ${name}`);
  return env[name];
}

export function databaseOptions(connectionString, nodeEnv, caCert, caCertBase64) {
  if (caCert && caCertBase64) throw new Error("Set only one of DATABASE_CA_CERT and DATABASE_CA_CERT_BASE64");
  if (caCertBase64) {
    const decoded = Buffer.from(caCertBase64, "base64");
    if (decoded.toString("base64") !== caCertBase64) {
      throw new Error("DATABASE_CA_CERT_BASE64 must be valid Base64");
    }
    caCert = decoded.toString("utf8");
  }
  const url = new URL(connectionString);
  if (nodeEnv === "production" && url.searchParams.get("sslmode") !== "verify-full") {
    throw new Error("DATABASE_URL must use sslmode=verify-full in production");
  }
  const options = {};
  if (caCert) {
    if (["ssl", "sslcert", "sslkey", "sslrootcert", "uselibpqcompat"].some((key) => url.searchParams.has(key))) {
      throw new Error("DATABASE_URL SSL options conflict with DATABASE_CA_CERT");
    }
    if (url.searchParams.getAll("sslmode").some((mode) => mode !== "verify-full")) {
      throw new Error("DATABASE_CA_CERT requires sslmode=verify-full");
    }
    try {
      new X509Certificate(caCert);
      createSecureContext({ ca: caCert });
    } catch (error) {
      throw new Error("The database CA must contain a valid PEM certificate", { cause: error });
    }
    url.searchParams.delete("sslmode");
    options.ssl = { ca: caCert, rejectUnauthorized: true };
  }
  const schemas = url.searchParams.getAll("schema");
  if (schemas.length === 0) {
    return caCert ? { connectionString: url.toString(), ...options } : { connectionString };
  }
  if (schemas.length !== 1 || !/^[a-z_][a-z0-9_]{0,62}$/.test(schemas[0])) {
    throw new Error("DATABASE_URL schema must be a lowercase PostgreSQL identifier");
  }
  if (url.searchParams.has("options")) {
    throw new Error("DATABASE_URL cannot specify both schema and options");
  }
  url.searchParams.delete("schema");
  return { connectionString: url.toString(), options: `-c search_path=${schemas[0]}`, ...options };
}

export function createApp(env = process.env) {
  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    if (/^\/(register|registration|sign-in|verify-email|forgot-password|reset-password|account|jobs|profile|applications|admin|client)(\/|$)/.test(req.path)) {
      res.set({
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
      });
    }
    next();
  });
  app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  if (env.REGISTRATION_ENABLED === "true") {
    if (env.EMAIL_VERIFICATION_REQUIRED && !["true", "false"].includes(env.EMAIL_VERIFICATION_REQUIRED)) {
      throw new Error("EMAIL_VERIFICATION_REQUIRED must be true or false");
    }
    const origin = new URL(required(env, "APP_ORIGIN"));
    if (origin.origin !== env.APP_ORIGIN || (origin.protocol !== "https:" && !(env.NODE_ENV !== "production" && origin.hostname === "localhost" && origin.protocol === "http:"))) {
      throw new Error("APP_ORIGIN must be an HTTPS origin without a path");
    }
    const mode = required(env, "PAYMONGO_MODE");
    if (!["test", "live"].includes(mode)) throw new Error("PAYMONGO_MODE must be test or live");
    const apiKey = required(env, "PAYMONGO_SECRET_KEY");
    if (!apiKey.startsWith(`sk_${mode}_`)) throw new Error("PayMongo secret key does not match PAYMONGO_MODE");
    const verificationKey = required(env, "EMAIL_VERIFICATION_KEY");
    if (Buffer.from(verificationKey, "base64").length < 32) throw new Error("EMAIL_VERIFICATION_KEY must contain at least 32 random bytes, base64 encoded");
    const smtpPort = Number(required(env, "SMTP_PORT"));
    if (!Number.isInteger(smtpPort) || ![465, 587].includes(smtpPort)) throw new Error("SMTP_PORT must be 465 or 587");
    const config = {
      origin: origin.origin,
      live: mode === "live",
      verificationKey,
      requireEmailVerification: env.EMAIL_VERIFICATION_REQUIRED === "true",
      webhookSecret: required(env, "PAYMONGO_WEBHOOK_SECRET"),
    };
    const pool = new pg.Pool({ ...databaseOptions(required(env, "DATABASE_URL"), env.NODE_ENV, env.DATABASE_CA_CERT, env.DATABASE_CA_CERT_BASE64), max: 5, idleTimeoutMillis: 10000 });
    pool.on("error", (error) => console.error("Registration database pool error:", error.code || error.name));
    const from = required(env, "SMTP_FROM");
    const transport = nodemailer.createTransport({
      host: required(env, "SMTP_HOST"),
      port: smtpPort,
      secure: smtpPort === 465,
      requireTLS: true,
      auth: { user: required(env, "SMTP_USER"), pass: required(env, "SMTP_PASSWORD") },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
    const sendMail = async (email, { type, link }) => {
      await transport.sendMail({
        from,
        to: { address: email },
        subject: type === "verification" ? "Verify your SnapDesk email" : "Reset your SnapDesk password",
        text: type === "verification"
          ? `Thank you for registering with SnapDesk. Verify your email within 24 hours: ${link}\n\nIf you did not register, you can ignore this message.`
          : `Reset your SnapDesk password within one hour: ${link}\n\nIf you did not request this, you can ignore this message.`,
      });
    };
    const createCheckout = async (id) => {
      const response = await fetch("https://api.paymongo.com/v2/checkout_sessions", {
        method: "POST",
        signal: AbortSignal.timeout(15000),
        headers: {
          Authorization: `Basic ${Buffer.from(`${apiKey}:`).toString("base64")}`,
          "Content-Type": "application/json",
          "Idempotency-Key": id,
        },
        body: JSON.stringify({ data: { attributes: {
          line_items: [{ name: "SnapDesk registration fee", amount: 10000, currency: "PHP", quantity: 1 }],
          payment_method_types: ["qrph"],
          success_url: `${config.origin}/registration/payment-return`,
          cancel_url: `${config.origin}/registration/payment-return`,
          reference_number: id,
          send_email_receipt: true,
        } } }),
      });
      if (!response.ok) {
        console.error("PayMongo checkout failed with status", response.status);
        throw new Error("Unable to create PayMongo checkout");
      }
      const body = await response.json();
      return { id: body.data?.id, url: body.data?.attributes?.checkout_url };
    };
    app.use("/api", createRegistrationRouter({ pool, config, sendMail, createCheckout }));
  } else {
    app.get("/api/registration/config", (req, res) => res.json({ enabled: false }));
  }
  app.use("/api", (req, res) => res.status(503).json({ error: "Registration is currently unavailable." }));
  app.use(sirv("build", { single: true, dev: false }));
  return app;
}
