-- 365 FITNESS — PostgreSQL (Supabase) schema
-- Safe to re-run: drops and recreates the application tables.
-- Run with `npm run db:init` or paste this file into the Supabase SQL Editor.
-- After running this file, run `npm run seed` to insert the initial records.

DROP TABLE IF EXISTS transactions CASCADE;
DROP TABLE IF EXISTS customers CASCADE;
DROP TABLE IF EXISTS password_resets CASCADE;
DROP TABLE IF EXISTS trainers CASCADE;
DROP TABLE IF EXISTS owners CASCADE;
DROP TABLE IF EXISTS packages CASCADE;

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ── Owners (full system access; multiple owners supported) ────
CREATE TABLE owners (
  id SERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(150) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  last_login_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX uq_owners_email ON owners (LOWER(email));

CREATE TRIGGER trg_owners_updated_at
BEFORE UPDATE ON owners
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ── Trainers (Employee ID + password login, no OTP) ───────────
CREATE TABLE trainers (
  id SERIAL PRIMARY KEY,
  employee_id VARCHAR(30) NOT NULL,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(150) NULL,
  phone VARCHAR(20) NULL,
  password_hash VARCHAR(255) NOT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  is_verified SMALLINT NOT NULL DEFAULT 0 CHECK (is_verified IN (0, 1)),
  last_login_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX uq_trainers_employee_id ON trainers (UPPER(employee_id));
CREATE UNIQUE INDEX uq_trainers_email ON trainers (LOWER(email)) WHERE email IS NOT NULL;
CREATE INDEX idx_trainers_status ON trainers (status);

CREATE TRIGGER trg_trainers_updated_at
BEFORE UPDATE ON trainers
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ── Membership packages ───────────────────────────────────────
CREATE TABLE packages (
  id SERIAL PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE,
  duration_days INTEGER NOT NULL CHECK (duration_days > 0),
  price NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
  description VARCHAR(255) NULL,
  is_active SMALLINT NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Clients / customers (managed by Owner and Trainer only) ───
-- Customers have NO login access. password_hash is kept nullable for
-- compatibility with the original schema; it is never set by the app.
CREATE TABLE customers (
  id SERIAL PRIMARY KEY,
  trainer_id INTEGER NOT NULL REFERENCES trainers (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  full_name VARCHAR(120) NOT NULL,
  age INTEGER NOT NULL CHECK (age BETWEEN 5 AND 110),
  gender VARCHAR(10) NOT NULL CHECK (gender IN ('Male', 'Female', 'Other')),
  phone VARCHAR(20) NOT NULL,
  email VARCHAR(150) NOT NULL,
  photo_path VARCHAR(255) NULL DEFAULT NULL,
  password_hash VARCHAR(255) NULL DEFAULT NULL,
  package_id INTEGER NOT NULL REFERENCES packages (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  amount_paid NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  status VARCHAR(20) NOT NULL DEFAULT 'Active'
    CHECK (status IN ('Active', 'Expiring Soon', 'Expired')),
  last_expiry_soon_notified_at DATE NULL DEFAULT NULL,
  last_expiry_day_notified_at DATE NULL DEFAULT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_customers_trainer ON customers (trainer_id);
CREATE INDEX idx_customers_package ON customers (package_id);
CREATE INDEX idx_customers_status ON customers (status);
CREATE INDEX idx_customers_end_date ON customers (end_date);
CREATE INDEX idx_customers_name ON customers (full_name);
CREATE INDEX idx_customers_phone ON customers (phone);
CREATE INDEX idx_customers_email ON customers (email);

CREATE TRIGGER trg_customers_updated_at
BEFORE UPDATE ON customers
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ── Payment history / revenue ledger ──────────────────────────
CREATE TABLE transactions (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers (id) ON DELETE CASCADE ON UPDATE CASCADE,
  trainer_id INTEGER NOT NULL REFERENCES trainers (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  package_id INTEGER NOT NULL REFERENCES packages (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  amount NUMERIC(10, 2) NOT NULL,
  payment_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payment_type VARCHAR(20) NOT NULL DEFAULT 'New'
    CHECK (payment_type IN ('New', 'Renewal', 'Upgrade', 'Other')),
  notes VARCHAR(255) NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_transactions_customer ON transactions (customer_id);
CREATE INDEX idx_transactions_trainer ON transactions (trainer_id);
CREATE INDEX idx_transactions_package ON transactions (package_id);
CREATE INDEX idx_transactions_date ON transactions (payment_date);

-- ── One-time password reset codes (Owner + Trainer only) ──────
CREATE TABLE password_resets (
  id SERIAL PRIMARY KEY,
  user_type VARCHAR(10) NOT NULL CHECK (user_type IN ('owner', 'trainer')),
  user_id INTEGER NOT NULL,
  code_hash VARCHAR(255) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_password_resets_user ON password_resets (user_type, user_id);
CREATE INDEX idx_password_resets_expiry ON password_resets (expires_at);
