// src/index.js
const path = require('path');
const express = require('express');
const cors = require('cors');
const { PORT, isDev } = require('./config/env');
const { errorHandler } = require('./middleware/errorHandler');
const { startAllMonitors } = require('./services/monitor');
const { startCleanup } = require('./services/cleanup');
const { startHeartbeatChecker } = require('./services/heartbeat');
const { startEscalation } = require('./services/escalation');

// Routes
const authRoutes      = require('./routes/auth');
const endpointRoutes  = require('./routes/endpoints');
const alertRoutes     = require('./routes/alerts');
const dashboardRoutes = require('./routes/dashboard');
const webhookRoutes   = require('./routes/webhooks');
const publicRoutes    = require('./routes/public');
const maintenanceRoutes = require('./routes/maintenance');
const billingRoutes   = require('./routes/billing');
const heartbeatRoutes = require('./routes/heartbeats');

const app = express();

// ── MIDDLEWARE ────────────────────────────────────────────────
app.use(cors({
  origin: isDev() ? '*' : ['https://alertra.io', 'https://www.alertra.io'],
  credentials: true,
}));
app.use(express.json({
  limit: '1mb',
  verify: (req, _res, buf) => { req.rawBody = buf; }, // for Stripe webhook signature
}));
app.use(express.urlencoded({ extended: true }));

// Request logger (dev only)
if (isDev()) {
  app.use((req, _res, next) => {
    console.log(`${new Date().toISOString()} ${req.method} ${req.path}`);
    next();
  });
}

// ── HEALTH CHECK ──────────────────────────────────────────────
app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    app: 'Alertra API',
    version: '1.0.0',
    time: new Date().toISOString(),
  });
});

// ── API ROUTES ────────────────────────────────────────────────
app.use('/auth',       authRoutes);
app.use('/endpoints',  endpointRoutes);
app.use('/alerts',     alertRoutes);
app.use('/dashboard',  dashboardRoutes);
app.use('/webhooks',   webhookRoutes);
app.use('/public',      publicRoutes);
app.use('/maintenance', maintenanceRoutes);
app.use('/billing',     billingRoutes);
app.use('/heartbeats',  heartbeatRoutes);

// ── SERVE FRONTEND ────────────────────────────────────────────
// The whole app ships as one deployable service: API + static UI.
const FRONTEND_DIR = path.join(__dirname, '..', '..', 'alertra-frontend');
app.use(express.static(FRONTEND_DIR));
app.get('/', (_req, res) => res.sendFile(path.join(FRONTEND_DIR, 'index.html')));

// 404 (API only — anything not matched above)
app.use((_req, res) => res.status(404).json({ error: 'Route not found' }));

// Global error handler
app.use(errorHandler);

// ── START ─────────────────────────────────────────────────────
// Only listen when run directly (so tests can import `app` with supertest).
if (require.main === module) {
app.listen(PORT, async () => {
  console.log(`
  ╔═══════════════════════════════════╗
  ║   🚀 ALERTRA API — Running        ║
  ║   Port  : ${PORT}                    ║
  ║   Env   : ${process.env.NODE_ENV || 'development'}              ║
  ║   Author: Tarun Meena             ║
  ╚═══════════════════════════════════╝`);

  // Start polling all saved endpoints
  try {
    await startAllMonitors();
    startCleanup();
    startHeartbeatChecker();
    startEscalation();
  } catch (err) {
    console.warn('⚠️  Could not start monitors (DB may not be ready):', err.message);
  }
});
}

module.exports = app;
