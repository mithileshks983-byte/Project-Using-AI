-- ============================================================
--  365 FITNESS - Seed SQL (PostgreSQL / Supabase)
--  Run after schema.sql:
--    npm run seed:sql        (cross-platform, uses .env)
--    or paste this file into the Supabase SQL Editor
--
--  TRUNCATEs every application table (restarting identity sequences),
--  then inserts ONLY the required records. No dummy data.
-- ============================================================

TRUNCATE TABLE transactions, customers, password_resets, trainers, owners, packages
  RESTART IDENTITY CASCADE;

-- ------------------------------------------------------------
-- Packages (Monthly = id 1)
-- ------------------------------------------------------------
INSERT INTO packages (id, name, duration_days, price, description, is_active) VALUES
  (1, 'Monthly', 30, 1800.00, '30-day full gym access', 1),
  (2, '3 Months', 90, 4000.00, '90-day full gym access', 1),
  (3, '6 Months', 180, 6500.00, '180-day full gym access', 1),
  (4, 'Yearly', 365, 9500.00, '365-day full gym access', 1),
  (5, 'Personal Training 1 Month', 30, 5000.00, '1-on-1 personal training for 30 days', 1),
  (6, 'Personal Training 3 Months', 90, 15000.00, '1-on-1 personal training for 90 days', 1);

-- ------------------------------------------------------------
-- Owner: Mithilesh K S / mithileshks983@gmail.com / MITHI
-- bcrypt hash of "MITHI" (10 rounds)
-- ------------------------------------------------------------
INSERT INTO owners (id, name, email, password_hash) VALUES
  (1, 'Mithilesh K S', 'mithileshks983@gmail.com',
   '$2a$10$5LLbW2zIjzQyKiiscJezNOMH5uYWwtR82lrj3twrDZef3BpFNCHri');

-- ------------------------------------------------------------
-- Trainer: EMP001 / MITHI — approved, verified, direct login (no OTP)
-- ------------------------------------------------------------
INSERT INTO trainers
  (id, employee_id, name, email, phone, password_hash, status, is_verified)
VALUES
  (1, 'EMP001', 'Mithilesh K S', 'mithileshks983@gmail.com', '8088189471',
   '$2a$10$5LLbW2zIjzQyKiiscJezNOMH5uYWwtR82lrj3twrDZef3BpFNCHri', 'approved', 1);

-- ------------------------------------------------------------
-- Customer: Mithilesh K S — assigned to EMP001 — Monthly package
-- 2026-12-03 to 2027-01-02 — Rs.1800 — Active — NO login password
-- ------------------------------------------------------------
INSERT INTO customers
  (id, trainer_id, full_name, age, gender, phone, email, photo_path, password_hash,
   package_id, start_date, end_date, amount_paid, status)
VALUES
  (1, 1, 'Mithilesh K S', 25, 'Male', '8088189471', 'mithileshks983@gmail.com',
   NULL, NULL, 1, '2026-12-03', '2027-01-02', 1800.00, 'Active');

-- ------------------------------------------------------------
-- Transaction: one initial payment (amount 1800, type New)
-- ------------------------------------------------------------
INSERT INTO transactions
  (id, customer_id, trainer_id, package_id, amount, payment_date, payment_type, notes)
VALUES
  (1, 1, 1, 1, 1800.00, NOW(), 'New', 'Initial membership payment');

-- Keep identity sequences ahead of the explicit ids.
SELECT setval(pg_get_serial_sequence('packages', 'id'), (SELECT MAX(id) FROM packages));
SELECT setval(pg_get_serial_sequence('owners', 'id'), (SELECT MAX(id) FROM owners));
SELECT setval(pg_get_serial_sequence('trainers', 'id'), (SELECT MAX(id) FROM trainers));
SELECT setval(pg_get_serial_sequence('customers', 'id'), (SELECT MAX(id) FROM customers));
SELECT setval(pg_get_serial_sequence('transactions', 'id'), (SELECT MAX(id) FROM transactions));
