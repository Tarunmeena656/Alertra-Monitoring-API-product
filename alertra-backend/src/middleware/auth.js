// src/middleware/auth.js
const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../config/env');
const { query } = require('../config/db');

const auth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, JWT_SECRET);

    // Verify user still exists
    const { rows } = await query(
      'SELECT id, name, email, plan FROM users WHERE id = $1',
      [decoded.userId]
    );

    if (!rows.length) {
      return res.status(401).json({ error: 'User not found' });
    }

    req.user = rows[0];
    next();
  } catch (err) {
    if (err.name === 'JsonWebTokenError') {
      return res.status(401).json({ error: 'Invalid token' });
    }
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Token expired' });
    }
    next(err);
  }
};

// Plan guard — ensure user is on required plan or higher
const requirePlan = (...plans) => (req, res, next) => {
  const hierarchy = { starter: 0, growth: 1, pro: 2 };
  const userLevel = hierarchy[req.user.plan] ?? 0;
  const minLevel = Math.min(...plans.map(p => hierarchy[p] ?? 99));
  if (userLevel < minLevel) {
    return res.status(403).json({
      error: `This feature requires the ${plans[0]} plan or higher`,
      upgrade: true,
    });
  }
  next();
};

module.exports = { auth, requirePlan };
