const bcrypt = require('bcryptjs');
const dotenv = require('dotenv');
dotenv.config();

const pool = require('../src/config/db');

const SEED_PASSWORD = 'MITHI';

async function tableExists(name) {
  const [[row]] = await pool.query(
    `SELECT COUNT(*) AS total
     FROM information_schema.tables
     WHERE table_schema = DATABASE() AND table_name = ?`,
    [name]
  );
  return Number(row.total) > 0;
}

async function seed() {
  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 10);

  await pool.query('SET FOREIGN_KEY_CHECKS = 0');
  try {
    if (await tableExists('progress_entries')) {
      await pool.query('TRUNCATE TABLE progress_entries');
    }
    await pool.query('TRUNCATE TABLE transactions');
    await pool.query('TRUNCATE TABLE customers');
    await pool.query('TRUNCATE TABLE password_resets');
    await pool.query('TRUNCATE TABLE trainers');
    await pool.query('TRUNCATE TABLE owners');
    await pool.query('TRUNCATE TABLE packages');

    // Remove/reset an old OTP table if it still exists.
    if (await tableExists('trainer_verifications')) {
      await pool.query('TRUNCATE TABLE trainer_verifications');
    }
  } finally {
    await pool.query('SET FOREIGN_KEY_CHECKS = 1');
  }

  await pool.query(
    `INSERT INTO owners (name, email, password_hash)
     VALUES (?, ?, ?)`,
    ['Mithilesh K S', 'mithileshks983@gmail.com', passwordHash]
  );

  const [trainerResult] = await pool.query(
    `INSERT INTO trainers
       (employee_id, name, email, phone, password_hash, status, is_verified)
     VALUES (?, ?, ?, ?, ?, 'approved', 1)`,
    ['EMP001', 'Mithilesh K S', 'mithileshks983@gmail.com', '8088189471', passwordHash]
  );
  const trainerId = trainerResult.insertId;

  await pool.query(
    `INSERT INTO packages (name, duration_days, price, description) VALUES
       ('Monthly', 30, 1800.00, '30-day full gym access'),
       ('3 Months', 90, 4000.00, '90-day full gym access'),
       ('6 Months', 180, 6500.00, '180-day full gym access'),
       ('Yearly', 365, 9500.00, '365-day full gym access'),
       ('Personal Training 1 Month', 30, 5000.00, '1-on-1 personal training for 30 days'),
       ('Personal Training 3 Months', 90, 15000.00, '1-on-1 personal training for 90 days')`
  );

  const [[monthly]] = await pool.query(
    `SELECT id FROM packages WHERE name = 'Monthly' LIMIT 1`
  );

  const [customerResult] = await pool.query(
    `INSERT INTO customers
       (trainer_id, full_name, age, gender, phone, email, photo_path,
        password_hash, package_id, start_date, end_date, amount_paid, status)
     VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, 'Active')`,
    [
      trainerId,
      'Mithilesh K S',
      25,
      'Male',
      '8088189471',
      'mithileshks983@gmail.com',
      monthly.id,
      '2026-12-03',
      '2027-01-02',
      1800.00
    ]
  );

  await pool.query(
    `INSERT INTO transactions
       (customer_id, trainer_id, package_id, amount, payment_date, payment_type, notes)
     VALUES (?, ?, ?, ?, NOW(), 'New', 'Initial membership payment')`,
    [customerResult.insertId, trainerId, monthly.id, 1800.00]
  );

  console.log('Seed complete.');
  console.log('Owner login:   mithileshks983@gmail.com / MITHI');
  console.log('Trainer login: EMP001 / MITHI');
  console.log('Customer login: disabled (clients are managed by Owner/Trainer only).');
}

seed()
  .catch((err) => {
    console.error('Seed failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
