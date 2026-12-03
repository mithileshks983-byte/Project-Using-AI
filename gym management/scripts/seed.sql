-- 365 FITNESS - Seed SQL
-- Run after schema.sql:
--   mysql -u root -p gym_management < scripts/seed.sql
--
-- This resets all application tables and inserts ONLY the required records.

USE gym_management;

SET FOREIGN_KEY_CHECKS = 0;

-- progress_entries may be missing on databases created before progress tracking.
SET @pe_exists := (
  SELECT COUNT(*)
  FROM information_schema.tables
  WHERE table_schema = DATABASE() AND table_name = 'progress_entries'
);
SET @pe_sql := IF(@pe_exists > 0, 'TRUNCATE TABLE progress_entries', 'SELECT 1');
PREPARE pe_stmt FROM @pe_sql;
EXECUTE pe_stmt;
DEALLOCATE PREPARE pe_stmt;

TRUNCATE TABLE transactions;
TRUNCATE TABLE customers;
TRUNCATE TABLE password_resets;
TRUNCATE TABLE trainers;
TRUNCATE TABLE owners;
TRUNCATE TABLE packages;

-- Remove/reset the obsolete OTP table if it exists in an older database.
SET @tv_exists := (
  SELECT COUNT(*)
  FROM information_schema.tables
  WHERE table_schema = DATABASE() AND table_name = 'trainer_verifications'
);
SET @tv_sql := IF(@tv_exists > 0, 'TRUNCATE TABLE trainer_verifications', 'SELECT 1');
PREPARE tv_stmt FROM @tv_sql;
EXECUTE tv_stmt;
DEALLOCATE PREPARE tv_stmt;

SET FOREIGN_KEY_CHECKS = 1;

-- Owner: Mithilesh K S / MITHI
INSERT INTO owners (name, email, password_hash)
VALUES (
  'Mithilesh K S',
  'mithileshks983@gmail.com',
  '$2a$10$wVwoIv/fwGh/EX2nYjbzZeSmP2M5FeOUCx0nv3WTHfC2tv/AyxQwG'
);

-- Trainer: EMP001 / MITHI
INSERT INTO trainers (
  employee_id, name, email, phone, password_hash, status, is_verified
) VALUES (
  'EMP001',
  'Mithilesh K S',
  'mithileshks983@gmail.com',
  '8088189471',
  '$2a$10$wVwoIv/fwGh/EX2nYjbzZeSmP2M5FeOUCx0nv3WTHfC2tv/AyxQwG',
  'approved',
  1
);

SET @trainer_id := LAST_INSERT_ID();

-- Membership packages
INSERT INTO packages (name, duration_days, price, description) VALUES
  ('Monthly', 30, 1800.00, '30-day full gym access'),
  ('3 Months', 90, 4000.00, '90-day full gym access'),
  ('6 Months', 180, 6500.00, '180-day full gym access'),
  ('Yearly', 365, 9500.00, '365-day full gym access'),
  ('Personal Training 1 Month', 30, 5000.00, '1-on-1 personal training for 30 days'),
  ('Personal Training 3 Months', 90, 15000.00, '1-on-1 personal training for 90 days');

SET @monthly_id := (SELECT id FROM packages WHERE name = 'Monthly' LIMIT 1);

-- Client: Mithilesh K S (no customer login password)
INSERT INTO customers (
  trainer_id, full_name, age, gender, phone, email, photo_path,
  password_hash, package_id, start_date, end_date, amount_paid, status
) VALUES (
  @trainer_id,
  'Mithilesh K S',
  25,
  'Male',
  '8088189471',
  'mithileshks983@gmail.com',
  NULL,
  NULL,
  @monthly_id,
  '2026-12-03',
  '2027-01-02',
  1800.00,
  'Active'
);

SET @customer_id := LAST_INSERT_ID();

-- Initial payment
INSERT INTO transactions (
  customer_id, trainer_id, package_id, amount, payment_date, payment_type, notes
) VALUES (
  @customer_id,
  @trainer_id,
  @monthly_id,
  1800.00,
  NOW(),
  'New',
  'Initial membership payment'
);
