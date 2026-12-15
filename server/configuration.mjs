const secretFields = [
  "APP_ORIGIN",
  "DATABASE_URL",
  "PAYMONGO_MODE",
  "PAYMONGO_SECRET_KEY",
  "PAYMONGO_WEBHOOK_SECRET",
  "EMAIL_VERIFICATION_KEY",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USER",
  "SMTP_PASSWORD",
  "SMTP_FROM",
];

export async function loadEnvironment(env) {
  if (env.REGISTRATION_ENABLED !== "true") return env;
  if (!env.REGISTRATION_SECRET_ARN) return env;
  const { SecretsManagerClient, GetSecretValueCommand } = await import("@aws-sdk/client-secrets-manager");
  const client = new SecretsManagerClient({});
  let secret;
  try {
    const result = await client.send(new GetSecretValueCommand({ SecretId: env.REGISTRATION_SECRET_ARN }));
    secret = JSON.parse(result.SecretString);
  } catch {
    throw new Error("Could not load registration configuration from Secrets Manager");
  } finally {
    client.destroy();
  }
  if (!secret || typeof secret !== "object" || Array.isArray(secret)) throw new Error("Invalid registration configuration");
  const values = {};
  for (const field of secretFields) {
    if (typeof secret[field] !== "string" || !secret[field]) throw new Error(`Missing registration configuration: ${field}`);
    values[field] = secret[field];
  }
  for (const field of ["DATABASE_CA_CERT", "DATABASE_CA_CERT_BASE64"]) {
    if (Object.hasOwn(secret, field)) {
      if (typeof secret[field] !== "string" || !secret[field]) throw new Error(`Invalid registration configuration: ${field}`);
      values[field] = secret[field];
    }
  }
  return { ...env, ...values };
}
