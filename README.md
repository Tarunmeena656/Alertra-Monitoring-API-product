# Alertra — Smarter API Monitoring

> **Know before your users do.**

Alertra is a full-stack API monitoring SaaS. It goes beyond basic uptime pings to detect
**slowdowns, regressions, and anomalies** — and alerts your team (Email / Slack / Discord /
PagerDuty / webhook) before an issue becomes an outage.

Built with **Node.js + Express + PostgreSQL** on the backend and a dependency-free
**vanilla JS** single-page frontend. The backend serves the UI, so the whole product
deploys as **one service**.

---

## ✨ Features

**Monitoring**
- Agentless HTTP(S) monitoring — add any URL, no code in your app
- Per-endpoint method, headers, body, interval, timeout, alert threshold
- Independent `node-cron` schedule per endpoint (30s – 5m)
- Rolling baseline (avg / p50 / p95 / p99) over the last 500 checks
- **Advanced assertions:** expected status code, body-contains, JSON-path equals
- **SSL/TLS certificate expiry** monitoring with early-warning alerts

**Detection & Alerting**
- Four detection layers: **down** (instant), **slow** (threshold), **regression**
  (>1.5× baseline), **statistical anomaly** (z-score > 2.5)
- 30-minute alert de-duplication + auto-recovery resolution
- Channels: **Email**, **Slack**, **Discord**, **PagerDuty**, **generic webhook**
- **Quiet hours** and **maintenance windows** to suppress noise
- **Incident grouping** — clusters open alerts per endpoint

**Product**
- JWT auth (register / login / session resume)
- Dashboard: uptime %, avg response, checks, open alerts, response-time chart, status donut
- Endpoint table with live status + per-endpoint **detail page** (history chart, recent checks)
- **Deploy markers** (manual + GitHub webhook) to correlate regressions with releases
- **Public status page** — shareable, no-login uptime page
- **Plans & billing** — Starter / Growth / Pro limits enforced; Stripe checkout (scaffolded)

**Production-ready**
- SSRF guard (rejects private/internal/metadata targets)
- Rate limiting on auth
- Daily data-retention cleanup per plan
- Automated test suite (Jest + supertest)

---

## 🖥️ The UI

The frontend is a single-page app served at `/`. Open **http://localhost:4000** after starting.

```
┌─────────────────────────────────────────────────────────────┐
│ ALERTRA.io   Home  Features  Pricing  Dashboard   [👤 Tarun ▾]│
├──────────┬──────────────────────────────────────────────────┤
│ 📊 Dashboard │  Uptime 99.8%   Avg 142ms   Checks 48k  Alerts 3│
│ 📡 Endpoints │  ┌─ Response Time 24h ─┐  ┌─ Status ──┐         │
│ 🔔 Alerts    │  │ ▁▂▃▅▂▇▃▂ chart      │  │  87% ◉    │         │
│ 🚀 Deploys   │  └─────────────────────┘  └───────────┘         │
│ 🔧 Maint.    │  Recent Alerts ...                              │
│ ⚙️ Settings  │                                                 │
└──────────┴──────────────────────────────────────────────────┘
```

Pages: **Landing** (hero / features / pricing) · **Dashboard** · **Endpoints**
(+ detail) · **Alerts** (incidents) · **Deploys** · **Maintenance** · **Settings**
(profile, notification channels, quiet hours, public status link, billing) ·
**Public status page** (`/status.html?user=<id>`).

> Files: [`index.html`](alertra-frontend/index.html) · [`css/styles.css`](alertra-frontend/css/styles.css) ·
> [`js/api.js`](alertra-frontend/js/api.js) · [`js/app.js`](alertra-frontend/js/app.js)

---

## 🧱 Architecture

```
Browser UI ──HTTP──► Express API (:4000) ──polls──► YOUR APIs (any URL)
  (served by              │
   the backend)           ├─► PostgreSQL  (checks / baselines / alerts / deploys)
                          ├─► node-cron   (per-endpoint scheduler + retention cleanup)
                          └─► Email / Slack / Discord / PagerDuty / webhook

GitHub Action / script ──POST /webhooks/deploy──► deploy markers (regression correlation)
```

