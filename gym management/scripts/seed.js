/**
 * 365 FITNESS — database seed
 *
 * TRUNCATEs all application tables (resetting AUTO_INCREMENT), then inserts ONLY:
 *   - Owner:    Mithilesh K S / mithileshks983@gmail.com / MITHI
 *   - Trainer:  EMP001 / Mithilesh K S / 8088189471 / MITHI (approved + verified)
 *   - Packages: 6 membership plans
 *   - Customer: Mithilesh K S, Monthly package, 2026-12-03 → 2027-01-02, ₹1800, Active
 *   - Transaction: one initial ₹1800 payment (type New)
 *
 * Usage: npm run seed
 */
const path = require('path');
const dotenv = require('dotenv');
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');

const ROOT = path.join(__dirname, '..');
dotenv.config({ path: path.join(ROOT, '.env') });

const SEED_PASSWORD = 'MITHI';
const REQUIRED_TABLES = ['owners', 'trainers', 'customers', 'packages', 'transactions', 'password_resets'];
const LEGACY_TABLES = ['trainer_verifications', 'progress_entries', 'activity_log'];

const PACKAGES = [
  ['Monthly', 30, 1800.0, '30-day full gym access'],
  ['3 Months', 90, 4000.0, '90-day full gym access'],
  ['6 Months', 180, 6500.0, '180-day full gym access'],
  ['Yearly', 365, 9500.0, '365-day full gym access'],
  ['Personal Training 1 Month', 30, 5000.0, '1-on-1 personal training for 30 days'],
  ['Personal Training 3 Months', 90, 15000.0, '1-on-1 personal training for 90 days']
];

function boolEnv(value) {
  return String(value || '').toLowerCase() === 'true';
}

function buildConfig() {
  const config = {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'gym_management',
    dateStrings: true,
    decimalNumbers: true,
    connectTimeout: 10000
  };
  if (boolEnv(process.env.DB_SSL)) {
    config.ssl = { rejectUnauthorized: boolEnv(process.env.DB_SSL_REJECT_UNAUTHORIZED) };
  }
  return config;
}

async function tableExists(connection, name) {
  const [rows] = await connection.query(
    `SELECT COUNT(*) AS total FROM information_schema.tables
     WHERE table_schema = DATABASE() AND table_name = ?`,
    [name]
  );
  return Number(rows[0].total) > 0;
}

async function seed() {
  const config = buildConfig();
  const connection = await mysql.createConnection(config);

  try {
    for (const table of REQUIRED_TABLES) {
      if (!(await tableExists(connection, table))) {
        throw new Error(`Table "${table}" is missing. Run "npm run db:init" first.`);
      }
    }

    const passwordHash = bcrypt.hashSync(SEED_PASSWORD, 10);

    // 1. TRUNCATE everything (TRUNCATE resets AUTO_INCREMENT automatically).
    await connection.query('SET FOREIGN_KEY_CHECKS = 0');
    try {
      for (const table of ['transactions', 'customers', 'password_resets', 'trainers', 'owners', 'packages']) {
        await connection.query(`TRUNCATE TABLE \`${table}\``);
      }
      for (const legacy of LEGACY_TABLES) {
        if (await tableExists(connection, legacy)) {
          await connection.query(`TRUNCATE TABLE \`${legacy}\``);
        }
      }
    } finally {
      await connection.query('SET FOREIGN_KEY_CHECKS = 1');
    }

    await connection.beginTransaction();

    // 2. Packages (explicit ids: Monthly = 1).
    const packageIds = {};
    for (let i = 0; i < PACKAGES.length; i += 1) {
      const [name, durationDays, price, description] = PACKAGES[i];
      const id = i + 1;
      await connection.query(
        `INSERT INTO packages (id, name, duration_days, price, description, is_active)
         VALUES (?, ?, ?, ?, ?, 1)`,
        [id, name, durationDays, price, description]
      );
      packageIds[name] = id;
    }

    // 3. Owner.
    await connection.query(
      `INSERT INTO owners (id, name, email, password_hash)
       VALUES (1, ?, ?, ?)`,
      ['Mithilesh K S', 'mithileshks983@gmail.com', passwordHash]
    );

    // 4. Trainer EMP001 — approved + verified, direct login (no OTP).
    await connection.query(
      `INSERT INTO trainers
         (id, employee_id, name, email, phone, password_hash, status, is_verified)
       VALUES (1, ?, ?, ?, ?, ?, 'approved', 1)`,
      ['EMP001', 'Mithilesh K S', 'mithileshks983@gmail.com', '8088189471', passwordHash]
    );

    // 5. Sample customer (no login password).
    const monthlyId = packageIds.Monthly;
    await connection.query(
      `INSERT INTO customers
         (id, trainer_id, full_name, age, gender, phone, email, photo_path, password_hash,
          package_id, start_date, end_date, amount_paid, status)
       VALUES (1, 1, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, 'Active')`,
      [
        'Mithilesh K S',
        25,
        'Male',
        '8088189471',
        'mithileshks983@gmail.com',
        monthlyId,
        '2026-12-03',
        '2027-01-02',
        1800.0
      ]
    );

    // 6. Initial payment transaction.
    await connection.query(
      `INSERT INTO transactions
         (id, customer_id, trainer_id, package_id, amount, payment_date, payment_type, notes)
       VALUES (1, 1, 1, ?, ?, NOW(), 'New', 'Initial membership payment')`,
      [monthlyId, 1800.0]
    );

    await connection.commit();

    console.log('Seed complete. All tables truncated and AUTO_INCREMENT reset.');
    console.log('  Owner login:    mithileshks983@gmail.com / MITHI');
    console.log('  Trainer login:  EMP001 / MITHI');
    console.log('  Customer:       Mithilesh K S — Monthly — 2026-12-03 to 2027-01-02 — ₹1800 (Active)');
    console.log('  Customer login: disabled (clients are managed by Owner/Trainer only).');
  } catch (err) {
    try {
      await connection.rollback();
    } catch {
      /* ignore */
    }
    throw err;
  } finally {
    await connection.end().catch(() => {});
  }
}

seed().catch((err) => {
  if (err.code === 'ER_ACCESS_DENIED_ERROR') {
    console.error('Seed failed: MySQL rejected the login. Check DB_USER and DB_PASSWORD in .env.');
  } else if (err.code === 'ER_BAD_DB_ERROR') {
    console.error('Seed failed: database does not exist. Run "npm run db:init" first.');
  } else {
    console.error('Seed failed:', err.message);
  }
  process.exitCode = 1;
});
