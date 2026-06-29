// src/routes/maintenance.js — planned maintenance windows (mute alerts)
const router = require('express').Router();
const { query } = require('../config/db');
const { auth } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');

// GET /maintenance — list windows (with endpoint name)
router.get('/', auth, asyncHandler(async (req, res) => {
  const { rows } = await query(
    `SELECT m.*, e.name AS endpoint_name
     FROM maintenance_windows m
     LEFT JOIN endpoints e ON e.id = m.endpoint_id
     WHERE m.user_id = $1
     ORDER BY m.starts_at DESC LIMIT 50`,
    [req.user.id]
  );
  res.json({ windows: rows });
}));

// POST /maintenance — schedule a window
router.post('/', auth, asyncHandler(async (req, res) => {
  const { endpoint_id, reason, starts_at, ends_at } = req.body;
  if (!starts_at || !ends_at) {
    return res.status(400).json({ error: 'starts_at and ends_at are required' });
  }
  if (new Date(ends_at) <= new Date(starts_at)) {
    return res.status(400).json({ error: 'ends_at must be after starts_at' });
  }
  const { rows } = await query(
    `INSERT INTO maintenance_windows (user_id, endpoint_id, reason, starts_at, ends_at)
     VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [req.user.id, endpoint_id || null, reason || null, starts_at, ends_at]
  );
  res.status(201).json({ window: rows[0] });
}));

// DELETE /maintenance/:id
router.delete('/:id', auth, asyncHandler(async (req, res) => {
  const { rowCount } = await query(
    'DELETE FROM maintenance_windows WHERE id = $1 AND user_id = $2',
    [req.params.id, req.user.id]
  );
  if (!rowCount) return res.status(404).json({ error: 'Window not found' });
  res.json({ message: 'Maintenance window removed' });
}));

module.exports = router;
