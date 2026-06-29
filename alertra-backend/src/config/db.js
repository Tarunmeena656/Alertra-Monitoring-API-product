// src/config/db.js
const { Pool } = require('pg');
const { DATABASE_URL, isDev } = require('./env');

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: isDev() ? false : { rejectUnauthorized: false },
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (err) => {
  console.error('❌ Unexpected PostgreSQL error:', err.message);
});

// Helper: run a query and return rows
const query = async (text, params) => {
  const start = Date.now();
  try {
    const result = await pool.query(text, params);
    if (process.env.DEBUG_SQL) {
      console.log(`🗄️  Query (${Date.now() - start}ms):`, text.slice(0, 80));
    }
    return result;
  } catch (err) {
    console.error('❌ DB query error:', err.message);
    throw err;
  }
};

// Helper: get a client for transactions
const getClient = () => pool.connect();

module.exports = { pool, query, getClient };
