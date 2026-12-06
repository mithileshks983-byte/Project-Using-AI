-- 365 FITNESS - MySQL Schema
-- Run: mysql -u root -p < schema.sql

CREATE DATABASE IF NOT EXISTS gym_management;
USE gym_management;

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS progress_entries;
DROP TABLE IF EXISTS transactions;
DROP TABLE IF EXISTS customers;
DROP TABLE IF EXISTS password_resets;
DROP TABLE IF EXISTS trainer_verifications;
DROP TABLE IF EXISTS trainers;
DROP TABLE IF EXISTS owners;
DROP TABLE IF EXISTS packages;
SET FOREIGN_KEY_CHECKS = 1;

-- Owners
CREATE TABLE owners (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(150) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  phone VARCHAR(30) NULL,
  photo_path VARCHAR(255) NULL,
  role VARCHAR(50) NOT NULL DEFAULT 'Partner',
  last_login_at DATETIME NULL,
  password_changed_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- Trainers
CREATE TABLE trainers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  employee_id VARCHAR(50) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(150) NULL UNIQUE,
  phone VARCHAR(30),
  password_hash VARCHAR(255) NOT NULL,
  status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  is_verified TINYINT(1) NOT NULL DEFAULT 0,
  last_login_at DATETIME NULL,
  password_changed_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- Membership packages
CREATE TABLE packages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE,
  duration_days INT NOT NULL,
  price DECIMAL(10,2) NOT NULL,
  description VARCHAR(255),
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- Clients / customers. Customers do NOT have login access.
CREATE TABLE customers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  trainer_id INT NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  age INT NOT NULL,
  gender ENUM('Male', 'Female', 'Other') NOT NULL,
  phone VARCHAR(30) NOT NULL,
  email VARCHAR(150) NOT NULL,
  photo_path VARCHAR(255) NULL,
  password_hash VARCHAR(255) NULL,
  package_id INT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  amount_paid DECIMAL(10,2) NOT NULL DEFAULT 0,
  balance_due DECIMAL(10,2) NOT NULL DEFAULT 0,
  status ENUM('Active', 'Expiring Soon', 'Expired') NOT NULL DEFAULT 'Active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_customers_trainer FOREIGN KEY (trainer_id) REFERENCES trainers(id) ON DELETE RESTRICT,
  CONSTRAINT fk_customers_package FOREIGN KEY (package_id) REFERENCES packages(id) ON DELETE RESTRICT,
  INDEX idx_status (status),
  INDEX idx_end_date (end_date),
  INDEX idx_name (full_name),
  INDEX idx_email (email),
  INDEX idx_phone (phone)
) ENGINE=InnoDB;

-- Client progress: weight, measurements, notes, and progress photos.
CREATE TABLE progress_entries (
  id INT AUTO_INCREMENT PRIMARY KEY,
  customer_id INT NOT NULL,
  entry_date DATE NOT NULL,
  weight_kg DECIMAL(6,2) NULL,
  body_fat_pct DECIMAL(5,2) NULL,
  chest_cm DECIMAL(6,2) NULL,
  waist_cm DECIMAL(6,2) NULL,
  hips_cm DECIMAL(6,2) NULL,
  arms_cm DECIMAL(6,2) NULL,
  thighs_cm DECIMAL(6,2) NULL,
  notes VARCHAR(500) NULL,
  photo_path VARCHAR(255) NULL,
  recorded_by_role ENUM('owner', 'trainer') NOT NULL,
  recorded_by_id INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_progress_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
  INDEX idx_progress_customer_date (customer_id, entry_date)
) ENGINE=InnoDB;

-- Transactions / payment history
CREATE TABLE transactions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  customer_id INT NOT NULL,
  trainer_id INT NOT NULL,
  package_id INT NOT NULL,
  amount DECIMAL(10,2) NOT NULL,
  payment_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  payment_type ENUM('New', 'Renewal', 'Upgrade', 'Other') NOT NULL DEFAULT 'New',
  notes VARCHAR(255),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_transactions_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
  CONSTRAINT fk_transactions_trainer FOREIGN KEY (trainer_id) REFERENCES trainers(id) ON DELETE RESTRICT,
  CONSTRAINT fk_transactions_package FOREIGN KEY (package_id) REFERENCES packages(id) ON DELETE RESTRICT,
  INDEX idx_payment_date (payment_date),
  INDEX idx_customer (customer_id)
) ENGINE=InnoDB;

-- Password reset codes for Owner and Trainer only.
CREATE TABLE password_resets (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_type ENUM('owner', 'trainer') NOT NULL,
  user_id INT NOT NULL,
  code VARCHAR(20) NOT NULL,
  expires_at DATETIME NOT NULL,
  consumed_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_lookup (user_type, user_id, code)
) ENGINE=InnoDB;

-- Activity log: who did what, when, and on which entity.
CREATE TABLE activity_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  actor_type ENUM('owner', 'trainer') NOT NULL,
  actor_id INT NOT NULL,
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(50) NOT NULL,
  entity_id INT NULL,
  details JSON NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_actor (actor_type, actor_id),
  INDEX idx_created (created_at),
  INDEX idx_entity (entity_type, entity_id)
) ENGINE=InnoDB;
