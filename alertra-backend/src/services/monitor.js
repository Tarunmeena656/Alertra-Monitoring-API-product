// src/services/monitor.js
const axios = require('axios');
const tls = require('tls');
const cron = require('node-cron');
const { query } = require('../config/db');
const { detectAnomaly } = require('./anomaly');
const { sendAlert } = require('./alerter');
const { updateBaseline } = require('./baseline');

// Track active cron jobs per endpoint
const jobs = new Map();

// ── SINGLE CHECK ─────────────────────────────────────────────
async function checkEndpoint(endpoint) {
  const start = Date.now();
  let status = 'error', response_ms = null, status_code = null, error_message = null;

  try {
    const resp = await axios({
      method: endpoint.method.toLowerCase(),
      url: endpoint.url,
      headers: endpoint.headers || {},
      data: endpoint.body || undefined,
      timeout: endpoint.timeout_ms || 10000,
      validateStatus: () => true, // don't throw on 4xx/5xx
    });

    response_ms = Date.now() - start;
    status_code = resp.status;
    status = resp.status < 400 ? 'up' : 'down';

    // Advanced assertions: a 2xx that fails an assertion counts as down.
    if (status === 'up') {
      const failed = evaluateAssertions(endpoint, resp);
      if (failed) { status = 'down'; error_message = failed; }
    }

  } catch (err) {
    response_ms = Date.now() - start;
    if (err.code === 'ECONNABORTED') {
      status = 'timeout';
      error_message = `Timed out after ${endpoint.timeout_ms}ms`;
    } else {
      status = 'error';
      error_message = err.message;
    }
  }

  // Save check result
  const { rows } = await query(
    `INSERT INTO checks (endpoint_id, status, response_ms, status_code, error_message)
     VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [endpoint.id, status, response_ms, status_code, error_message]
  );
  const check = rows[0];

  // Update baseline with new data point
  if (status === 'up') {
    await updateBaseline(endpoint.id, response_ms);
  }

  // Run anomaly detection
  const anomaly = await detectAnomaly(endpoint, check);
  if (anomaly) {
    await sendAlert(endpoint, anomaly);
  }

  // Check for recovery (was down, now up)
  await checkRecovery(endpoint, status);

  // SSL certificate expiry (https only) — fire-and-forget
  if (endpoint.url && endpoint.url.startsWith('https://')) {
    checkSslExpiry(endpoint).catch(() => {});
  }

  return check;
}

// ── SSL CERTIFICATE EXPIRY ────────────────────────────────────
const SSL_WARN_DAYS = 14;

function getCertExpiry(hostname, port = 443) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    try {
      const socket = tls.connect({ host: hostname, port, servername: hostname, timeout: 8000 }, () => {
        const cert = socket.getPeerCertificate();
        socket.end();
        finish(cert && cert.valid_to ? new Date(cert.valid_to) : null);
      });
      socket.on('error', () => finish(null));
      socket.on('timeout', () => { socket.destroy(); finish(null); });
    } catch { finish(null); }
  });
}

async function checkSslExpiry(endpoint) {
  const host = new URL(endpoint.url).hostname;
  const expiry = await getCertExpiry(host);
  if (!expiry) return;

  await query('UPDATE endpoints SET ssl_expires_at = $1 WHERE id = $2', [expiry, endpoint.id]);

  const daysLeft = Math.floor((expiry.getTime() - Date.now()) / 86400000);
  if (daysLeft > SSL_WARN_DAYS) return;

  // dedup: one SSL alert per endpoint per 12h
  const { rows } = await query(
    `SELECT id FROM alerts WHERE endpoint_id = $1 AND type = 'ssl'
       AND resolved_at IS NULL AND created_at > NOW() - INTERVAL '12 hours' LIMIT 1`,
    [endpoint.id]
  );
  if (rows.length) return;

  const alert = {
    type: 'ssl',
    severity: daysLeft <= 3 ? 'critical' : 'warning',
    message: `🔒 TLS certificate for ${endpoint.name || endpoint.url} expires in ${daysLeft} day(s)`,
    metadata: { days_left: daysLeft, expires_at: expiry.toISOString() },
  };
  await query(
    `INSERT INTO alerts (endpoint_id, user_id, type, severity, message, metadata)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [endpoint.id, endpoint.user_id, alert.type, alert.severity, alert.message, JSON.stringify(alert.metadata)]
  );
  await sendAlert(endpoint, alert);
}

