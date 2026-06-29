// src/services/anomaly.js
const { query } = require('../config/db');

// How many std deviations = anomaly
const ANOMALY_THRESHOLD = 2.5;
// Regression: response_ms > X% above baseline avg
const REGRESSION_PCT = 1.5; // 150% above baseline = regression

// ── MAIN DETECTION ─────────────────────────────────────────────
async function detectAnomaly(endpoint, check) {
  if (check.status === 'down' || check.status === 'timeout') {
    return buildAlert('down', 'critical', endpoint, check,
      `🔴 ${endpoint.name || endpoint.url} is DOWN (${check.status})`,
      { status_code: check.status_code, error: check.error_message }
    );
  }

  if (check.status !== 'up' || !check.response_ms) return null;

  // Get baseline
  const baseline = await getBaseline(endpoint.id);
  if (!baseline || baseline.sample_count < 10) return null; // not enough data yet

  const ms = check.response_ms;

  // 1. Hard threshold breach
  if (ms > endpoint.threshold_ms) {
    return buildAlert('slow', 'warning', endpoint, check,
      `🟡 ${endpoint.name || endpoint.url} is slow (${ms}ms > ${endpoint.threshold_ms}ms threshold)`,
      { response_ms: ms, threshold_ms: endpoint.threshold_ms, baseline_ms: baseline.avg_ms }
    );
  }

  // 2. Regression: significantly above baseline
  if (ms > baseline.avg_ms * REGRESSION_PCT) {
    const pctAbove = Math.round((ms / baseline.avg_ms - 1) * 100);
    return buildAlert('regression', 'warning', endpoint, check,
      `📉 Regression detected on ${endpoint.name || endpoint.url} — ${pctAbove}% above baseline`,
      { response_ms: ms, baseline_ms: Math.round(baseline.avg_ms), pct_above: pctAbove }
    );
  }

  // 3. Statistical anomaly (Z-score)
  if (baseline.stddev_ms > 0) {
    const zScore = (ms - baseline.avg_ms) / baseline.stddev_ms;
    if (zScore > ANOMALY_THRESHOLD) {
      return buildAlert('anomaly', 'warning', endpoint, check,
        `⚡ Anomaly detected on ${endpoint.name || endpoint.url} — Z-score: ${zScore.toFixed(1)}`,
        { response_ms: ms, z_score: zScore.toFixed(2), baseline_ms: Math.round(baseline.avg_ms) }
      );
    }
  }

  return null;
}

// ── ALERT DEDUP — don't spam the same alert ─────────────────────
async function buildAlert(type, severity, endpoint, check, message, metadata) {
  // Check if same alert type fired in last 30 minutes
  const { rows } = await query(
    `SELECT id FROM alerts
     WHERE endpoint_id = $1 AND type = $2
       AND resolved_at IS NULL
       AND created_at > NOW() - INTERVAL '30 minutes'
     LIMIT 1`,
    [endpoint.id, type]
  );

  if (rows.length) return null; // already alerted recently

  // Save alert to DB
  const { rows: alertRows } = await query(
    `INSERT INTO alerts (endpoint_id, user_id, type, severity, message, metadata)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [endpoint.id, endpoint.user_id, type, severity, message, JSON.stringify(metadata)]
  );

  return alertRows[0];
}

// ── GET BASELINE ───────────────────────────────────────────────
async function getBaseline(endpointId) {
  const { rows } = await query(
    `SELECT b.*,
       (SELECT STDDEV(response_ms)
          FROM checks
          WHERE endpoint_id = $1 AND status = 'up'
            AND checked_at > NOW() - INTERVAL '24 hours') AS stddev_ms
     FROM baselines b
     WHERE b.endpoint_id = $1`,
    [endpointId]
  );
  return rows[0] || null;
}

module.exports = { detectAnomaly };
