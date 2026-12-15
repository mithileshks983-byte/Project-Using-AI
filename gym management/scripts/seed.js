/**
 * 365 FITNESS — database seed (PostgreSQL / Supabase)
 *
 * TRUNCATEs all application tables (restarting identity sequences), then inserts ONLY:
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

const ROOT = path.join(__dirname, '..');
dotenv.config({ path: path.join(ROOT, '.env') });

const pool = require('../src/config/db');

const SEED_PASSWORD = 'MITHI';
const REQUIRED_TABLES = ['owners', 'trainers', 'customers', 'packages', 'transactions', 'password_resets'];
const APP_TABLES = ['transactions', 'customers', 'password_resets', 'trainers', 'owners', 'packages'];

const PACKAGES = [
  ['Monthly', 30, 1800.0, '30-day full gym access'],
  ['3 Months', 90, 4000.0, '90-day full gym access'],
  ['6 Months', 180, 6500.0, '180-day full gym access'],
  ['Yearly', 365, 9500.0, '365-day full gym access'],
  ['Personal Training 1 Month', 30, 5000.0, '1-on-1 personal training for 30 days'],
  ['Personal Training 3 Months', 90, 15000.0, '1-on-1 personal training for 90 days']
];

async function tableExists(client, name) {
  const { rows } = await client.query(
    `SELECT COUNT(*) AS total FROM information_schema.tables
     WHERE table_schema = current_schema() AND table_name = $1`,
    [name]
  );
  return Number(rows[0].total) > 0;
}

async function syncSequence(client, table) {
  await client.query(
    `SELECT setval(
       pg_get_serial_sequence('${table}', 'id'),
       COALESCE((SELECT MAX(id) FROM ${table}), 1),
       (SELECT COUNT(*) > 0 FROM ${table})
     )`
  );
}

async function seed() {
  const client = await pool.connect();

  try {
    for (const table of REQUIRED_TABLES) {
      if (!(await tableExists(client, table))) {
        throw new Error(`Table "${table}" is missing. Run "npm run db:init" first.`);
      }
    }

    const passwordHash = bcrypt.hashSync(SEED_PASSWORD, 10);

    // 1. Clear everything and restart id sequences.
    await client.query(`TRUNCATE TABLE ${APP_TABLES.join(', ')} RESTART IDENTITY CASCADE`);

    await client.query('BEGIN');

    // 2. Packages (explicit ids: Monthly = 1).
    const packageIds = {};
    for (let i = 0; i < PACKAGES.length; i += 1) {
      const [name, durationDays, price, description] = PACKAGES[i];
      const id = i + 1;
      await client.query(
        `INSERT INTO packages (id, name, duration_days, price, description, is_active)
         VALUES ($1, $2, $3, $4, $5, 1)`,
        [id, name, durationDays, price, description]
      );
      packageIds[name] = id;
    }

    // 3. Owner.
    await client.query(
      `INSERT INTO owners (id, name, email, password_hash)
       VALUES (1, $1, $2, $3)`,
      ['Mithilesh K S', 'mithileshks983@gmail.com', passwordHash]
    );

    // 4. Trainer EMP001 — approved + verified, direct login (no OTP).
    await client.query(
      `INSERT INTO trainers
         (id, employee_id, name, email, phone, password_hash, status, is_verified)
       VALUES (1, $1, $2, $3, $4, $5, 'approved', 1)`,
      ['EMP001', 'Mithilesh K S', 'mithileshks983@gmail.com', '8088189471', passwordHash]
    );

    // 5. Sample customer (no login password).
    const monthlyId = packageIds.Monthly;
    await client.query(
      `INSERT INTO customers
         (id, trainer_id, full_name, age, gender, phone, email, photo_path, password_hash,
          package_id, start_date, end_date, amount_paid, status)
       VALUES (1, 1, $1, $2, $3, $4, $5, NULL, NULL, $6, $7::date, $8::date, $9, 'Active')`,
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
    await client.query(
      `INSERT INTO transactions
         (id, customer_id, trainer_id, package_id, amount, payment_date, payment_type, notes)
       VALUES (1, 1, 1, $1, $2, NOW(), 'New', 'Initial membership payment')`,
      [monthlyId, 1800.0]
    );

    // Keep identity sequences ahead of the explicit ids so new rows never collide.
    for (const table of APP_TABLES) {
      await syncSequence(client, table);
    }

    await client.query('COMMIT');

    console.log('Seed complete. All tables truncated and identity sequences reset.');
    console.log('  Owner login:    mithileshks983@gmail.com / MITHI');
    console.log('  Trainer login:  EMP001 / MITHI');
    console.log('  Customer:       Mithilesh K S — Monthly — 2026-12-03 to 2027-01-02 — ₹1800 (Active)');
    console.log('  Customer login: disabled (clients are managed by Owner/Trainer only).');
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* ignore */
    }
    throw err;
  } finally {
    client.release();
    await pool.end().catch(() => {});
  }
}

seed().catch((err) => {
  if (err.code === '28P01') {
    console.error('Seed failed: PostgreSQL rejected the login. Check the password in DATABASE_URL / .env.');
  } else if (err.code === '3D000') {
    console.error('Seed failed: database does not exist. Check DATABASE_URL / DB_NAME.');
  } else if (err.code === 'ECONNREFUSED') {
    console.error('Seed failed: could not reach PostgreSQL. Check DATABASE_URL / DB_HOST.');
  } else {
    console.error('Seed failed:', err.message);
  }
  process.exitCode = 1;
});
