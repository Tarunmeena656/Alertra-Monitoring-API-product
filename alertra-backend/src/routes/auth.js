// src/routes/auth.js
const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const { query } = require('../config/db');
const { JWT_SECRET, JWT_EXPIRES, RATE_LIMIT_WINDOW_MS, RATE_LIMIT_MAX } = require('../config/env');
const { asyncHandler } = require('../middleware/errorHandler');
const { auth } = require('../middleware/auth');

// Throttle auth attempts to slow brute-force / credential-stuffing.
const authLimiter = rateLimit({
  windowMs: RATE_LIMIT_WINDOW_MS,
  max: RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts — please try again later.' },
});

const signToken = (userId) =>
  jwt.sign({ userId }, JWT_SECRET, { expiresIn: JWT_EXPIRES });

// POST /auth/register
router.post('/register', authLimiter, asyncHandler(async (req, res) => {
  const { name, email, password } = req.body;

  if (!name || !email || !password) {
    return res.status(400).json({ error: 'name, email and password are required' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }

  const hashed = await bcrypt.hash(password, 12);

  const { rows } = await query(
    `INSERT INTO users (name, email, password)
     VALUES ($1, $2, $3)
     RETURNING id, name, email, plan, created_at`,
    [name.trim(), email.toLowerCase().trim(), hashed]
  );

  const user = rows[0];

  // Create default notification settings
  await query(
    'INSERT INTO notification_settings (user_id) VALUES ($1)',
    [user.id]
  );

  res.status(201).json({
    token: signToken(user.id),
    user: { id: user.id, name: user.name, email: user.email, plan: user.plan },
  });
}));

// POST /auth/login
router.post('/login', authLimiter, asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'email and password are required' });
  }

  const { rows } = await query(
    'SELECT * FROM users WHERE email = $1',
    [email.toLowerCase().trim()]
  );

  if (!rows.length || !(await bcrypt.compare(password, rows[0].password))) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  const user = rows[0];
  res.json({
    token: signToken(user.id),
    user: { id: user.id, name: user.name, email: user.email, plan: user.plan },
  });
}));

// GET /auth/me
router.get('/me', auth, asyncHandler(async (req, res) => {
  res.json({ user: req.user });
}));

// PUT /auth/password
router.put('/password', auth, asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;

  const { rows } = await query('SELECT password FROM users WHERE id = $1', [req.user.id]);
  if (!(await bcrypt.compare(currentPassword, rows[0].password))) {
    return res.status(401).json({ error: 'Current password is incorrect' });
  }
  if (newPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters' });
  }

  const hashed = await bcrypt.hash(newPassword, 12);
  await query('UPDATE users SET password = $1 WHERE id = $2', [hashed, req.user.id]);
  res.json({ message: 'Password updated' });
}));

module.exports = router;
