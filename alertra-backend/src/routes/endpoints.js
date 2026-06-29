// src/routes/endpoints.js
const router = require('express').Router();
const { query } = require('../config/db');
const { auth } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');
const { assertSafeUrl } = require('../utils/safeUrl');
const { planOf } = require('../config/plans');

// Fields a user may set as advanced assertions.
const ASSERT_FIELDS = ['expected_status', 'assert_contains', 'assert_json_path', 'assert_json_equals'];

// GET /endpoints
router.get('/', auth, asyncHandler(async (req, res) => {
  const { rows } = await query(
    `SELECT e.*,
       b.avg_ms, b.p95_ms,
       (SELECT status FROM checks WHERE endpoint_id = e.id ORDER BY checked_at DESC LIMIT 1) AS last_status,
       (SELECT response_ms FROM checks WHERE endpoint_id = e.id ORDER BY checked_at DESC LIMIT 1) AS last_ms,
       (SELECT checked_at FROM checks WHERE endpoint_id = e.id ORDER BY checked_at DESC LIMIT 1) AS last_checked_at,
       ROUND(
         100.0 * COUNT(c.id) FILTER (WHERE c.status = 'up') / NULLIF(COUNT(c.id), 0), 2
       ) AS uptime_pct
     FROM endpoints e
     LEFT JOIN baselines b ON b.endpoint_id = e.id
     LEFT JOIN checks c ON c.endpoint_id = e.id AND c.checked_at > NOW() - INTERVAL '24 hours'
     WHERE e.user_id = $1
     GROUP BY e.id, b.avg_ms, b.p95_ms
     ORDER BY e.created_at DESC`,
    [req.user.id]
  );
  res.json({ endpoints: rows });
}));

// POST /endpoints
router.post('/', auth, asyncHandler(async (req, res) => {
  const plan = planOf(req.user.plan);

  // Plan limit: endpoint count
  const { rows: countRows } = await query(
    'SELECT COUNT(*) FROM endpoints WHERE user_id = $1 AND is_active = true',
    [req.user.id]
  );
  if (parseInt(countRows[0].count) >= plan.maxEndpoints) {
    return res.status(403).json({
      error: `Your ${req.user.plan} plan allows up to ${plan.maxEndpoints} endpoints. Upgrade to add more.`,
      upgrade: true,
    });
  }

  const { name, url, method = 'GET', headers = {}, body, interval_seconds = 60, threshold_ms = 500, tag } = req.body;
  if (!url) return res.status(400).json({ error: 'url is required' });

  // Plan limit: minimum check interval
  if (interval_seconds < plan.minInterval) {
    return res.status(403).json({
      error: `Your ${req.user.plan} plan checks at most every ${plan.minInterval}s. Upgrade for faster checks.`,
      upgrade: true,
    });
  }

  // SSRF guard — rejects private/internal/invalid targets
  try { await assertSafeUrl(url); }
  catch (e) { return res.status(400).json({ error: e.message }); }

  // Optional assertions
  const a = pickAssertions(req.body);

  const { rows } = await query(
    `INSERT INTO endpoints
       (user_id, name, url, method, headers, body, interval_seconds, threshold_ms,
        expected_status, assert_contains, assert_json_path, assert_json_equals, tag)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     RETURNING *`,
    [req.user.id, name || url, url, method.toUpperCase(), headers, body, interval_seconds, threshold_ms,
     a.expected_status, a.assert_contains, a.assert_json_path, a.assert_json_equals, tag || null]
  );

  // Schedule recurring checks + kick off an immediate one
  const { monitorNow, scheduleEndpoint } = require('../services/monitor');
  scheduleEndpoint(rows[0]);
  monitorNow(rows[0]).catch(console.error);

  res.status(201).json({ endpoint: rows[0] });
}));

// Normalize assertion fields from a request body (empty string -> null).
function pickAssertions(body) {
  const out = {};
  for (const f of ASSERT_FIELDS) {
    let v = body[f];
    if (v === '' || v === undefined) v = null;
    if (f === 'expected_status' && v != null) v = parseInt(v) || null;
    out[f] = v;
  }
  return out;
}

