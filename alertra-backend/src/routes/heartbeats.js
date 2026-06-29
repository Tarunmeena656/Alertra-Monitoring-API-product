// src/routes/heartbeats.js — dead-man's-switch monitoring
const router = require('express').Router();
const crypto = require('crypto');
const { query } = require('../config/db');
const { auth } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');

// GET /heartbeats — list with computed "expected by" info
router.get('/', auth, asyncHandler(async (req, res) => {
  const { rows } = await query(
    `SELECT * FROM heartbeats WHERE user_id = $1 ORDER BY created_at DESC`,
    [req.user.id]
  );
  res.json({ heartbeats: rows });
}));

// POST /heartbeats — create a new heartbeat monitor
router.post('/', auth, asyncHandler(async (req, res) => {
  const { name, period_seconds = 3600, grace_seconds = 300 } = req.body;
  if (!name) return res.status(400).json({ error: 'name is required' });
  if (period_seconds < 60) return res.status(400).json({ error: 'period must be at least 60 seconds' });

  const token = crypto.randomBytes(16).toString('hex');
  const { rows } = await query(
    `INSERT INTO heartbeats (user_id, name, token, period_seconds, grace_seconds)
     VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [req.user.id, name, token, period_seconds, grace_seconds]
  );
  res.status(201).json({ heartbeat: rows[0] });
}));

// DELETE /heartbeats/:id
router.delete('/:id', auth, asyncHandler(async (req, res) => {
  const { rowCount } = await query(
    'DELETE FROM heartbeats WHERE id = $1 AND user_id = $2',
    [req.params.id, req.user.id]
  );
  if (!rowCount) return res.status(404).json({ error: 'Heartbeat not found' });
  res.json({ message: 'Heartbeat deleted' });
}));

module.exports = router;
