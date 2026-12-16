# Paid registration

Registration is disabled by default. It requires Node 20 or newer, PostgreSQL,
PayMongo Hosted Checkout with QR Ph enabled, and an SES SMTP sender. No PayMongo
key belongs in the browser or source control. The public key is not needed for
hosted checkout.

## Flow and components

- The homepage shows a dismissible registration prompt to signed-out visitors
  on each visit when registration is enabled. It states the registration fee.
- `/register` renders `RegistrationForm`. Its props are `onSubmit(details)`,
  `submitting`, `error`, and `verificationRequired`; its caller owns requests,
  navigation, and errors. Visitors choose a client or talent account before
  filling in the form and can change that choice before submitting.
- The server stores a registration attempt with a scrypt password hash, then
  creates a PHP 100 checkout (10,000 centavos). A retry returns the same
  checkout, rather than creating another payable session.
- Clients and talent both pay the registration fee and choose one account type.
  Existing accounts and pending registrations without a type choose one on the
  account page after signing in. The choice cannot be changed through the UI.
- Registration collects street address, city, country, optional ZIP/postal
  code, and a phone country and national number. New contact numbers are stored
  in international E.164 format. Existing combined addresses and contact numbers
  remain unchanged; their new structured fields remain null.
- The PayMongo return page is informational; only a verified
  `checkout_session.payment.paid` webhook with a matching session, mode,
  amount, and currency creates the account.
- Email verification is temporarily optional by default. Paid users can sign in
  without verification; their email is not marked verified. Set
  `EMAIL_VERIFICATION_REQUIRED=true` to require verification again. Unverified
  accounts and their existing sessions will then require verification. Links
  expire after 24 hours, and signing in requests another. Password reset remains
  available by email; reset links expire after one hour and invalidate sessions.
  Using a reset link also verifies the address.
- An unpaid user can sign in with their username and password to resume their
  existing checkout. Contact support if those credentials are lost.
- Paid accounts stay signed in for up to seven days unless the session is
  revoked. The navigation shows Account instead of Register and Sign in while
  a valid session exists.
- Talent can browse open jobs, maintain a profile, submit one application per
  job, and track its status. Clients can maintain a profile, publish and close
  their own jobs, and review their applicants. Staff can manage all jobs.
  The Find Work navigation opens the Talent-only job search; each job's
  “See more” link opens its details and application form.
  Hire Talent is available to signed-in clients and lists only talent who opt
  in on their profile. The directory shows their name, headline, bio, skills,
  and portfolio link; email, phone, and address remain private. Talent can
  withdraw from the directory by unchecking the setting and saving their profile.
  An application shares the talent's profile, email, and contact number with
  that job's client and staff, not other clients or the public. Messaging,
  contracts, and project payouts are not included.

Example:

```jsx
<RegistrationForm onSubmit={handleRegistration} submitting={loading} error={error} verificationRequired={verificationRequired} />
```

Server routes are under `/api/registration`, `/api/auth`, `/api/marketplace`, and
`/api/webhooks/paymongo`. JSON mutation requests require the configured origin.
Authentication and registration status use separate HTTP-only cookies.

## Configuration and deployment

The deployment workflow builds a single `linux/amd64` image without Buildx
provenance or SBOM attestations for compatibility with the Lambda function's
`x86_64` architecture and supported image manifests.

1. Apply `server/registration-schema.sql` and `server/marketplace-schema.sql`
   in that order using a migration role against the intended PostgreSQL
   database **before deploying** this version. The latter adds the staff role,
   profiles, jobs, and applications; sign-in sessions require the new columns.
   The scripts can be reapplied without changing existing registration records.
   The application database user needs access to the schema and tables. For a
   schema named `snapdesk`, set `DATABASE_URL` securely to the PostgreSQL URL
   **without** its `schema` query parameter, then run:

   ```sh
   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 --single-transaction \
     -c 'CREATE SCHEMA IF NOT EXISTS snapdesk; SET search_path TO snapdesk;' \
     -f server/registration-schema.sql \
     -f server/marketplace-schema.sql
   ```

   `psql` does not understand the `schema` URL parameter. For the application,
   add `schema=snapdesk` to its server-side `DATABASE_URL`; the server removes
   that parameter and sets the PostgreSQL search path. An explicit schema must
   be a lowercase unquoted identifier and cannot be combined with a URL
   `options` parameter. Without `schema`, the database user's default search
   path is used.
   Grant the application role the necessary access to the new marketplace
   tables if the migration role owns them. Do not grant public access.

   For an existing installation using the `snapdesk` schema, these additional
   columns can also be added in its SQL editor before deploying:

   ```sql
   ALTER TABLE snapdesk.registration_attempts
     ADD COLUMN IF NOT EXISTS city varchar(160),
     ADD COLUMN IF NOT EXISTS country varchar(160),
     ADD COLUMN IF NOT EXISTS postal_code varchar(32),
     ADD COLUMN IF NOT EXISTS phone_country varchar(2);

   ALTER TABLE snapdesk.freelancer_profiles
     ADD COLUMN IF NOT EXISTS is_discoverable boolean NOT NULL DEFAULT false;
   ```

   Staff access is never assigned during registration. After an existing paid
   account has been authenticated and its owner confirmed, a database
   administrator can grant it explicitly (replace the placeholder username):

   ```sql
   UPDATE snapdesk.accounts AS a SET is_admin = true
   FROM snapdesk.registration_attempts AS r
   WHERE a.id = r.id AND r.paid_at IS NOT NULL AND r.username = 'staff-username';
   ```

   Set `is_admin = false` to revoke staff access; the next request checks the
   current database role. Staff authentication currently has no MFA: restrict
   database access, use strong staff credentials, and add MFA before relying on
   this administration interface for sensitive production operations.
