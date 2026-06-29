# ALERTRA — Complete Project Requirements
**Product:** Alertra — Smarter API Monitoring SaaS
**Founder:** Tarun Meena
**Version:** 1.0.0
**Date:** June 2026

---

## 1. WHAT IS ALERTRA

Alertra is a SaaS API monitoring tool for small developer teams. It goes beyond basic uptime checks to detect slowdowns, regression patterns, and anomalies — and alerts developers before users notice problems.

**Tagline:** _"Know before your users do."_
**Target:** Dev teams of 2–20 engineers who can't afford Datadog ($300+/mo)
**Price:** $29 / $59 / $99 per month per team

---

## 2. TECH STACK

### Backend
| Layer | Technology |
|---|---|
| Runtime | Node.js 20+ |
| Framework | Express.js |
| Database | PostgreSQL 15+ |
| Auth | JWT (jsonwebtoken + bcryptjs) |
| Scheduler | node-cron |
| HTTP Client | axios |
| Email | nodemailer |
| Environment | dotenv |

### Frontend
| Layer | Technology |
|---|---|
| Language | HTML5 + Vanilla JS (no framework) |
| Styling | Custom CSS (dark theme, CSS variables) |
| Font | Inter (sans) + JetBrains Mono (code) |
| Charts | Pure CSS bar charts (no library needed for MVP) |

### Infrastructure (recommended)
| Service | Tool |
|---|---|
| Hosting | Railway or Render |
| Database | Railway PostgreSQL or Supabase |
| Email | Resend.com or Gmail SMTP |
| Domain | alertra.io |

---

## 3. PROJECT STRUCTURE

```
alertra/
├── alertra-backend/
│   ├── src/
│   │   ├── index.js                ← Express app entry point
│   │   ├── config/
│   │   │   ├── db.js               ← PostgreSQL connection pool
│   │   │   └── env.js              ← Environment variable config
│   │   ├── middleware/
│   │   │   ├── auth.js             ← JWT auth + plan guard
│   │   │   └── errorHandler.js     ← Global error handler + asyncHandler
│   │   ├── routes/
│   │   │   ├── auth.js             ← Register, login, /me
│   │   │   ├── endpoints.js        ← CRUD for monitored APIs
│   │   │   ├── alerts.js           ← Alert history + notification settings
│   │   │   ├── dashboard.js        ← Aggregated stats + response trend
│   │   │   └── webhooks.js         ← Deploy markers (GitHub, manual)
│   │   ├── services/
│   │   │   ├── monitor.js          ← Core polling engine (node-cron)
│   │   │   ├── anomaly.js          ← Regression + anomaly detection
│   │   │   ├── alerter.js          ← Email + Slack notification sender
│   │   │   └── baseline.js         ← Rolling baseline calculator
│   │   └── db/
│   │       └── schema.sql          ← Full PostgreSQL schema
│   ├── .env.example
│   └── package.json
│
└── alertra-frontend/
    └── alertra.html                ← Single-file UI (landing + dashboard)
```

---

## 4. DATABASE SCHEMA

### Tables

#### `users`
```sql
id UUID PRIMARY KEY
name VARCHAR(100)
email VARCHAR(255) UNIQUE
password VARCHAR(255)           -- bcrypt hashed
plan VARCHAR(20)                -- 'starter' | 'growth' | 'pro'
created_at, updated_at TIMESTAMPTZ
```

#### `endpoints`
```sql
id UUID PRIMARY KEY
user_id UUID → users.id
name VARCHAR(100)
url TEXT
method VARCHAR(10)             -- GET|POST|PUT|PATCH|DELETE|HEAD
headers JSONB                  -- custom request headers
body TEXT                      -- request body for POST/PUT
interval_seconds INTEGER       -- how often to check (min 30)
threshold_ms INTEGER           -- alert if slower than this
timeout_ms INTEGER             -- request timeout
is_active BOOLEAN
created_at, updated_at TIMESTAMPTZ
```

