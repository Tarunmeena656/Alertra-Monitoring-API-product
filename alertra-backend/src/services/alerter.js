// src/services/alerter.js
const nodemailer = require('nodemailer');
const axios = require('axios');
const { query } = require('../config/db');
const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, FROM_EMAIL } = require('../config/env');
const { planOf } = require('../config/plans');

// ── EMAIL TRANSPORT ────────────────────────────────────────────
const transporter = nodemailer.createTransport({
  host: SMTP_HOST,
  port: SMTP_PORT,
  secure: SMTP_PORT === 465,
  auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
});

// ── MAIN ALERT DISPATCHER ──────────────────────────────────────
async function sendAlert(endpoint, alert) {
  if (!alert) return;

  // Get user notification settings + plan
  const { rows } = await query(
    `SELECT u.email, u.name, u.plan, ns.*
     FROM users u
     LEFT JOIN notification_settings ns ON ns.user_id = u.id
     WHERE u.id = $1`,
    [endpoint.user_id]
  );

  if (!rows.length) return;
  const settings = rows[0];
  const plan = planOf(settings.plan);

  // Check quiet hours
  if (isQuietHour(settings)) {
    console.log(`🔕 Alert suppressed (quiet hours) for ${endpoint.url}`);
    return;
  }

  // Check active maintenance window (endpoint-specific or account-wide)
  const { rows: mw } = await query(
    `SELECT 1 FROM maintenance_windows
     WHERE user_id = $1 AND (endpoint_id = $2 OR endpoint_id IS NULL)
       AND NOW() BETWEEN starts_at AND ends_at LIMIT 1`,
    [endpoint.user_id, endpoint.id || null]
  );
  if (mw.length) {
    console.log(`🔧 Alert suppressed (maintenance window) for ${endpoint.url}`);
    return;
  }

  const promises = [];

  // Email alert
  if (settings.email_enabled !== false) {
    promises.push(sendEmail(settings.email, settings.name, endpoint, alert));
  }

  // Slack alert (Growth plan and up)
  if (settings.slack_enabled && settings.slack_webhook && plan.slack) {
    promises.push(sendSlack(settings.slack_webhook, endpoint, alert));
  }

  // Discord alert (Growth plan and up)
  if (settings.discord_enabled && settings.discord_webhook && plan.slack) {
    promises.push(sendDiscord(settings.discord_webhook, endpoint, alert));
  }

  // Generic outgoing webhook (any plan)
  if (settings.webhook_enabled && settings.webhook_url) {
    promises.push(sendWebhook(settings.webhook_url, endpoint, alert));
  }

  // PagerDuty (Pro plan only)
  if (settings.pagerduty_key && plan.pagerduty) {
    promises.push(sendPagerDuty(settings.pagerduty_key, endpoint, alert));
  }

  await Promise.allSettled(promises);
  console.log(`📣 Alert sent [${alert.type}]: ${endpoint.url}`);
}

// ── EMAIL ──────────────────────────────────────────────────────
async function sendEmail(to, name, endpoint, alert) {
  const severityColor = {
    critical: '#EF4444',
    warning:  '#F59E0B',
    info:     '#10B981',
  }[alert.severity] || '#3B82F6';

  const html = `
  <div style="font-family:Inter,sans-serif;max-width:600px;margin:0 auto;background:#060B14;color:#E2E8F0;border-radius:12px;overflow:hidden">
    <div style="background:#0D1520;padding:24px 32px;border-bottom:3px solid ${severityColor}">
      <h1 style="margin:0;font-size:20px;color:#fff">
        <span style="color:${severityColor}">ALERTRA</span> — API Alert
      </h1>
    </div>
    <div style="padding:32px">
      <p style="font-size:16px;margin-bottom:24px">${alert.message}</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px">
        <tr style="border-bottom:1px solid #1C2D42">
          <td style="padding:10px 0;color:#64748B">Endpoint</td>
          <td style="padding:10px 0;font-family:monospace">${endpoint.url}</td>
        </tr>
        <tr style="border-bottom:1px solid #1C2D42">
          <td style="padding:10px 0;color:#64748B">Type</td>
          <td style="padding:10px 0;color:${severityColor};text-transform:uppercase;font-weight:600">${alert.type}</td>
        </tr>
        ${alert.metadata?.response_ms ? `
        <tr style="border-bottom:1px solid #1C2D42">
          <td style="padding:10px 0;color:#64748B">Response Time</td>
          <td style="padding:10px 0;font-family:monospace">${alert.metadata.response_ms}ms</td>
        </tr>` : ''}
        ${alert.metadata?.baseline_ms ? `
        <tr>
          <td style="padding:10px 0;color:#64748B">Baseline</td>
          <td style="padding:10px 0;font-family:monospace">${alert.metadata.baseline_ms}ms</td>
        </tr>` : ''}
      </table>
      <div style="margin-top:28px;text-align:center">
        <a href="https://alertra.io/dashboard" style="background:#3B82F6;color:#fff;padding:12px 28px;border-radius:8px;text-decoration:none;font-weight:600;font-size:14px">
          View Dashboard →
        </a>
      </div>
    </div>
    <div style="padding:16px 32px;background:#0D1520;text-align:center;font-size:12px;color:#64748B">
      Alertra — Built by Tarun Meena &nbsp;|&nbsp;
      <a href="https://alertra.io/settings" style="color:#3B82F6">Manage alerts</a>
    </div>
  </div>`;

  await transporter.sendMail({
    from: `"Alertra" <${FROM_EMAIL}>`,
    to,
    subject: `[Alertra] ${alert.severity.toUpperCase()}: ${alert.type} — ${endpoint.name || endpoint.url}`,
    html,
  });
}

