// src/services/heartbeat.js — dead-man's-switch checker
const cron = require('node-cron');
const { query } = require('../config/db');
const { sendAlert } = require('./alerter');

// Record a ping (called by the public /ping/:token route). Returns the heartbeat or null.
async function recordPing(token) {
  const { rows } = await query(
    `UPDATE heartbeats SET last_ping_at = NOW(),
       status = 'up'
     WHERE token = $1 AND is_active = true
     RETURNING *`,
    [token]
  );
  if (!rows.length) return null;
  const hb = rows[0];

  // If it was previously down, resolve the open heartbeat alert + recovery
  await query(
    `UPDATE alerts SET resolved_at = NOW()
     WHERE user_id = $1 AND type = 'heartbeat' AND resolved_at IS NULL
       AND metadata->>'heartbeat_id' = $2`,
    [hb.user_id, hb.id]
  );
  return hb;
}

// Cron: flag heartbeats that missed their window.
async function checkOverdue() {
  const { rows } = await query(
    `SELECT * FROM heartbeats
     WHERE is_active = true AND status <> 'down' AND last_ping_at IS NOT NULL
       AND last_ping_at < NOW() - ((period_seconds + grace_seconds) || ' seconds')::interval`
  );
  for (const hb of rows) {
    await query(`UPDATE heartbeats SET status = 'down' WHERE id = $1`, [hb.id]);

    const alert = {
      type: 'heartbeat',
      severity: 'critical',
      message: `💔 Heartbeat "${hb.name}" missed — no ping in over ${Math.round(hb.period_seconds / 60)} min`,
      metadata: { heartbeat_id: hb.id, period_seconds: hb.period_seconds, last_ping_at: hb.last_ping_at },
    };
    // dedup: one open heartbeat alert per monitor
    const { rows: existing } = await query(
      `SELECT id FROM alerts WHERE type='heartbeat' AND resolved_at IS NULL
         AND metadata->>'heartbeat_id' = $1 LIMIT 1`,
      [hb.id]
    );
    if (!existing.length) {
      await query(
        `INSERT INTO alerts (endpoint_id, user_id, type, severity, message, metadata)
         VALUES (NULL, $1, $2, $3, $4, $5)`,
        [hb.user_id, alert.type, alert.severity, alert.message, JSON.stringify(alert.metadata)]
      );
      await sendAlert({ user_id: hb.user_id, url: `heartbeat:${hb.name}`, name: hb.name, id: null }, alert);
    }
  }
  return rows.length;
}

function startHeartbeatChecker() {
  cron.schedule('* * * * *', () => {
    checkOverdue().catch(err => console.error('❌ Heartbeat check failed:', err.message));
  });
  console.log('💓 Heartbeat checker scheduled (every minute)');
}

module.exports = { recordPing, checkOverdue, startHeartbeatChecker };