// GET /endpoints/:id
router.get('/:id', auth, asyncHandler(async (req, res) => {
  const { rows } = await query(
    'SELECT * FROM endpoints WHERE id = $1 AND user_id = $2',
    [req.params.id, req.user.id]
  );
  if (!rows.length) return res.status(404).json({ error: 'Endpoint not found' });
  res.json({ endpoint: rows[0] });
}));

// PUT /endpoints/:id
router.put('/:id', auth, asyncHandler(async (req, res) => {
  const { name, url, method, headers, body, interval_seconds, threshold_ms, is_active, tag } = req.body;
  const plan = planOf(req.user.plan);

  // Plan limit: minimum interval (only when changing it)
  if (interval_seconds != null && interval_seconds < plan.minInterval) {
    return res.status(403).json({
      error: `Your ${req.user.plan} plan checks at most every ${plan.minInterval}s. Upgrade for faster checks.`,
      upgrade: true,
    });
  }

  // SSRF guard when the URL is being changed
  if (url) {
    try { await assertSafeUrl(url); }
    catch (e) { return res.status(400).json({ error: e.message }); }
  }

  const a = pickAssertions(req.body);
  // For assertions, only overwrite a field if the key was present in the body.
  const has = (f) => Object.prototype.hasOwnProperty.call(req.body, f);

  const { rows } = await query(
    `UPDATE endpoints
     SET name=COALESCE($1,name), url=COALESCE($2,url), method=COALESCE($3,method),
         headers=COALESCE($4,headers), body=COALESCE($5,body),
         interval_seconds=COALESCE($6,interval_seconds),
         threshold_ms=COALESCE($7,threshold_ms),
         is_active=COALESCE($8,is_active),
         tag = CASE WHEN $19 THEN $20 ELSE tag END,
         expected_status   = CASE WHEN $11 THEN $12 ELSE expected_status END,
         assert_contains    = CASE WHEN $13 THEN $14 ELSE assert_contains END,
         assert_json_path   = CASE WHEN $15 THEN $16 ELSE assert_json_path END,
         assert_json_equals = CASE WHEN $17 THEN $18 ELSE assert_json_equals END
     WHERE id=$9 AND user_id=$10
     RETURNING *`,
    [name, url, method, headers, body, interval_seconds, threshold_ms, is_active, req.params.id, req.user.id,
     has('expected_status'), a.expected_status,
     has('assert_contains'), a.assert_contains,
     has('assert_json_path'), a.assert_json_path,
     has('assert_json_equals'), a.assert_json_equals,
     has('tag'), (tag === '' ? null : tag)]
  );
  if (!rows.length) return res.status(404).json({ error: 'Endpoint not found' });

  // Re-schedule with the new config (handles interval change + pause/resume)
  const { scheduleEndpoint, stopMonitor } = require('../services/monitor');
  if (rows[0].is_active) scheduleEndpoint(rows[0]);
  else stopMonitor(rows[0].id);

  res.json({ endpoint: rows[0] });
}));

// DELETE /endpoints/:id
router.delete('/:id', auth, asyncHandler(async (req, res) => {
  const { rowCount } = await query(
    'DELETE FROM endpoints WHERE id = $1 AND user_id = $2',
    [req.params.id, req.user.id]
  );
  if (!rowCount) return res.status(404).json({ error: 'Endpoint not found' });

  // Stop its recurring monitor
  const { stopMonitor } = require('../services/monitor');
  stopMonitor(req.params.id);

  res.json({ message: 'Endpoint deleted' });
}));

// GET /endpoints/:id/checks — response time history
router.get('/:id/checks', auth, asyncHandler(async (req, res) => {
  const { hours = 24, limit = 288 } = req.query;

  const { rows } = await query(
    `SELECT status, response_ms, status_code, checked_at
     FROM checks
     WHERE endpoint_id = $1
       AND checked_at > NOW() - ($2 || ' hours')::INTERVAL
     ORDER BY checked_at DESC
     LIMIT $3`,
    [req.params.id, parseInt(hours), parseInt(limit)]
  );
  res.json({ checks: rows });
}));

module.exports = router;
