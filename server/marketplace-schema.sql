ALTER TABLE accounts ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS freelancer_profiles (
  account_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  headline varchar(120) NOT NULL DEFAULT '',
  bio varchar(5000) NOT NULL DEFAULT '',
  skills text[] NOT NULL DEFAULT '{}',
  portfolio_url varchar(2048) NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE freelancer_profiles ADD COLUMN IF NOT EXISTS is_discoverable boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS job_posts (
  id uuid PRIMARY KEY,
  created_by uuid NOT NULL REFERENCES accounts(id),
  title varchar(160) NOT NULL,
  client_name varchar(160) NOT NULL,
  description varchar(10000) NOT NULL,
  skills text[] NOT NULL DEFAULT '{}',
  location varchar(160) NOT NULL,
  job_type varchar(10) NOT NULL CHECK (job_type IN ('fixed', 'hourly')),
  currency varchar(3) NOT NULL CHECK (currency IN ('PHP', 'USD', 'AUD')),
  budget_min numeric(12,2) NOT NULL CHECK (budget_min >= 0),
  budget_max numeric(12,2) NOT NULL CHECK (budget_max >= budget_min),
  status varchar(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS job_posts_status_created_idx ON job_posts(status, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS job_applications (
  id uuid PRIMARY KEY,
  job_id uuid NOT NULL REFERENCES job_posts(id),
  account_id uuid NOT NULL REFERENCES accounts(id),
  cover_letter varchar(5000) NOT NULL,
  status varchar(15) NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'reviewed', 'shortlisted', 'declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (job_id, account_id)
);
CREATE INDEX IF NOT EXISTS job_applications_account_created_idx ON job_applications(account_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS job_applications_job_created_idx ON job_applications(job_id, created_at DESC, id DESC);
