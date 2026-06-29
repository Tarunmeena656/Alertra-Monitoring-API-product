# Alertra — How to Run & Use (Full Stack)

This guide covers running the **backend (API + monitor)** and the **refactored frontend**, and the
day-to-day workflow of monitoring an API.

---

## 0. One-time setup (already done on this machine)

- ✅ Backend dependencies installed (`npm install`)
- ✅ PostgreSQL database `alertra` created + schema loaded
- ✅ `postgres` password set to `alertra_dev_2026` (see `alertra-backend/.env`)
- ✅ Account created: **meenatarun656@gmail.com** / password `alertra1234`

If you ever need to recreate the DB, run `alertra-backend/setup-db.ps1` **as Administrator**.

---

## 1. Run the whole app (single service)

The backend now serves the frontend too, so **one process runs everything**:

```powershell
cd "alertra-backend"
npm run dev
```
Open **http://localhost:4000** — that's both the UI and the API. The same process runs
the cron monitor that polls every saved endpoint on its interval.

> Optional: you can still run the frontend on its own static server during development
> (`cd alertra-frontend; python -m http.server 5500`) — the UI auto-detects the backend at :4000.

## 2. Seed public test APIs (optional, recommended for a demo)

Populate the account with real public endpoints that show UP / SLOW / DOWN states:

```powershell
./seed-public-apis.ps1
```

---

## 3. Frontend file structure (after refactor)

```
alertra-frontend/
├── index.html         ← page structure only (landing + dashboard + modals)
├── css/
│   └── styles.css      ← all styling
└── js/
    ├── api.js          ← backend API client (fetch wrapper + JWT handling)
    └── app.js          ← UI logic, live data loading, auto-refresh
```
`alertra.html` is the **old single-file demo** (mock data) — kept for reference, no longer used.

---

## 4. Usage workflow

1. **Open** http://localhost:5500
2. Click **Sign in** (top right) → use `meenatarun656@gmail.com` / `alertra1234`
   - or **Create account** to make a new one.
3. You land on the **Dashboard**. Sidebar tabs:
   - **Dashboard** — uptime %, avg response, total checks, open alerts, response-time chart, status donut, recent alerts.
   - **Endpoints** — table of monitored APIs with live status, response time, uptime, last check.
   - **Alerts** — full alert history; "Resolve all open" button.
   - **Settings** — your profile + Slack webhook URL for notifications.
4. **Add an API to monitor**: Endpoints tab → **+ Add endpoint** → enter URL, method,
   alert threshold (ms), and check interval → **Start monitoring**.
   - The backend checks it immediately, then on the interval you chose.
   - Plan limits apply (Starter = 10 endpoints, 5-min min interval).
5. Data **auto-refreshes every 15 seconds**. Leave it open and watch checks accumulate.
6. **Delete** an endpoint with the Delete button in its row.
7. **Sign out** from the sidebar.

---

## 5. How monitoring actually works (no code in YOUR api)

Alertra is an **external black-box monitor** — you don't install anything in the API you watch.

```
Browser UI ──HTTP──► Backend API (:4000) ──polls──► YOUR API (any URL)
   (:5500)               │
                         ├─► Postgres (checks / baselines / alerts)
                         └─► Email + Slack (alerter)
```

Per check the backend: records response time → updates rolling baseline → runs anomaly
detection (down / slow / regression / statistical anomaly) → sends alerts → detects recovery.

---

## 6. Notifications (optional)

- **Email**: fill `SMTP_*` values in `alertra-backend/.env` (Gmail app password, Resend, etc.).
- **Slack**: paste an incoming-webhook URL in **Settings → Slack Webhook URL**.

Without these, monitoring/detection still works — you just won't get external notifications.

---

## 7. Public APIs to test with

All of these are called server-side, so there are no CORS issues. Add them via the UI
(**Endpoints → + Add endpoint**) or use `seed-public-apis.ps1`:

| API | URL | Good for |
|---|---|---|
| JSONPlaceholder | `https://jsonplaceholder.typicode.com/posts/1` | fast UP |
| JSONPlaceholder | `https://jsonplaceholder.typicode.com/users` | fast UP |
| PokeAPI | `https://pokeapi.co/api/v2/pokemon/ditto` | UP |
| Cat Facts | `https://catfact.ninja/fact` | UP |
| Dog CEO | `https://dog.ceo/api/breeds/image/random` | UP |
| GitHub API | `https://api.github.com` | UP |
| **SLOW demo** | `https://jsonplaceholder.typicode.com/todos/1` + threshold `50` ms | shows SLOW (yellow) |
| **DOWN demo** | `https://api.github.com/repos/does-not-exist-xyz-404` (404) | fires DOWN/critical alert |

Notes:
- **Down alerts fire immediately.** Slow / regression / anomaly alerts arm only after ~10
  successful checks (a baseline must exist first) — so leave it running ~10 minutes.
- To simulate latency you can also try `https://httpbin.org/delay/2` (when httpbin is up).

## 8. Deploying to production (Railway / Render)

Because the backend serves the frontend, you deploy **one service**.

1. Push `alertra-full/` to a Git repo.
2. Create a new web service pointing at `alertra-backend/`:
   - **Build:** `npm install`
   - **Start:** `npm start`
3. Add a managed **PostgreSQL** add-on and set env vars (Settings → Variables):
   ```
   NODE_ENV=production
   DATABASE_URL=<provided by host>
   JWT_SECRET=<long random string>
   SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / FROM_EMAIL   # for email alerts
   ```
   In production the DB uses SSL automatically (see `config/db.js`), and CORS locks to
   `alertra.io` (see `index.js`) — change that list to your real domain.
4. Load the schema once against the production DB:
   `psql "$DATABASE_URL" -f src/db/schema.sql`
5. Open the service URL — the UI is served at `/`.

## 9. Troubleshooting

| Symptom | Fix |
|---|---|
| UI shows "Cannot reach the Alertra backend" | Start the backend (`npm run dev`). |
| `password authentication failed` in backend log | DB password mismatch — check `.env` `DATABASE_URL`. |
| Blank dashboard / 401 | Token expired — Sign out and back in. |
| Endpoint stuck on `PENDING` | Wait one interval; the first check runs within seconds of adding. |