2. Configure these server-side fields, either as Lambda environment variables
   or in an AWS Secrets Manager JSON string:

   | Field | Description |
   | --- | --- |
   | `APP_ORIGIN` | Public HTTPS origin, without a trailing slash or path |
   | `DATABASE_URL` | PostgreSQL URL; add `schema=snapdesk` if using that schema, and `sslmode=verify-full` in production |
   | `DATABASE_CA_CERT` | Optional PEM-encoded database CA certificate when the server's certificate is not trusted by Node's default CA store |
   | `DATABASE_CA_CERT_BASE64` | Optional Base64-encoded PEM certificate; use instead of `DATABASE_CA_CERT` |
   | `PAYMONGO_MODE` | `test` or `live` |
   | `PAYMONGO_SECRET_KEY` | Server-side secret matching the selected mode |
   | `PAYMONGO_WEBHOOK_SECRET` | Secret for the configured webhook endpoint |
   | `EMAIL_VERIFICATION_KEY` | At least 32 random bytes, base64 encoded |
   | `EMAIL_VERIFICATION_REQUIRED` | Optional; set to `true` to require email verification before sign-in (default `false`) |
   | `SMTP_HOST`, `SMTP_PORT` | SES outbound SMTP endpoint and `465` or `587` |
   | `SMTP_USER`, `SMTP_PASSWORD` | SES SMTP credentials |
   | `SMTP_FROM` | SES-verified sender address |

   Generate the verification key securely, for example with
   `openssl rand -base64 32`. Rotating it invalidates outstanding verification
   and password-reset links. SMTP and database access must be available from
   the Lambda network. SES sandbox accounts require verified recipients.

   For Supabase's session pooler, download the root certificate from the
   project's Database Settings and set its full PEM contents as
   `DATABASE_CA_CERT`, or encode the entire PEM file as a single Base64 string
   and set `DATABASE_CA_CERT_BASE64` instead. For example, on macOS run
   `base64 < prod-ca-2021.crt | tr -d '\n' | pbcopy` and paste the clipboard
   into the Lambda environment variable. Do not set both variables.
   Keep `sslmode=verify-full` and use the pooler hostname;
   certificate and hostname verification remain enabled. Do not combine this
   setting with other SSL options in `DATABASE_URL`.
3. Choose one configuration method:

   - **Lambda environment variables:** After deploying, open the function's
     Configuration → Environment variables in the AWS Lambda console. Set the
     fields above and `REGISTRATION_ENABLED=true`; remove or leave
     `REGISTRATION_SECRET_ARN` empty. No GitHub variable or Secrets Manager
     secret is needed. Restrict access to the function's configuration.
     CloudFormation deployments can overwrite manual environment changes:
     verify and reapply them after each deployment.
   - **Secrets Manager:** Create a JSON string secret named with a slash, for
     example `snapdesk/registration/prod`, so the existing Lambda IAM policy
     permits access. Set the GitHub Actions variable `REGISTRATION_ENABLED`
     to `true` and secret `REGISTRATION_SECRET_ARN` to its ARN. Lambda loads
     the secret at startup; restart instances after rotating it.

   Leave registration disabled until the checks below are complete. If an ARN
   is configured, Secrets Manager takes precedence over direct environment
   variables.
4. Configure PayMongo's webhook URL as
   `https://<APP_ORIGIN host>/api/webhooks/paymongo`, subscribe to
   `checkout_session.payment.paid`, and use the matching webhook secret.
   The test and live modes must use separate keys, webhooks, and data.

For local development, set `REGISTRATION_ENABLED=true` and the fields above as
server environment variables (without `REGISTRATION_SECRET_ARN`), start the
server on `PORT=8081`, and run `npm start` for the Vite proxy on port 8080.
Set `APP_ORIGIN=http://localhost:8080`. Use an isolated test database and a
test-mode PayMongo key. The server requires HTTPS outside local development.

Run `node --test test/registration.test.mjs test/marketplace.test.mjs` for
tests. To include database integration tests, point standard PostgreSQL
`PGHOST`, `PGPORT`, `PGUSER`, and `PGDATABASE` environment variables at a
disposable test database and set `RUN_REGISTRATION_DB_TESTS=1`. Tests create
and remove their own test schema.

## Before accepting real payments

- Rotate exposed credentials. Verify the complete flow with PayMongo test mode,
  an externally reachable webhook, real SES test delivery, payment cancellation,
  retry, delayed or duplicate webhooks, and email delivery failure.
- Review the registration privacy notice, payment terms, and refund policy
  with the business and its legal advisers before launch; the refund policy
  was not supplied.
- Put trusted edge rate limiting and bot protection in front of the API.
  The database-backed per-identity limits are not a substitute for edge
  protection. Size the database and use a connection pooler for Lambda scale.
- Monitor PayMongo webhook delivery, failed requests, database connectivity,
  SES bounces, and email delivery. When email verification is required, a paid
  webhook returns an error if verification email fails so PayMongo can retry;
  a user can also sign in to resend verification.
  Reconcile failed deliveries and paid sessions against PayMongo.
- Checkout sessions do not automatically expire. Unpaid attempts reserve their
  usernames and email addresses, and remain stored until a safe operational
  retention and expiry procedure is established. Never delete an attempt or
  create a replacement checkout without first confirming the original session
  is expired and not paid or processing. A checkout creation with an unknown
  outcome older than 23 hours requires manual reconciliation; the server
  refuses to retry it after the provider's idempotency window.
- Schedule removal of expired account sessions and rate-limit rows, configure
  backups and recovery, and establish an account/data deletion process.
