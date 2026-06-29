// src/routes/alerts.js
const router = require('express').Router();
const { query } = require('../config/db');
const { auth } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');
const { sendAlert } = require('../services/alerter');

// GET /alerts
router.get('/', auth, asyncHandler(async (req, res) => {
  const { status = 'all', limit = 50, offset = 0 } = req.query;

  let whereClause = 'WHERE a.user_id = $1';
  if (status === 'open')     whereClause += ' AND a.resolved_at IS NULL';
  if (status === 'resolved') whereClause += ' AND a.resolved_at IS NOT NULL';

  const { rows } = await query(
    `SELECT a.*, e.name AS endpoint_name, e.url AS endpoint_url
     FROM alerts a
     LEFT JOIN endpoints e ON e.id = a.endpoint_id
     ${whereClause}
     ORDER BY a.created_at DESC
     LIMIT $2 OFFSET $3`,
    [req.user.id, parseInt(limit), parseInt(offset)]
  );

  const { rows: countRows } = await query(
    `SELECT COUNT(*) FROM alerts a ${whereClause}`,
    [req.user.id]
  );

  res.json({ alerts: rows, total: parseInt(countRows[0].count) });
}));

// PATCH /alerts/:id/resolve
router.patch('/:id/resolve', auth, asyncHandler(async (req, res) => {
  const { rows } = await query(
    `UPDATE alerts SET resolved_at = NOW()
     WHERE id = $1 AND user_id = $2 AND resolved_at IS NULL
     RETURNING *`,
    [req.params.id, req.user.id]
  );
  if (!rows.length) return res.status(404).json({ error: 'Alert not found or already resolved' });
  res.json({ alert: rows[0] });
}));

// PATCH /alerts/:id/ack — acknowledge an alert (stops escalation)
router.patch('/:id/ack', auth, asyncHandler(async (req, res) => {
  const { rows } = await query(
    `UPDATE alerts SET acknowledged_at = NOW(), acknowledged_by = $3
     WHERE id = $1 AND user_id = $2 AND acknowledged_at IS NULL
     RETURNING *`,
    [req.params.id, req.user.id, req.user.name]
  );
  if (!rows.length) return res.status(404).json({ error: 'Alert not found or already acknowledged' });
  res.json({ alert: rows[0] });
}));

// POST /alerts/:id/summary — AI root-cause summary (needs ANTHROPIC_API_KEY)
router.post('/:id/summary', auth, asyncHandler(async (req, res) => {
  const { summarizeIncident, aiEnabled } = require('../services/ai');
  if (!aiEnabled()) {
    return res.status(503).json({ error: 'AI summaries are not configured. Set ANTHROPIC_API_KEY in the backend .env.' });
  }
  const { rows } = await query('SELECT * FROM alerts WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
  if (!rows.length) return res.status(404).json({ error: 'Alert not found' });
  const summary = await summarizeIncident(rows[0], req.user.id);
  res.json({ summary });
}));

// PATCH /alerts/resolve-all
router.patch('/resolve-all', auth, asyncHandler(async (req, res) => {
  const { rowCount } = await query(
    `UPDATE alerts SET resolved_at = NOW()
     WHERE user_id = $1 AND resolved_at IS NULL`,
    [req.user.id]
  );
  res.json({ resolved: rowCount });
}));

// POST /alerts/test — send a sample notification to verify email/Slack setup
router.post('/test', auth, asyncHandler(async (req, res) => {
  await sendAlert(
    { user_id: req.user.id, url: 'https://example.com/test', name: 'Test Endpoint' },
    {
      type: 'slow',
      severity: 'warning',
      message: '🔔 Test alert from Alertra — your notifications are working!',
      metadata: { response_ms: 123, baseline_ms: 80 },
    }
  );
  res.json({ message: 'Test notification sent — check your Slack channel / email.' });
}));

// GET /alerts/notification-settings
router.get('/notification-settings', auth, asyncHandler(async (req, res) => {
  const { rows } = await query(
    'SELECT * FROM notification_settings WHERE user_id = $1',
    [req.user.id]
  );
  res.json({ settings: rows[0] || {} });
}));

// PUT /alerts/notification-settings
router.put('/notification-settings', auth, asyncHandler(async (req, res) => {
  const {
    email_enabled, slack_webhook, slack_enabled,
    discord_webhook, discord_enabled, webhook_url, webhook_enabled,
    pagerduty_key, quiet_hours_start, quiet_hours_end,
    escalation_minutes, escalation_email,
  } = req.body;

  const { rows } = await query(
    `UPDATE notification_settings SET
       email_enabled    = COALESCE($1, email_enabled),
       slack_webhook    = COALESCE($2, slack_webhook),
       slack_enabled    = COALESCE($3, slack_enabled),
       discord_webhook  = COALESCE($4, discord_webhook),
       discord_enabled  = COALESCE($5, discord_enabled),
       webhook_url      = COALESCE($6, webhook_url),
       webhook_enabled  = COALESCE($7, webhook_enabled),
       pagerduty_key    = COALESCE($8, pagerduty_key),
       quiet_hours_start = $9,
       quiet_hours_end   = $10,
       escalation_minutes = $11,
       escalation_email   = $12,
       updated_at        = NOW()
     WHERE user_id = $13
     RETURNING *`,
    [email_enabled, slack_webhook, slack_enabled,
     discord_webhook, discord_enabled, webhook_url, webhook_enabled,
     pagerduty_key, quiet_hours_start, quiet_hours_end,
     escalation_minutes ?? null, escalation_email ?? null, req.user.id]
  );
  res.json({ settings: rows[0] });
}));

module.exports = router;
