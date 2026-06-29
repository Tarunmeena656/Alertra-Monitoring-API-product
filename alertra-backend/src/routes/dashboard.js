// src/routes/dashboard.js
const router = require('express').Router();
const { query } = require('../config/db');
const { auth } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');

// GET /dashboard/stats — aggregated overview
router.get('/stats', auth, asyncHandler(async (req, res) => {
  const userId = req.user.id;

  const [endpoints, uptime, avgMs, alerts, checksToday] = await Promise.all([
    // Total active endpoints
    query('SELECT COUNT(*) FROM endpoints WHERE user_id=$1 AND is_active=true', [userId]),

    // Overall uptime last 24h
    query(
      `SELECT ROUND(100.0 * SUM(CASE WHEN c.status='up' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*),0), 2) AS uptime
       FROM checks c
       JOIN endpoints e ON e.id = c.endpoint_id
       WHERE e.user_id=$1 AND c.checked_at > NOW() - INTERVAL '24 hours'`,
      [userId]
    ),

    // Avg response time last hour
    query(
      `SELECT ROUND(AVG(c.response_ms)) AS avg_ms,
              ROUND(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY c.response_ms)) AS p95_ms
       FROM checks c
       JOIN endpoints e ON e.id = c.endpoint_id
       WHERE e.user_id=$1 AND c.status='up' AND c.checked_at > NOW() - INTERVAL '1 hour'`,
      [userId]
    ),

    // Open alerts
    query(
      `SELECT COUNT(*) FROM alerts WHERE user_id=$1 AND resolved_at IS NULL`,
      [userId]
    ),

    // Total checks today
    query(
      `SELECT COUNT(*) FROM checks c
       JOIN endpoints e ON e.id=c.endpoint_id
       WHERE e.user_id=$1 AND c.checked_at > NOW() - INTERVAL '24 hours'`,
      [userId]
    ),
  ]);

  res.json({
    stats: {
      total_endpoints:  parseInt(endpoints.rows[0].count),
      uptime_pct:       parseFloat(uptime.rows[0].uptime) || 100,
      avg_response_ms:  parseInt(avgMs.rows[0].avg_ms) || 0,
      p95_response_ms:  parseInt(avgMs.rows[0].p95_ms) || 0,
      open_alerts:      parseInt(alerts.rows[0].count),
      checks_today:     parseInt(checksToday.rows[0].count),
    }
  });
}));

// GET /dashboard/response-trend — hourly avg for chart
router.get('/response-trend', auth, asyncHandler(async (req, res) => {
  const { hours = 24 } = req.query;

  const { rows } = await query(
    `SELECT
       DATE_TRUNC('hour', c.checked_at) AS hour,
       ROUND(AVG(c.response_ms)) AS avg_ms,
       ROUND(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY c.response_ms)) AS p95_ms,
       COUNT(*) AS total_checks,
       SUM(CASE WHEN c.status='up' THEN 1 ELSE 0 END) AS up_checks
     FROM checks c
     JOIN endpoints e ON e.id = c.endpoint_id
     WHERE e.user_id = $1
       AND c.checked_at > NOW() - ($2 || ' hours')::INTERVAL
       AND c.status != 'error'
     GROUP BY hour
     ORDER BY hour ASC`,
    [req.user.id, parseInt(hours)]
  );
  res.json({ trend: rows });
}));

// GET /dashboard/status-summary — per-endpoint current status
router.get('/status-summary', auth, asyncHandler(async (req, res) => {
  const { rows } = await query(
    `SELECT
       e.id, e.name, e.url, e.threshold_ms,
       b.avg_ms AS baseline_ms,
       LAST(c.status ORDER BY c.checked_at) AS current_status,
       LAST(c.response_ms ORDER BY c.checked_at) AS current_ms,
       LAST(c.checked_at ORDER BY c.checked_at) AS last_checked,
       ROUND(100.0 * SUM(CASE WHEN c.status='up' THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*),0),2) AS uptime_24h
     FROM endpoints e
     LEFT JOIN baselines b ON b.endpoint_id = e.id
     LEFT JOIN checks c ON c.endpoint_id = e.id AND c.checked_at > NOW() - INTERVAL '24 hours'
     WHERE e.user_id = $1 AND e.is_active = true
     GROUP BY e.id, b.avg_ms
     ORDER BY e.created_at DESC`,
    [req.user.id]
  );
  res.json({ endpoints: rows });
}));

module.exports = router;
