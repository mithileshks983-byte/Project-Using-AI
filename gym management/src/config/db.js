const mysql = require('mysql2/promise');
const dotenv = require('dotenv');
dotenv.config();

function parseConnectionUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (!/^mysqls?:$/.test(url.protocol)) return null;
    return {
      host: url.hostname,
      port: Number(url.port || 3306),
      user: decodeURIComponent(url.username || ''),
      password: decodeURIComponent(url.password || ''),
      database: decodeURIComponent(url.pathname.replace(/^\/+/, ''))
    };
  } catch {
    return null;
  }
}

const urlConfig = parseConnectionUrl(process.env.DATABASE_URL || process.env.MYSQL_URL);
const useSsl = String(process.env.DB_SSL || '').toLowerCase() === 'true';

const ssl = useSsl
  ? {
      // Hosted MySQL (Aiven, TiDB Cloud, etc.) usually uses a managed CA.
      // Set DB_SSL_REJECT_UNAUTHORIZED=true and DB_SSL_CA to verify strictly.
      rejectUnauthorized: String(process.env.DB_SSL_REJECT_UNAUTHORIZED || '').toLowerCase() === 'true',
      ...(process.env.DB_SSL_CA ? { ca: process.env.DB_SSL_CA.replace(/\\n/g, '\n') } : {})
    }
  : undefined;

const pool = mysql.createPool({
  host: urlConfig?.host || process.env.DB_HOST || 'localhost',
  port: urlConfig?.port || Number(process.env.DB_PORT || 3306),
  user: urlConfig?.user || process.env.DB_USER || 'root',
  password: urlConfig?.password ?? process.env.DB_PASSWORD ?? '',
  database: urlConfig?.database || process.env.DB_NAME || 'gym_management',
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_POOL_SIZE || 10),
  queueLimit: 0,
  dateStrings: true,
  ...(ssl ? { ssl } : {})
});

module.exports = pool;
