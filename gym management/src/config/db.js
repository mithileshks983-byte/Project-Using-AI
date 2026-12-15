const { Pool, types } = require('pg');

// Keep DATE columns as YYYY-MM-DD strings and NUMERIC columns as JS numbers,
// matching the shapes the rest of the app expects.
types.setTypeParser(1082, (value) => value); // date
types.setTypeParser(1700, (value) => Number(value)); // numeric/decimal
types.setTypeParser(20, (value) => Number(value)); // int8 counts

function boolEnv(value) {
  return String(value || '').toLowerCase() === 'true';
}

function parseConnectionUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (!/^postgres(?:ql)?:$/.test(url.protocol)) return null;
    return {
      host: url.hostname,
      port: Number(url.port || 5432),
      user: decodeURIComponent(url.username || ''),
      password: decodeURIComponent(url.password || ''),
      database: decodeURIComponent(url.pathname.replace(/^\/+/, '')) || 'postgres'
    };
  } catch {
    return null;
  }
}

function buildDbConfig() {
  const rawUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.SUPABASE_DB_URL || '';
  const urlConfig = parseConnectionUrl(rawUrl);
  const host = urlConfig?.host || process.env.DB_HOST || 'localhost';
  const isLocal = /^(localhost|127\.0\.0\.1|::1)$/i.test(host);
  const sslDisabled = /[?&]sslmode=disable\b/i.test(rawUrl);
  const useSsl =
    boolEnv(process.env.DB_SSL) ||
    (!sslDisabled && (Boolean(urlConfig) || /supabase\.(co|com)/i.test(host)) && (!isLocal || boolEnv(process.env.DB_SSL)));

  const config = {
    host,
    port: urlConfig?.port || Number(process.env.DB_PORT || 5432),
    user: urlConfig?.user || process.env.DB_USER || 'postgres',
    password: urlConfig?.password ?? process.env.DB_PASSWORD ?? '',
    database: urlConfig?.database || process.env.DB_NAME || 'gym_management',
    max: Number(process.env.DB_POOL_SIZE || (process.env.VERCEL ? 1 : 5)),
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 10000,
    allowExitOnIdle: true
  };

  if (useSsl) {
    config.ssl = {
      rejectUnauthorized: boolEnv(process.env.DB_SSL_REJECT_UNAUTHORIZED)
    };
  }

  return config;
}

const pool = new Pool(buildDbConfig());

pool.on('error', (err) => {
  console.error('[db] Idle PostgreSQL client error:', err.message);
});

module.exports = pool;
module.exports.buildDbConfig = buildDbConfig;
