// src/services/baseline.js
const { query } = require('../config/db');

// Recalculate baseline from last 500 successful checks
async function updateBaseline(endpointId, latestMs) {
  const { rows } = await query(
    `SELECT
       ROUND(AVG(response_ms))  AS avg_ms,
       PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY response_ms) AS p50_ms,
       PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY response_ms) AS p95_ms,
       PERCENTILE_CONT(0.99) WITHIN GROUP (ORDER BY response_ms) AS p99_ms,
       COUNT(*) AS sample_count
     FROM (
       SELECT response_ms FROM checks
       WHERE endpoint_id = $1 AND status = 'up'
       ORDER BY checked_at DESC LIMIT 500
     ) recent`,
    [endpointId]
  );

  const b = rows[0];
  if (!b || !b.sample_count) return;

  await query(
    `INSERT INTO baselines (endpoint_id, avg_ms, p50_ms, p95_ms, p99_ms, sample_count)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (endpoint_id)
     DO UPDATE SET
       avg_ms       = EXCLUDED.avg_ms,
       p50_ms       = EXCLUDED.p50_ms,
       p95_ms       = EXCLUDED.p95_ms,
       p99_ms       = EXCLUDED.p99_ms,
       sample_count = EXCLUDED.sample_count,
       calculated_at = NOW()`,
    [endpointId, b.avg_ms, b.p50_ms, b.p95_ms, b.p99_ms, b.sample_count]
  );
}

module.exports = { updateBaseline };
