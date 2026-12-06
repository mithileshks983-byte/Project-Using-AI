const bcrypt = require('bcryptjs');
const pool = require('./db');

/**
 * Idempotent schema check. Fresh hosted databases (Render + Aiven/TiDB) are
 * created automatically, and older local databases are upgraded safely.
 * Nothing is dropped or overwritten.
 */
const TABLES = [
  `CREATE TABLE IF NOT EXISTS owners (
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
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS trainers (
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
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS packages (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(80) NOT NULL UNIQUE,
    duration_days INT NOT NULL,
    price DECIMAL(10,2) NOT NULL,
    description VARCHAR(255),
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS customers (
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
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS progress_entries (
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
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS transactions (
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
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS password_resets (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_type ENUM('owner', 'trainer') NOT NULL,
    user_id INT NOT NULL,
    code VARCHAR(20) NOT NULL,
    expires_at DATETIME NOT NULL,
    consumed_at DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_lookup (user_type, user_id, code)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS activity_log (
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
  ) ENGINE=InnoDB`
];

const DEFAULT_PACKAGES = [
  ['Monthly', 30, 1800.0, '30-day full gym access'],
  ['3 Months', 90, 4000.0, '90-day full gym access'],
  ['6 Months', 180, 6500.0, '180-day full gym access'],
  ['Yearly', 365, 9500.0, '365-day full gym access'],
  ['Personal Training 1 Month', 30, 5000.0, '1-on-1 personal training for 30 days'],
  ['Personal Training 3 Months', 90, 15000.0, '1-on-1 personal training for 90 days']
];

async function seedPackagesIfEmpty() {
  const [[row]] = await pool.query('SELECT COUNT(*) AS total FROM packages');
  if (Number(row.total) > 0) return;
  await pool.query(
    `INSERT INTO packages (name, duration_days, price, description) VALUES ?`,
    [DEFAULT_PACKAGES]
  );
  console.log('[db] Default membership packages created');
}

async function seedOwnerIfEmpty() {
  const email = String(process.env.SEED_OWNER_EMAIL || '').trim().toLowerCase();
  const password = String(process.env.SEED_OWNER_PASSWORD || '');
  if (!email || !password) return;

  const [[row]] = await pool.query('SELECT COUNT(*) AS total FROM owners');
  if (Number(row.total) > 0) return;

  const hash = await bcrypt.hash(password, 10);
  await pool.query(
    'INSERT INTO owners (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
    [String(process.env.SEED_OWNER_NAME || 'Owner').trim(), email, hash, 'Owner']
  );
  console.log('[db] Initial owner account created from SEED_OWNER_* environment variables');
}

async function columnExists(table, column) {
  const [[row]] = await pool.query(
    `SELECT COUNT(*) AS total FROM information_schema.columns
     WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?`,
    [table, column]
  );
  return Number(row.total) > 0;
}

async function relaxLegacyColumns() {
  // Older installs required age/email; make them optional for easier intake.
  if (await columnExists('customers', 'age')) {
    await pool.query('ALTER TABLE customers MODIFY COLUMN age INT NULL');
  }
  if (await columnExists('customers', 'email')) {
    await pool.query('ALTER TABLE customers MODIFY COLUMN email VARCHAR(150) NULL');
  }
  if (await columnExists('trainers', 'email')) {
    await pool.query('ALTER TABLE trainers MODIFY COLUMN email VARCHAR(150) NULL');
  }

  // Add new columns to existing tables if missing (safe migration for live DBs).
  if (await columnExists('owners', 'id')) {
    if (!(await columnExists('owners', 'phone'))) {
      await pool.query('ALTER TABLE owners ADD COLUMN phone VARCHAR(30) NULL');
    }
    if (!(await columnExists('owners', 'photo_path'))) {
      await pool.query('ALTER TABLE owners ADD COLUMN photo_path VARCHAR(255) NULL');
    }
    if (!(await columnExists('owners', 'role'))) {
      await pool.query("ALTER TABLE owners ADD COLUMN role VARCHAR(50) NOT NULL DEFAULT 'Partner'");
    }
    if (!(await columnExists('owners', 'last_login_at'))) {
      await pool.query('ALTER TABLE owners ADD COLUMN last_login_at DATETIME NULL');
    }
    if (!(await columnExists('owners', 'password_changed_at'))) {
      await pool.query('ALTER TABLE owners ADD COLUMN password_changed_at DATETIME NULL');
    }
  }
  if (await columnExists('trainers', 'id')) {
    if (!(await columnExists('trainers', 'last_login_at'))) {
      await pool.query('ALTER TABLE trainers ADD COLUMN last_login_at DATETIME NULL');
    }
    if (!(await columnExists('trainers', 'password_changed_at'))) {
      await pool.query('ALTER TABLE trainers ADD COLUMN password_changed_at DATETIME NULL');
    }
  }
  if (await columnExists('customers', 'id')) {
    if (!(await columnExists('customers', 'balance_due'))) {
      await pool.query('ALTER TABLE customers ADD COLUMN balance_due DECIMAL(10,2) NOT NULL DEFAULT 0');
    }
  }
}

async function ensureSchema() {
  for (const statement of TABLES) {
    await pool.query(statement);
  }
  try {
    await relaxLegacyColumns();
  } catch (err) {
    console.warn('[db] Optional column migration skipped:', err.message);
  }
  await seedPackagesIfEmpty();
  await seedOwnerIfEmpty();
  console.log('[db] Schema check complete');
}

module.exports = ensureSchema;
