// src/routes/webhooks.js
const router = require('express').Router();
const { query } = require('../config/db');
const { auth } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');

// POST /webhooks/deploy — mark a deployment (correlate with regressions)
router.post('/deploy', auth, asyncHandler(async (req, res) => {
  const { service, version, deployed_by } = req.body;

  const { rows } = await query(
    `INSERT INTO deploys (user_id, service, version, deployed_by)
     VALUES ($1,$2,$3,$4) RETURNING *`,
    [req.user.id, service, version, deployed_by || req.user.name]
  );

  res.status(201).json({ deploy: rows[0] });
}));

// GET /webhooks/deploys — list recent deploys
router.get('/deploys', auth, asyncHandler(async (req, res) => {
  const { rows } = await query(
    `SELECT * FROM deploys WHERE user_id = $1
     ORDER BY deployed_at DESC LIMIT 20`,
    [req.user.id]
  );
  res.json({ deploys: rows });
}));

// POST /webhooks/github — GitHub Actions integration
// Usage: curl -X POST https://api.alertra.io/webhooks/github \
//   -H "Authorization: Bearer <token>" \
//   -d '{"ref":"refs/heads/main","repository":{"name":"my-api"}}'
router.post('/github', auth, asyncHandler(async (req, res) => {
  const { ref, repository, head_commit } = req.body;
  const branch = ref?.replace('refs/heads/', '') || 'unknown';

  const { rows } = await query(
    `INSERT INTO deploys (user_id, service, version, deployed_by)
     VALUES ($1,$2,$3,$4) RETURNING *`,
    [req.user.id, repository?.name, head_commit?.id?.slice(0,7), `GitHub/${branch}`]
  );

  res.status(201).json({ deploy: rows[0], message: 'Deploy marker recorded' });
}));

module.exports = router;