// ── ASSERTIONS ────────────────────────────────────────────────
// Returns a failure reason string, or null if all assertions pass.
function evaluateAssertions(endpoint, resp) {
  if (endpoint.expected_status != null && resp.status !== endpoint.expected_status) {
    return `Expected status ${endpoint.expected_status}, got ${resp.status}`;
  }

  if (endpoint.assert_contains) {
    const text = typeof resp.data === 'string' ? resp.data : JSON.stringify(resp.data ?? '');
    if (!text.includes(endpoint.assert_contains)) {
      return `Body did not contain "${endpoint.assert_contains}"`;
    }
  }

  if (endpoint.assert_json_path && endpoint.assert_json_equals != null) {
    const actual = getJsonPath(resp.data, endpoint.assert_json_path);
    if (String(actual) !== String(endpoint.assert_json_equals)) {
      return `JSON ${endpoint.assert_json_path} = "${actual}", expected "${endpoint.assert_json_equals}"`;
    }
  }

  return null;
}

// Walk a dot-path (e.g. "data.items.0.status") into a parsed JSON value.
function getJsonPath(obj, path) {
  return path.split('.').reduce((acc, key) => (acc == null ? acc : acc[key]), obj);
}

// ── RECOVERY DETECTION ────────────────────────────────────────
async function checkRecovery(endpoint, currentStatus) {
  // Get previous check
  const { rows } = await query(
    `SELECT status FROM checks
     WHERE endpoint_id = $1
     ORDER BY checked_at DESC LIMIT 2`,
    [endpoint.id]
  );

  if (rows.length >= 2 && rows[1].status !== 'up' && currentStatus === 'up') {
    // Was down, now recovered — resolve open alerts
    await query(
      `UPDATE alerts SET resolved_at = NOW()
       WHERE endpoint_id = $1 AND resolved_at IS NULL AND type != 'recovery'`,
      [endpoint.id]
    );

    // Get user for alert
    const { rows: epRows } = await query(
      'SELECT * FROM endpoints WHERE id = $1', [endpoint.id]
    );
    if (epRows.length) {
      await sendAlert(epRows[0], {
        type: 'recovery',
        severity: 'info',
        message: `✅ ${endpoint.name || endpoint.url} has recovered`,
        metadata: {},
      });
    }
  }
}

// ── SCHEDULE A SINGLE ENDPOINT ────────────────────────────────
function scheduleEndpoint(endpoint) {
  // Cancel existing job if any
  if (jobs.has(endpoint.id)) {
    jobs.get(endpoint.id).destroy();
  }

  if (!endpoint.is_active) return;

  // Convert interval_seconds to cron expression
  const secs = endpoint.interval_seconds || 60;
  let cronExpr;
  if (secs < 60) {
    cronExpr = `*/${secs} * * * * *`; // every N seconds
  } else {
    const mins = Math.floor(secs / 60);
    cronExpr = `*/${mins} * * * *`;   // every N minutes
  }

  const job = cron.schedule(cronExpr, () => {
    checkEndpoint(endpoint).catch(err =>
      console.error(`❌ Check failed [${endpoint.url}]:`, err.message)
    );
  });

  jobs.set(endpoint.id, job);
  console.log(`📡 Scheduled [${endpoint.name || endpoint.url}] every ${secs}s`);
}

// ── IMMEDIATE CHECK (called on endpoint creation) ─────────────
async function monitorNow(endpoint) {
  return checkEndpoint(endpoint);
}

// ── START ALL MONITORS ON BOOT ────────────────────────────────
async function startAllMonitors() {
  const { rows } = await query(
    'SELECT * FROM endpoints WHERE is_active = true'
  );

  console.log(`🚀 Starting monitors for ${rows.length} endpoints...`);
  rows.forEach(scheduleEndpoint);
}

// ── STOP A MONITOR ────────────────────────────────────────────
function stopMonitor(endpointId) {
  if (jobs.has(endpointId)) {
    jobs.get(endpointId).destroy();
    jobs.delete(endpointId);
    console.log(`🛑 Stopped monitor for endpoint ${endpointId}`);
  }
}

module.exports = { startAllMonitors, scheduleEndpoint, stopMonitor, monitorNow, evaluateAssertions, getJsonPath };
