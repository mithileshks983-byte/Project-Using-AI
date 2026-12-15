/**
 * Runs scripts/seed.sql through the pg driver (works identically on Windows
 * PowerShell, where `<` redirection is not supported).
 * Usage: npm run seed:sql
 */
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

const ROOT = path.join(__dirname, '..');
dotenv.config({ path: path.join(ROOT, '.env') });

const pool = require('../src/config/db');

async function main() {
  const sql = fs.readFileSync(path.join(ROOT, 'scripts', 'seed.sql'), 'utf8');
  let client;
  try {
    client = await pool.connect();
    await client.query(sql);
    console.log('seed.sql executed successfully.');
    console.log('  Owner:   mithileshks983@gmail.com / MITHI');
    console.log('  Trainer: EMP001 / MITHI');
  } catch (err) {
    console.error('seed.sql failed:', err.message);
    process.exitCode = 1;
  } finally {
    if (client) client.release();
    await pool.end().catch(() => {});
  }
}

main();
