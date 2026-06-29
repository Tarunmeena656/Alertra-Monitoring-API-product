// src/routes/public.js — UNAUTHENTICATED public status page data
const router = require('express').Router();
const { query } = require('../config/db');
const { asyncHandler } = require('../middleware/errorHandler');

// GET /public/status/:userId — public uptime summary for a user's endpoints.
// No auth: only exposes endpoint name, host, status and uptime (no URLs/secrets).
router.get('/status/:userId', asyncHandler(async (req, res) => {
  const { userId } = req.params;

  const userRes = await query('SELECT name FROM users WHERE id = $1', [userId]);
  if (!userRes.rows.length) return res.status(404).json({ error: 'Status page not found' });

  const { rows } = await query(
    `SELECT e.name, e.url,
       (SELECT status FROM checks WHERE endpoint_id = e.id ORDER BY checked_at DESC LIMIT 1) AS last_status,
       (SELECT response_ms FROM checks WHERE endpoint_id = e.id ORDER BY checked_at DESC LIMIT 1) AS last_ms,
       (SELECT checked_at FROM checks WHERE endpoint_id = e.id ORDER BY checked_at DESC LIMIT 1) AS last_checked_at,
       ROUND(
         100.0 * COUNT(c.id) FILTER (WHERE c.status = 'up') / NULLIF(COUNT(c.id), 0), 2
       ) AS uptime_pct
     FROM endpoints e
     LEFT JOIN checks c ON c.endpoint_id = e.id AND c.checked_at > NOW() - INTERVAL '24 hours'
     WHERE e.user_id = $1 AND e.is_active = true
     GROUP BY e.id
     ORDER BY e.created_at ASC`,
    [userId]
  );

  // Hide the full URL — only show the host for privacy.
  const endpoints = rows.map(r => {
    let host = r.name;
    try { host = new URL(r.url).host; } catch { /* keep name */ }
    return {
      name: r.name,
      host,
      last_status: r.last_status,
      last_ms: r.last_ms,
      last_checked_at: r.last_checked_at,
      uptime_pct: r.uptime_pct,
    };
  });

  const allUp = endpoints.length > 0 && endpoints.every(e => e.last_status === 'up');
  res.json({ team: userRes.rows[0].name, all_operational: allUp, endpoints });
}));

// GET|POST /public/ping/:token — heartbeat ping (called by the user's cron job)
const pingHandler = asyncHandler(async (req, res) => {
  const { recordPing } = require('../services/heartbeat');
  const hb = await recordPing(req.params.token);
  if (!hb) return res.status(404).json({ error: 'Unknown heartbeat token' });
  res.json({ ok: true, name: hb.name });
});
router.get('/ping/:token', pingHandler);
router.post('/ping/:token', pingHandler);

// POST /public/subscribe/:userId — subscribe to a public status page
router.post('/subscribe/:userId', asyncHandler(async (req, res) => {
  const { email } = req.body;
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return res.status(400).json({ error: 'A valid email is required' });
  }
  const userRes = await query('SELECT 1 FROM users WHERE id = $1', [req.params.userId]);
  if (!userRes.rows.length) return res.status(404).json({ error: 'Status page not found' });

  await query(
    `INSERT INTO status_subscribers (user_id, email) VALUES ($1, $2)
     ON CONFLICT (user_id, email) DO NOTHING`,
    [req.params.userId, email.toLowerCase().trim()]
  );
  res.status(201).json({ message: 'Subscribed' });
}));

module.exports = router;
