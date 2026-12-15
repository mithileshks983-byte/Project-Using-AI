const mysql = require('mysql2/promise');

function boolEnv(value) {
  return String(value || '').toLowerCase() === 'true';
}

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

function buildDbConfig() {
  const urlConfig = parseConnectionUrl(process.env.DATABASE_URL || process.env.MYSQL_URL);
  const useSsl = boolEnv(process.env.DB_SSL);

  const config = {
    host: urlConfig?.host || process.env.DB_HOST || 'localhost',
    port: urlConfig?.port || Number(process.env.DB_PORT || 3306),
    user: urlConfig?.user || process.env.DB_USER || 'root',
    password: urlConfig?.password ?? process.env.DB_PASSWORD ?? '',
    database: urlConfig?.database || process.env.DB_NAME || 'gym_management',
    waitForConnections: true,
    connectionLimit: Number(process.env.DB_POOL_SIZE || 10),
    queueLimit: 0,
    connectTimeout: 10000,
    dateStrings: true,
    decimalNumbers: true,
    charset: 'utf8mb4'
  };

  if (useSsl) {
    config.ssl = {
      rejectUnauthorized: boolEnv(process.env.DB_SSL_REJECT_UNAUTHORIZED)
    };
  }

  return config;
}

const pool = mysql.createPool(buildDbConfig());

module.exports = pool;
module.exports.buildDbConfig = buildDbConfig;
