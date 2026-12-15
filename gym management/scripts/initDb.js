/**
 * Creates the gym_management database and all tables from schema.sql.
 * Usage: npm run db:init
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

function buildConfig() {
  const config = {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true,
    connectTimeout: 10000
  };
  if (boolEnv(process.env.DB_SSL)) {
    config.ssl = { rejectUnauthorized: boolEnv(process.env.DB_SSL_REJECT_UNAUTHORIZED) };
  }
  return config;
}

async function main() {
  if (!fs.existsSync(path.join(ROOT, '.env'))) {
    console.warn('[db:init] No .env file found. Using environment variables / defaults.');
  }
  if (
    !process.env.DB_PASSWORD ||
    process.env.DB_PASSWORD === 'your_mysql_password'
  ) {
    console.warn('[db:init] DB_PASSWORD is empty or still the example value. If MySQL rejects the login, set it in .env.');
  }

  const schemaPath = path.join(ROOT, 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');
  const config = buildConfig();

  let connection;
  try {
    connection = await mysql.createConnection(config);
    console.log(`[db:init] Connected to MySQL at ${config.host}:${config.port} as ${config.user}`);
    await connection.query(sql);
    const [tables] = await connection.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'gym_management' ORDER BY table_name`
    );
    console.log('[db:init] Database gym_management is ready. Tables:');
    console.log('          ' + tables.map((row) => row.table_name || row.TABLE_NAME).join(', '));
    console.log('[db:init] Next step: npm run seed');
  } catch (err) {
    if (err.code === 'ER_ACCESS_DENIED_ERROR') {
      console.error('[db:init] MySQL rejected the login. Check DB_USER and DB_PASSWORD in .env.');
    } else if (err.code === 'ECONNREFUSED') {
      console.error(`[db:init] Could not reach MySQL at ${config.host}:${config.port}. Is the MySQL service running?`);
    } else if (err.code === 'ER_DBACCESS_DENIED_ERROR') {
      console.error('[db:init] This MySQL user cannot create databases. Grant CREATE privileges or create gym_management manually.');
    } else {
      console.error('[db:init] Failed:', err.message);
    }
    process.exitCode = 1;
  } finally {
    if (connection) await connection.end().catch(() => {});
  }
}

main();
