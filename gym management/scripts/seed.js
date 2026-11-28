const bcrypt = require('bcryptjs');
const dotenv = require('dotenv');
dotenv.config();
const pool = require('../src/config/db');

async function seed() {
  const email = 'owner@pulsefit.com';
  const password = 'Owner@123';
  const name = 'Gym Management Owner';
  const hash = await bcrypt.hash(password, 10);

  const [existing] = await pool.query('SELECT id FROM owners WHERE email = ?', [email]);
  if (existing.length) {
    console.log('Default owner already exists:', email);
  } else {
    await pool.query('INSERT INTO owners (name, email, password_hash) VALUES (?, ?, ?)', [name, email, hash]);
    console.log('Created default owner:', email, 'password:', password);
  }

  // Optional demo trainer
  const trainerEmail = 'trainer@pulsefit.com';
  const [t] = await pool.query('SELECT id FROM trainers WHERE email = ?', [trainerEmail]);
  if (!t.length) {
    const th = await bcrypt.hash('Trainer@123', 10);
    await pool.query(
      `INSERT INTO trainers (employee_id, name, email, phone, password_hash, status, is_verified)
       VALUES (?, ?, ?, ?, ?, 'approved', 0)`,
      ['EMP001', 'Alex Trainer', trainerEmail, '5550100', th]
    );
    console.log('Created demo trainer: EMP001 / Trainer@123 (approved, needs OTP verification on login)');
  } else {
    console.log('Demo trainer already exists:', trainerEmail);
  }

  await pool.end();
}

seed().catch((err) => { console.error(err); process.exit(1); });

