// ── Alertra API client ───────────────────────────────────────
// Thin wrapper around fetch() that talks to the Express backend.
// Token is persisted in localStorage so a page refresh keeps you logged in.

// When the UI is served by the backend itself, use the same origin.
// When opened via the standalone static server (:5500) or file://, fall back to :4000.
const API_BASE = (location.protocol.startsWith('http') && location.port !== '5500')
  ? location.origin
  : 'http://localhost:4000';

const Auth = {
  get token() { return localStorage.getItem('alertra_token'); },
  set token(v) { v ? localStorage.setItem('alertra_token', v) : localStorage.removeItem('alertra_token'); },
  get user() {
    try { return JSON.parse(localStorage.getItem('alertra_user')); }
    catch { return null; }
  },
  set user(u) { u ? localStorage.setItem('alertra_user', JSON.stringify(u)) : localStorage.removeItem('alertra_user'); },
  clear() { this.token = null; this.user = null; },
};

// Core request helper — attaches JWT, parses JSON, throws on error.
async function request(path, { method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (Auth.token) headers['Authorization'] = `Bearer ${Auth.token}`;

  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (networkErr) {
    throw new Error('Cannot reach the Alertra backend at ' + API_BASE + '. Is it running (npm run dev)?');
  }

  let data = {};
  try { data = await res.json(); } catch { /* empty body */ }

  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

// ── Endpoint wrappers ────────────────────────────────────────
const Api = {
  // auth
  register: (name, email, password) => request('/auth/register', { method: 'POST', body: { name, email, password } }),
  login:    (email, password)       => request('/auth/login',    { method: 'POST', body: { email, password } }),
  me:       ()                      => request('/auth/me'),

  // endpoints
  listEndpoints: ()        => request('/endpoints'),
  getEndpoint:   (id)      => request(`/endpoints/${id}`),
  getChecks:     (id, h=24)=> request(`/endpoints/${id}/checks?hours=${h}&limit=288`),
  addEndpoint:   (ep)      => request('/endpoints', { method: 'POST', body: ep }),
  updateEndpoint:(id, ep)  => request(`/endpoints/${id}`, { method: 'PUT', body: ep }),
  deleteEndpoint:(id)      => request(`/endpoints/${id}`, { method: 'DELETE' }),

  // deploys
  listDeploys:   ()    => request('/webhooks/deploys'),
  addDeploy:     (d)   => request('/webhooks/deploy', { method: 'POST', body: d }),

  // maintenance windows
  listMaintenance:  () => request('/maintenance'),
  addMaintenance:   (m)=> request('/maintenance', { method: 'POST', body: m }),
  deleteMaintenance:(id)=> request(`/maintenance/${id}`, { method: 'DELETE' }),

  // billing
  billingConfig:   () => request('/billing/config'),
  billingCheckout: (plan) => request('/billing/checkout', { method: 'POST', body: { plan } }),

  // dashboard
  stats:         ()    => request('/dashboard/stats'),
  responseTrend: ()    => request('/dashboard/response-trend?hours=24'),

  // alerts
  listAlerts:    ()    => request('/alerts?limit=50'),
  resolveAll:    ()    => request('/alerts/resolve-all', { method: 'PATCH' }),
  ackAlert:      (id)  => request(`/alerts/${id}/ack`, { method: 'PATCH' }),
  summarizeAlert:(id)  => request(`/alerts/${id}/summary`, { method: 'POST' }),
  testNotify:    ()    => request('/alerts/test', { method: 'POST' }),

  // heartbeats
  listHeartbeats:  () => request('/heartbeats'),
  addHeartbeat:    (h) => request('/heartbeats', { method: 'POST', body: h }),
  deleteHeartbeat: (id)=> request(`/heartbeats/${id}`, { method: 'DELETE' }),
  getSettings:   ()    => request('/alerts/notification-settings'),
  saveSettings:  (s)   => request('/alerts/notification-settings', { method: 'PUT', body: s }),
};