## 🧰 Tech stack

| Layer | Tech |
|---|---|
| Runtime | Node.js 20+ |
| API | Express 5 |
| DB | PostgreSQL 15+ (`pg`) |
| Auth | JWT (`jsonwebtoken`, `bcryptjs`) |
| Scheduler | `node-cron` |
| HTTP | `axios` |
| Email | `nodemailer` |
| Billing | `stripe` (optional) |
| Frontend | HTML + CSS + vanilla JS (no build step) |
| Tests | Jest + supertest |

---

## 🚀 Quick start

```bash
# 1. Backend deps
cd alertra-backend
npm install

# 2. Configure
cp .env.example .env          # then edit DATABASE_URL, JWT_SECRET, etc.

# 3. Create DB + load schema
#    (Windows helper: run alertra-backend/setup-db.ps1 as Administrator)
createdb alertra
psql "$DATABASE_URL" -f src/db/schema.sql

# 4. Run (serves API + UI)
npm run dev                   # http://localhost:4000
```

Then open **http://localhost:4000**, create an account, and add an endpoint.
Seed sample public APIs with `seed-public-apis.ps1` (set `ALERTRA_EMAIL`/`ALERTRA_PASS` first).

Full walkthrough: [HOW_TO_RUN.md](HOW_TO_RUN.md).

---

## 🔑 Environment variables

```env
PORT=4000
NODE_ENV=development
DATABASE_URL=postgresql://postgres:password@localhost:5432/alertra
JWT_SECRET=change-this-in-production
JWT_EXPIRES=7d

# Email (optional)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=you@example.com
SMTP_PASS=your-app-password
FROM_EMAIL=alerts@alertra.io

# Stripe billing (optional — billing disabled if unset)
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
STRIPE_PRICE_GROWTH=
STRIPE_PRICE_PRO=
APP_URL=http://localhost:4000

# Dev only: allow monitoring localhost/private IPs (off by default for SSRF safety)
# ALLOW_PRIVATE_TARGETS=true
```

---

## 📡 API reference (summary)

| Group | Endpoints |
|---|---|
| Auth | `POST /auth/register`, `POST /auth/login`, `GET /auth/me` |
| Endpoints | `GET/POST /endpoints`, `GET/PUT/DELETE /endpoints/:id`, `GET /endpoints/:id/checks` |
| Dashboard | `GET /dashboard/stats`, `/response-trend` |
| Alerts | `GET /alerts`, `PATCH /alerts/:id/resolve`, `/resolve-all`, `POST /alerts/test`, `GET/PUT /alerts/notification-settings` |
| Deploys | `POST /webhooks/deploy`, `GET /webhooks/deploys`, `POST /webhooks/github` |
| Maintenance | `GET/POST /maintenance`, `DELETE /maintenance/:id` |
| Billing | `GET /billing/config`, `POST /billing/checkout`, `POST /billing/webhook` |
| Public | `GET /public/status/:userId` (no auth) |
| Health | `GET /health` |

---

## 🧪 Tests

```bash
cd alertra-backend
npm test          # Jest + supertest
```

---

## ☁️ Deploy (Railway / Render)

Deploy **one service** pointing at `alertra-backend/`:
- Build `npm install`, start `npm start`
- Add a managed PostgreSQL add-on → set `DATABASE_URL`
- Set `NODE_ENV=production`, `JWT_SECRET`, and any SMTP/Stripe vars
- Load schema once: `psql "$DATABASE_URL" -f src/db/schema.sql`

In production the DB connects over SSL and CORS locks to your domain (see `src/index.js`).

---

## 🗺️ Roadmap

- Stripe billing go-live + subscription portal
- Team members & invites, multi-region checks
- Status-page incidents/maintenance history, custom domains
- Password reset / email verification
- GitHub Actions CI

---

## 👤 Author

**Tarun Meena** — Founder & Developer
Built with Node.js + PostgreSQL + Vanilla JS.
