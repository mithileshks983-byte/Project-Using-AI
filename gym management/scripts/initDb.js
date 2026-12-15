/**
 * Creates all tables from schema.sql in the PostgreSQL database
 * (Supabase or any Postgres 14+ server).
 * Usage: npm run db:init
 */
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

const ROOT = path.join(__dirname, '..');
dotenv.config({ path: path.join(ROOT, '.env') });

const pool = require('../src/config/db');

async function main() {
  if (!fs.existsSync(path.join(ROOT, '.env'))) {
    console.warn('[db:init] No .env file found. Using environment variables.');
  }
  if (!process.env.DATABASE_URL && !process.env.DB_HOST) {
    console.warn('[db:init] DATABASE_URL is not set. Set it in .env to your Supabase/PostgreSQL connection string.');
  }

  const schemaPath = path.join(ROOT, 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');

  let client;
  try {
    client = await pool.connect();
    const config = pool.buildDbConfig ? pool.buildDbConfig() : {};
    console.log(`[db:init] Connected to PostgreSQL at ${config.host || 'localhost'}:${config.port || 5432}`);
    await client.query(sql);
    const { rows: tables } = await client.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = current_schema() ORDER BY table_name`
    );
    console.log('[db:init] Database schema is ready. Tables:');
    console.log('          ' + tables.map((row) => row.table_name).join(', '));
    console.log('[db:init] Next step: npm run seed');
  } catch (err) {
    if (err.code === '28P01') {
      console.error('[db:init] PostgreSQL rejected the login. Check the password in DATABASE_URL / .env.');
    } else if (err.code === 'ECONNREFUSED') {
      console.error('[db:init] Could not reach PostgreSQL. Check DATABASE_URL / DB_HOST and DB_PORT.');
    } else if (err.code === 'ENOTFOUND') {
      console.error('[db:init] Database host not found. Check DATABASE_URL / DB_HOST.');
    } else {
      console.error('[db:init] Failed:', err.message);
    }
    process.exitCode = 1;
  } finally {
    if (client) client.release();
    await pool.end().catch(() => {});
  }
}

main();
