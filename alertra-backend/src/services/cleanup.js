// src/services/cleanup.js — daily data-retention cleanup.
// Deletes check rows older than each plan's retention window so the DB
// doesn't grow without bound.
const cron = require('node-cron');
const { query } = require('../config/db');
const { PLANS } = require('../config/plans');

async function runCleanup() {
  let total = 0;
  for (const [plan, cfg] of Object.entries(PLANS)) {
    const { rowCount } = await query(
      `DELETE FROM checks c
       USING endpoints e, users u
       WHERE c.endpoint_id = e.id
         AND e.user_id = u.id
         AND u.plan = $1
         AND c.checked_at < NOW() - ($2 || ' days')::interval`,
      [plan, cfg.retentionDays]
    );
    total += rowCount;
  }
  // Also drop resolved alerts older than 90 days (max retention).
  await query(`DELETE FROM alerts WHERE resolved_at IS NOT NULL AND resolved_at < NOW() - INTERVAL '90 days'`);
  if (total) console.log(`🧹 Retention cleanup: removed ${total} old check rows`);
  return total;
}

// Schedule daily at 03:00 server time.
function startCleanup() {
  cron.schedule('0 3 * * *', () => {
    runCleanup().catch(err => console.error('❌ Cleanup failed:', err.message));
  });
  console.log('🧹 Retention cleanup scheduled (daily 03:00)');
}

module.exports = { startCleanup, runCleanup };