#### `checks`
```sql
id UUID PRIMARY KEY
endpoint_id UUID → endpoints.id
status VARCHAR(10)             -- 'up' | 'down' | 'timeout' | 'error'
response_ms INTEGER
status_code INTEGER
error_message TEXT
checked_at TIMESTAMPTZ
-- INDEX on (endpoint_id, checked_at DESC) for fast queries
```

#### `baselines`
```sql
id UUID PRIMARY KEY
endpoint_id UUID UNIQUE → endpoints.id
avg_ms FLOAT
p50_ms FLOAT
p95_ms FLOAT
p99_ms FLOAT
sample_count INTEGER
calculated_at TIMESTAMPTZ
```

#### `alerts`
```sql
id UUID PRIMARY KEY
endpoint_id UUID → endpoints.id
user_id UUID → users.id
type VARCHAR(30)               -- 'down'|'slow'|'regression'|'anomaly'|'recovery'
severity VARCHAR(10)           -- 'info'|'warning'|'critical'
message TEXT
metadata JSONB                 -- { response_ms, baseline_ms, z_score, etc. }
resolved_at TIMESTAMPTZ        -- NULL = open
created_at TIMESTAMPTZ
```

#### `notification_settings`
```sql
id UUID PRIMARY KEY
user_id UUID UNIQUE → users.id
email_enabled BOOLEAN
slack_webhook TEXT
slack_enabled BOOLEAN
pagerduty_key TEXT
quiet_hours_start INTEGER      -- hour 0-23
quiet_hours_end INTEGER
```

#### `deploys`
```sql
id UUID PRIMARY KEY
user_id UUID → users.id
service VARCHAR(100)
version VARCHAR(100)
deployed_by VARCHAR(100)
deployed_at TIMESTAMPTZ
```

---

## 5. API ROUTES

### Auth (`/auth`)
| Method | Path | Auth | Description |
|---|---|---|---|
| POST | /auth/register | ❌ | Create account → returns JWT |
| POST | /auth/login | ❌ | Login → returns JWT |
| GET | /auth/me | ✅ | Get current user |
| PUT | /auth/password | ✅ | Change password |

### Endpoints (`/endpoints`)
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | /endpoints | ✅ | List all endpoints with live status |
| POST | /endpoints | ✅ | Add new endpoint to monitor |
| GET | /endpoints/:id | ✅ | Get single endpoint |
| PUT | /endpoints/:id | ✅ | Update endpoint config |
| DELETE | /endpoints/:id | ✅ | Remove endpoint |
| GET | /endpoints/:id/checks | ✅ | Response time history |

### Dashboard (`/dashboard`)
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | /dashboard/stats | ✅ | Uptime %, avg ms, open alerts, total checks |
| GET | /dashboard/response-trend | ✅ | Hourly avg for chart (last 24h) |
| GET | /dashboard/status-summary | ✅ | Per-endpoint current status |

### Alerts (`/alerts`)
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | /alerts | ✅ | List alerts (filter: open/resolved) |
| PATCH | /alerts/:id/resolve | ✅ | Resolve a single alert |
| PATCH | /alerts/resolve-all | ✅ | Resolve all open alerts |
| GET | /alerts/notification-settings | ✅ | Get Slack/email settings |
| PUT | /alerts/notification-settings | ✅ | Update notification settings |

### Webhooks (`/webhooks`)
| Method | Path | Auth | Description |
|---|---|---|---|
| POST | /webhooks/deploy | ✅ | Manual deploy marker |
| GET | /webhooks/deploys | ✅ | List recent deploys |
| POST | /webhooks/github | ✅ | GitHub Actions integration |

### Health
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | /health | ❌ | Server health check |

---

## 6. CORE SERVICES LOGIC

### monitor.js — Polling Engine
- Uses `node-cron` to schedule each endpoint independently
- Converts `interval_seconds` → cron expression
- On each tick: HTTP request via axios → save to `checks` table → run anomaly detection → check for recovery
- On startup: loads all active endpoints from DB and schedules them
- `monitorNow(endpoint)` for immediate check on creation