// ── SLACK ──────────────────────────────────────────────────────
async function sendSlack(webhookUrl, endpoint, alert) {
  const emoji = {
    down: '🔴', slow: '🟡', regression: '📉',
    anomaly: '⚡', recovery: '🟢',
  }[alert.type] || '🔔';

  const color = {
    critical: '#EF4444', warning: '#F59E0B', info: '#10B981',
  }[alert.severity] || '#3B82F6';

  const fields = Object.entries(alert.metadata || {}).map(([k, v]) => ({
    type: 'mrkdwn',
    text: `*${k.replace(/_/g,' ')}*\n\`${v}\``,
  }));

  await axios.post(webhookUrl, {
    text: `${emoji} *Alertra Alert*`,
    attachments: [{
      color,
      blocks: [
        { type: 'section', text: { type: 'mrkdwn', text: `*${alert.message}*` } },
        { type: 'section', fields: [
          { type: 'mrkdwn', text: `*Endpoint*\n\`${endpoint.url}\`` },
          { type: 'mrkdwn', text: `*Severity*\n${alert.severity.toUpperCase()}` },
          ...fields,
        ]},
        { type: 'actions', elements: [{
          type: 'button', text: { type: 'plain_text', text: 'View Dashboard' },
          url: 'https://alertra.io/dashboard', style: 'primary',
        }]},
      ],
    }],
  });
}

// ── DISCORD ─────────────────────────────────────────────────────
async function sendDiscord(webhookUrl, endpoint, alert) {
  const color = { critical: 0xEF4444, warning: 0xF59E0B, info: 0x10B981 }[alert.severity] || 0x3B82F6;
  await axios.post(webhookUrl, {
    username: 'Alertra',
    embeds: [{
      title: `${alert.type.toUpperCase()} — ${endpoint.name || endpoint.url}`,
      description: alert.message,
      color,
      fields: [
        { name: 'Endpoint', value: endpoint.url, inline: false },
        { name: 'Severity', value: alert.severity.toUpperCase(), inline: true },
      ],
      timestamp: new Date().toISOString(),
    }],
  });
}

// ── GENERIC OUTGOING WEBHOOK ─────────────────────────────────────
async function sendWebhook(url, endpoint, alert) {
  await axios.post(url, {
    source: 'alertra',
    type: alert.type,
    severity: alert.severity,
    message: alert.message,
    endpoint: { name: endpoint.name, url: endpoint.url },
    metadata: alert.metadata || {},
    timestamp: new Date().toISOString(),
  }, { timeout: 8000 });
}

// ── PAGERDUTY (Events API v2) ────────────────────────────────────
async function sendPagerDuty(routingKey, endpoint, alert) {
  await axios.post('https://events.pagerduty.com/v2/enqueue', {
    routing_key: routingKey,
    event_action: alert.type === 'recovery' ? 'resolve' : 'trigger',
    dedup_key: `alertra-${endpoint.id || endpoint.url}-${alert.type}`,
    payload: {
      summary: alert.message,
      source: endpoint.url,
      severity: alert.severity === 'critical' ? 'critical' : 'warning',
      custom_details: alert.metadata || {},
    },
  }, { timeout: 8000 });
}

// ── QUIET HOURS ────────────────────────────────────────────────
function isQuietHour(settings) {
  if (!settings.quiet_hours_start || !settings.quiet_hours_end) return false;
  const hour = new Date().getHours();
  const { quiet_hours_start: start, quiet_hours_end: end } = settings;
  if (start <= end) return hour >= start && hour < end;
  return hour >= start || hour < end; // overnight range
}

module.exports = { sendAlert };
