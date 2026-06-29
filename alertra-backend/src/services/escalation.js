// src/services/escalation.js — re-alert critical alerts left unacknowledged.
const cron = require('node-cron');
const { query } = require('../config/db');
const { sendAlert } = require('./alerter');

async function runEscalation() {
  const { rows } = await query(
    `SELECT a.*, ns.escalation_minutes, ns.escalation_email,
            e.url AS endpoint_url, e.name AS endpoint_name
     FROM alerts a
     JOIN notification_settings ns ON ns.user_id = a.user_id
     LEFT JOIN endpoints e ON e.id = a.endpoint_id
     WHERE a.severity = 'critical'
       AND a.resolved_at IS NULL
       AND a.acknowledged_at IS NULL
       AND a.escalated_at IS NULL
       AND ns.escalation_minutes IS NOT NULL
       AND a.created_at < NOW() - (ns.escalation_minutes || ' minutes')::interval`
  );

  for (const a of rows) {
    await query(`UPDATE alerts SET escalated_at = NOW() WHERE id = $1`, [a.id]);
    const to = a.escalation_email ? ` → ${a.escalation_email}` : '';
    await sendAlert(
      { user_id: a.user_id, id: a.endpoint_id, url: a.endpoint_url || 'alert', name: a.endpoint_name || 'Alert' },
      {
        type: a.type,
        severity: 'critical',
        message: `⏫ ESCALATED (unacknowledged ${a.escalation_minutes}m)${to}: ${a.message}`,
        metadata: { escalated_from: a.id },
      }
    );
  }
  return rows.length;
}

function startEscalation() {
  cron.schedule('* * * * *', () => {
    runEscalation().catch(err => console.error('❌ Escalation failed:', err.message));
  });
  console.log('⏫ Escalation checker scheduled (every minute)');
}

module.exports = { startEscalation, runEscalation };