### anomaly.js — Detection Logic
Three detection layers (in order):
1. **Hard down** — status 4xx/5xx/timeout → `type: 'down'`, `severity: 'critical'`
2. **Threshold breach** — `response_ms > endpoint.threshold_ms` → `type: 'slow'`, `severity: 'warning'`
3. **Regression** — `response_ms > baseline.avg_ms × 1.5` (150% above baseline) → `type: 'regression'`
4. **Statistical anomaly** — Z-score > 2.5 standard deviations above baseline mean → `type: 'anomaly'`

**Dedup rule:** Same alert type won't fire again within 30 minutes for the same endpoint.

### baseline.js — Rolling Baseline
- Recalculates after every successful (`status: 'up'`) check
- Uses last 500 checks: calculates avg, p50, p95, p99
- Upserts into `baselines` table

### alerter.js — Notifications
- Checks `notification_settings` for the endpoint's user
- Respects quiet hours (skips alerts during configured hours)
- Sends:
  - **Email** via nodemailer (HTML template with branded design)
  - **Slack** via incoming webhook (block kit format with button)
- Recovery alerts auto-resolve open alerts in DB

---

## 7. PLAN LIMITS

| Feature | Starter ($29) | Growth ($59) | Pro ($99) |
|---|---|---|---|
| Endpoints | 10 | 50 | Unlimited |
| Check interval | 5 min (300s) | 1 min (60s) | 30 sec |
| Email alerts | ✅ | ✅ | ✅ |
| Slack alerts | ❌ | ✅ | ✅ |
| PagerDuty | ❌ | ❌ | ✅ |
| Data retention | 7 days | 30 days | 90 days |
| Team members | 1 | 3 | Unlimited |

Limits enforced in `routes/endpoints.js` (endpoint count) and `middleware/auth.js` (`requirePlan` guard).

---

## 8. ENVIRONMENT VARIABLES

```env
PORT=4000
NODE_ENV=development
DATABASE_URL=postgresql://user:password@localhost:5432/alertra
JWT_SECRET=change-this-in-production
JWT_EXPIRES=7d
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your@email.com
SMTP_PASS=your-app-password
FROM_EMAIL=alerts@alertra.io
```

---

## 9. SETUP INSTRUCTIONS FOR CODEX / VS CODE

```bash
# 1. Clone / open the project folder in VS Code

# 2. Install dependencies
cd alertra-backend
npm install

# 3. Set up environment
cp .env.example .env
# Edit .env with your PostgreSQL URL and SMTP credentials

# 4. Create the database
createdb alertra
npm run db:setup       # runs schema.sql

# 5. Start development server
npm run dev            # nodemon auto-restarts on changes

# 6. Open frontend
# Just open alertra.html in browser — it's a single file, no build step
# For production, point frontend API calls to http://localhost:4000
```

---

## 10. FRONTEND NOTES FOR CODEX

The frontend (`alertra.html`) is a **single self-contained HTML file** with:
- No build tools, no npm, no framework
- Vanilla JS + CSS only
- Two views: Landing Page + Dashboard (toggled via JS)
- All API calls should be made to `http://localhost:4000` in dev
- JWT token stored in memory (not localStorage)
- To connect to real backend: replace mock data with `fetch()` calls to the API routes above

**Key JS functions in the frontend:**
- `showLanding()` / `showDashboard()` — view switching
- `setTab(el, panelId)` — sidebar navigation
- `openModal()` / `addEndpoint()` — add endpoint form
- `showToast(msg)` — notification popup

---

## 11. WHAT TO BUILD NEXT (v1.1)

- [ ] Status page (public URL per user, e.g. `alertra.io/status/tarun`)
- [ ] PagerDuty integration
- [ ] Multi-region checks (US, EU, Asia)
- [ ] Stripe billing integration
- [ ] Team member invites
- [ ] API key auth (for webhooks without JWT)
- [ ] React frontend (migrate from single HTML file)
- [ ] Mobile app (React Native)

---

## 12. CONTACT

**Tarun Meena** — Founder & Developer
- Product: Alertra
- Website: alertra.io _(planned)_
- Stack: Node.js + PostgreSQL + Vanilla JS

---
_This document was generated for handoff to Codex / VS Code for full project rebuild._
