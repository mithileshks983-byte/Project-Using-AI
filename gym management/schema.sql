CREATE DATABASE IF NOT EXISTS gym_management;
USE gym_management;

-- 365 FITNESS — MySQL 8+ schema
-- Safe to re-run: this rebuilds all application tables from scratch.
-- After running this file, run `npm run seed` to insert the initial records.

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS transactions;
DROP TABLE IF EXISTS customers;
DROP TABLE IF EXISTS password_resets;
DROP TABLE IF EXISTS trainers;
DROP TABLE IF EXISTS owners;
DROP TABLE IF EXISTS packages;
SET FOREIGN_KEY_CHECKS = 1;

-- ── Owners (full system access) ───────────────────────────────
CREATE TABLE owners (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(150) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  last_login_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_owners_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── Trainers (Employee ID + password login, no OTP) ───────────
CREATE TABLE trainers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  employee_id VARCHAR(30) NOT NULL,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(150) NULL,
  phone VARCHAR(20) NULL,
  password_hash VARCHAR(255) NOT NULL,
  status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  is_verified TINYINT(1) NOT NULL DEFAULT 0,
  last_login_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_trainers_employee_id (employee_id),
  UNIQUE KEY uq_trainers_email (email),
  KEY idx_trainers_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── Membership packages ───────────────────────────────────────
CREATE TABLE packages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  duration_days INT NOT NULL,
  price DECIMAL(10, 2) NOT NULL,
  description VARCHAR(255) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_packages_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── Clients / customers (managed by Owner and Trainer only) ───
-- Customers have NO login access. password_hash is kept nullable for
-- compatibility with the original schema; it is never set by the app.
CREATE TABLE customers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  trainer_id INT NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  age INT NOT NULL,
  gender ENUM('Male', 'Female', 'Other') NOT NULL,
  phone VARCHAR(20) NOT NULL,
  email VARCHAR(150) NOT NULL,
  photo_path VARCHAR(255) NULL DEFAULT NULL,
  password_hash VARCHAR(255) NULL DEFAULT NULL,
  package_id INT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  amount_paid DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  status ENUM('Active', 'Expiring Soon', 'Expired') NOT NULL DEFAULT 'Active',
  last_expiry_soon_notified_at DATE NULL DEFAULT NULL,
  last_expiry_day_notified_at DATE NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_customers_trainer FOREIGN KEY (trainer_id) REFERENCES trainers (id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_customers_package FOREIGN KEY (package_id) REFERENCES packages (id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  KEY idx_customers_trainer (trainer_id),
  KEY idx_customers_package (package_id),
  KEY idx_customers_status (status),
  KEY idx_customers_end_date (end_date),
  KEY idx_customers_name (full_name),
  KEY idx_customers_phone (phone),
  KEY idx_customers_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── Payment history / revenue ledger ──────────────────────────
CREATE TABLE transactions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  customer_id INT NOT NULL,
  trainer_id INT NOT NULL,
  package_id INT NOT NULL,
  amount DECIMAL(10, 2) NOT NULL,
  payment_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  payment_type ENUM('New', 'Renewal', 'Upgrade', 'Other') NOT NULL DEFAULT 'New',
  notes VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_transactions_customer FOREIGN KEY (customer_id) REFERENCES customers (id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_transactions_trainer FOREIGN KEY (trainer_id) REFERENCES trainers (id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_transactions_package FOREIGN KEY (package_id) REFERENCES packages (id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  KEY idx_transactions_customer (customer_id),
  KEY idx_transactions_trainer (trainer_id),
  KEY idx_transactions_package (package_id),
  KEY idx_transactions_date (payment_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── One-time password reset codes (Owner + Trainer only) ──────
CREATE TABLE password_resets (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_type ENUM('owner', 'trainer') NOT NULL,
  user_id INT NOT NULL,
  code_hash VARCHAR(255) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_password_resets_user (user_type, user_id),
  KEY idx_password_resets_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
