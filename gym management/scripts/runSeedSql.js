/**
 * Runs scripts/seed.sql through mysql2 (works identically on Windows PowerShell,
 * where `<` redirection is not supported).
 * Usage: npm run seed:sql
 */
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');
const mysql = require('mysql2/promise');

const ROOT = path.join(__dirname, '..');
dotenv.config({ path: path.join(ROOT, '.env') });

function boolEnv(value) {
  return String(value || '').toLowerCase() === 'true';
}

async function main() {
  const config = {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'gym_management',
    multipleStatements: true,
    connectTimeout: 10000
  };
  if (boolEnv(process.env.DB_SSL)) {
    config.ssl = { rejectUnauthorized: boolEnv(process.env.DB_SSL_REJECT_UNAUTHORIZED) };
  }

  const sql = fs.readFileSync(path.join(ROOT, 'scripts', 'seed.sql'), 'utf8');
  let connection;
  try {
    connection = await mysql.createConnection(config);
    await connection.query(sql);
    console.log('seed.sql executed successfully.');
    console.log('  Owner:   mithileshks983@gmail.com / MITHI');
    console.log('  Trainer: EMP001 / MITHI');
  } catch (err) {
    console.error('seed.sql failed:', err.message);
    process.exitCode = 1;
  } finally {
    if (connection) await connection.end().catch(() => {});
  }
}

main();
