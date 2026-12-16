CREATE TABLE IF NOT EXISTS registration_attempts (
  id uuid PRIMARY KEY,
  full_name varchar(200) NOT NULL,
  email varchar(254) NOT NULL UNIQUE,
  address varchar(500),
  contact_number varchar(40),
  username varchar(64) NOT NULL UNIQUE,
  birthday date NOT NULL,
  gender varchar(10) NOT NULL CHECK (gender IN ('male', 'female')),
  password_hash text NOT NULL,
  status_token_hash text NOT NULL,
  checkout_id text UNIQUE,
  checkout_url text,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE registration_attempts ADD COLUMN IF NOT EXISTS address varchar(500);
ALTER TABLE registration_attempts ADD COLUMN IF NOT EXISTS contact_number varchar(40);
ALTER TABLE registration_attempts ADD COLUMN IF NOT EXISTS account_role varchar(10) CHECK (account_role IN ('client', 'talent'));
ALTER TABLE registration_attempts ADD COLUMN IF NOT EXISTS city varchar(160);
ALTER TABLE registration_attempts ADD COLUMN IF NOT EXISTS country varchar(160);
ALTER TABLE registration_attempts ADD COLUMN IF NOT EXISTS postal_code varchar(32);
ALTER TABLE registration_attempts ADD COLUMN IF NOT EXISTS phone_country varchar(2);

CREATE TABLE IF NOT EXISTS accounts (
  id uuid PRIMARY KEY REFERENCES registration_attempts(id),
  verification_nonce text NOT NULL,
  verification_expires_at timestamptz NOT NULL,
  email_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS password_reset_nonce text;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS password_reset_expires_at timestamptz;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS verification_sent_at timestamptz;

CREATE TABLE IF NOT EXISTS account_sessions (
  token_hash text PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS account_sessions_expiry_idx ON account_sessions(expires_at);

CREATE TABLE IF NOT EXISTS registration_rate_limits (
  key text PRIMARY KEY,
  window_start timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 1
);
