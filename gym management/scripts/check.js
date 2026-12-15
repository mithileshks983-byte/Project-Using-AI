/**
 * Quick preflight check: Node version, .env, PostgreSQL connection and tables.
 * Usage: npm run check
 */
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

const ROOT = path.join(__dirname, '..');
dotenv.config({ path: path.join(ROOT, '.env') });
const pool = require('../src/config/db');

async function main() {
  const major = Number(process.versions.node.split('.')[0]);
  console.log(`Node.js ${process.versions.node} ${major >= 18 ? '(OK)' : '(Node 18+ required)'}`);

  const envExists = fs.existsSync(path.join(ROOT, '.env'));
  console.log(`.env file: ${envExists ? 'found' : 'missing — copy .env.example to .env'}`);

  if (major < 18) process.exitCode = 1;

  try {
    await pool.query('SELECT 1');
    console.log('PostgreSQL connection: OK');
    const config = pool.buildDbConfig ? pool.buildDbConfig() : {};
    console.log(`Database target: ${config.host || 'localhost'}:${config.port || 5432}/${config.database || ''}`);
    const { rows } = await pool.query(
      `SELECT table_name AS name FROM information_schema.tables
       WHERE table_schema = current_schema() ORDER BY table_name`
    );
    const names = rows.map((row) => row.name);
    console.log(`Tables: ${names.join(', ') || '(none)'}`);
    const expected = ['customers', 'owners', 'packages', 'password_resets', 'trainers', 'transactions'];
    const missing = expected.filter((table) => !names.includes(table));
    if (missing.length) {
      console.log(`Missing tables: ${missing.join(', ')} — run "npm run db:init"`);
      process.exitCode = 1;
    } else {
      const { rows: [ownerCount] } = await pool.query('SELECT COUNT(*) AS total FROM owners');
      console.log(`Owners: ${ownerCount.total}${Number(ownerCount.total) === 0 ? ' — run "npm run seed"' : ''}`);
    }
  } catch (err) {
    console.log(`PostgreSQL connection: FAILED — ${err.message}`);
    process.exitCode = 1;
  } finally {
    await pool.end().catch(() => {});
  }
}

main();
