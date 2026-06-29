// ── Alertra dashboard logic ──────────────────────────────────
// Depends on api.js (Api, Auth). Wires the static HTML to the live backend.

let refreshTimer = null;
let editingId = null;          // null = add mode, else endpoint id being edited
let endpointsCache = {};       // id -> endpoint, for edit/pause/detail lookups

// ═══════════════ VIEW SWITCHING ═══════════════
function showLanding() {
  document.getElementById('landing').classList.add('active');
  document.getElementById('dashboard').classList.remove('active');
  document.getElementById('landing').style.display = 'block';
  document.getElementById('dashboard').style.display = 'none';
  closeProfileMenu();
  updateNav();
  stopRefresh();
}

function showDashboard() {
  document.getElementById('landing').classList.remove('active');
  document.getElementById('dashboard').classList.add('active');
  document.getElementById('landing').style.display = 'none';
  document.getElementById('dashboard').style.display = 'flex';
  updateNav();
  fillUser();
  loadDashboardData();
  startRefresh();
}

function goSettings() {
  closeProfileMenu();
  showDashboard();
  setTabByName('settings-panel');
}

// ═══════════════ HEADER / NAV STATE ═══════════════
function updateNav() {
  const u = Auth.user;
  const loggedIn = !!(Auth.token && u);
  document.getElementById('navGuest').style.display = loggedIn ? 'none' : 'flex';
  document.getElementById('navUser').style.display = loggedIn ? 'flex' : 'none';
  if (loggedIn) {
    const plan = (u.plan || 'starter').toUpperCase();
    document.getElementById('navAvatar').textContent = (u.name || u.email || '?').charAt(0).toUpperCase();
    document.getElementById('navName').textContent = u.name || u.email;
    document.getElementById('navPlan').textContent = plan + ' PLAN';
    document.getElementById('menuName').textContent = u.name || '—';
    document.getElementById('menuEmail').textContent = u.email || '';
  }
}

function toggleProfileMenu(e) {
  if (e) e.stopPropagation();
  document.getElementById('profileMenu').classList.toggle('open');
}
function closeProfileMenu() { document.getElementById('profileMenu').classList.remove('open'); }
// Close the dropdown when clicking anywhere else.
document.addEventListener('click', (e) => {
  if (!e.target.closest('.profile-chip') && !e.target.closest('.profile-menu')) closeProfileMenu();
});

// Called from nav "Dashboard" link / CTAs — gate on auth.
function goDashboard() {
  if (Auth.token) showDashboard();
  else openAuth('login');
}

// Nav "Home" — always return to the landing page, scrolled to top.
function goHome() {
  showLanding();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// Nav "Features" / "Pricing" — switch to landing first (it may be hidden
// behind the dashboard), then scroll to the section.
function goSection(id) {
  showLanding();
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ═══════════════ SIDEBAR TABS ═══════════════
function setTab(el, panelId) {
  document.querySelectorAll('.sidebar-item').forEach(i => i.classList.remove('active'));
  el.classList.add('active');
  document.querySelectorAll('.panel').forEach(p => p.style.display = 'none');
  document.getElementById(panelId).style.display = 'block';
}

function setTabByName(panelId) {
  document.querySelectorAll('.panel').forEach(p => p.style.display = 'none');
  document.getElementById(panelId).style.display = 'block';
  document.querySelectorAll('.sidebar-item').forEach(i => {
    i.classList.remove('active');
    const oc = i.getAttribute('onclick');
    if (oc && oc.includes(panelId)) i.classList.add('active');
  });
}

// ═══════════════ AUTH ═══════════════
let authMode = 'login';

function openAuth(mode) {
  setAuthMode(mode || 'login');
  document.getElementById('authError').textContent = '';
  document.getElementById('authModal').classList.add('open');
}
function closeAuth() { document.getElementById('authModal').classList.remove('open'); }

function setAuthMode(mode) {
  authMode = mode;
  const isSignup = mode === 'signup';
  document.getElementById('nameGroup').style.display = isSignup ? 'block' : 'none';
  document.getElementById('tabLogin').classList.toggle('active', !isSignup);
  document.getElementById('tabSignup').classList.toggle('active', isSignup);
  document.getElementById('authTitle').textContent = isSignup ? 'Create your Alertra account' : 'Sign in to Alertra';
  document.getElementById('authSubmit').textContent = isSignup ? 'Create account' : 'Sign in';
}

async function submitAuth() {
  const name = document.getElementById('authName').value.trim();
  const email = document.getElementById('authEmail').value.trim();
  const password = document.getElementById('authPassword').value;
  const errEl = document.getElementById('authError');
  errEl.textContent = '';

  try {
    const res = authMode === 'signup'
      ? await Api.register(name, email, password)
      : await Api.login(email, password);
    Auth.token = res.token;
    Auth.user = res.user;
    closeAuth();
    document.getElementById('authPassword').value = '';
    showToast(`✓ Welcome, ${res.user.name}`);
    showDashboard();
  } catch (e) {
    errEl.textContent = e.message;
  }
}

function logout() {
  Auth.clear();
  stopRefresh();
  showLanding();
  showToast('Signed out');
}

function fillUser() {
  const u = Auth.user || {};
  document.getElementById('sbName').textContent = u.name || '—';
  document.getElementById('sbPlan').textContent = (u.plan || 'starter').toUpperCase() + ' PLAN';
  document.getElementById('setName').value = u.name || '';
  document.getElementById('setEmail').value = u.email || '';
  document.getElementById('setPlan').value = (u.plan || 'starter');
}

// ═══════════════ DATA LOADING ═══════════════
async function loadDashboardData() {
  updateTime();
  await Promise.all([
    loadStats(),
    loadEndpoints(),
    loadAlerts(),
    loadTrend(),
  ]);
  loadSettings();
}

async function loadStats() {
  try {
    const { stats } = await Api.stats();
    document.getElementById('statUptime').textContent = (stats.uptime_pct ?? 100) + '%';
    document.getElementById('statAvg').textContent = (stats.avg_response_ms || 0) + 'ms';
    document.getElementById('statChecks').textContent = (stats.checks_today || 0).toLocaleString();
    document.getElementById('statAlerts').textContent = stats.open_alerts || 0;
  } catch (e) { console.error('stats', e); }
}

async function loadEndpoints() {
  try {
    const { endpoints } = await Api.listEndpoints();
    renderEndpoints(endpoints);
    renderDonut(endpoints);
    const n = endpoints.length;
    document.getElementById('epCount').textContent =
      n ? `Monitoring ${n} endpoint${n > 1 ? 's' : ''}` : 'No endpoints yet — add your first API to start monitoring.';
  } catch (e) { console.error('endpoints', e); }
}

async function loadAlerts() {
  try {
    const { alerts, total } = await Api.listAlerts();
    renderAlerts(alerts);
    renderRecentAlerts(alerts.slice(0, 4));
    const open = alerts.filter(a => !a.resolved_at).length;
    const badge = document.getElementById('sbAlertBadge');
    badge.textContent = open;
    badge.style.display = open ? 'inline-block' : 'none';
    document.getElementById('alertsSubtitle').textContent = `${open} open · ${total} total`;
  } catch (e) { console.error('alerts', e); }
}

async function loadTrend() {
  try {
    const { trend } = await Api.responseTrend();
    buildRTChart(trend.map(t => Number(t.avg_ms)).filter(v => v > 0));
  } catch (e) { console.error('trend', e); }
}

async function loadSettings() {
  try {
    const { settings } = await Api.getSettings();
    document.getElementById('setSlack').value = settings.slack_webhook || '';
    document.getElementById('setDiscord').value = settings.discord_webhook || '';
    document.getElementById('setWebhook').value = settings.webhook_url || '';
    document.getElementById('setPagerduty').value = settings.pagerduty_key || '';
    document.getElementById('setEmailEnabled').checked = settings.email_enabled !== false;
    document.getElementById('setQuietStart').value = settings.quiet_hours_start ?? '';
    document.getElementById('setQuietEnd').value = settings.quiet_hours_end ?? '';
    document.getElementById('setEscMinutes').value = settings.escalation_minutes ?? '';
    document.getElementById('setEscEmail').value = settings.escalation_email ?? '';
  } catch (e) { console.error('settings', e); }
  // Public status URL (served by the backend at /status.html)
  const u = Auth.user;
  if (u) document.getElementById('setStatusUrl').value = `${API_BASE}/status.html?user=${u.id}`;
  loadBilling();
}

// ═══════════════ RENDERING ═══════════════
function statusOf(ep) {
  if (!ep.last_status) return { label: 'PENDING', pill: 'pill-gray' };
  if (ep.last_status === 'up') {
    return ep.last_ms > ep.threshold_ms
      ? { label: 'SLOW', pill: 'pill-yellow' }
      : { label: 'UP', pill: 'pill-green' };
  }
  return { label: 'DOWN', pill: 'pill-red' };
}

function renderEndpoints(list) {
  endpointsCache = {};
  const tbody = document.getElementById('endpointsBody');
  tbody.innerHTML = '';
  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="empty-note">No endpoints yet. Click "+ Add endpoint" above.</td></tr>`;
    return;
  }
  list.forEach(ep => {
    endpointsCache[ep.id] = ep;
    const paused = ep.is_active === false;
    const st = paused ? { label: 'PAUSED', pill: 'pill-gray' } : statusOf(ep);
    const method = (ep.method || 'GET').toUpperCase();
    const methodClass = method === 'GET' ? 'method-get' : method === 'DELETE' ? 'method-del' : 'method-post';
    const ms = ep.last_ms;
    const msClass = ms == null ? '' : ms < 200 ? 'ms-ok' : ms < 500 ? 'ms-warn' : 'ms-bad';
    // simple 2-bar trend: baseline avg vs latest
    const avg = Number(ep.avg_ms) || 0;
    const last = Number(ms) || 0;
    const max = Math.max(avg, last, 1);
    const bar = (v) => `<div class="tbar ${v > ep.threshold_ms ? 'spike' : ''}" style="height:${Math.round((v / max) * 20)}px"></div>`;
    const trend = `<div class="trend-line">${bar(avg)}${bar(last)}</div>`;

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><span class="status-pill ${st.pill}">${st.label}</span></td>
      <td><span class="endpoint-name" style="cursor:pointer;text-decoration:underline" onclick="openDetail('${ep.id}')">${escapeHtml(ep.name || ep.url)}</span>${ep.tag ? ` <span class="status-pill pill-gray" style="font-size:9px">${escapeHtml(ep.tag)}</span>` : ''}</td>
      <td><span class="endpoint-method ${methodClass}">${method}</span></td>
      <td><span class="ms-val ${msClass}">${ms != null ? ms + 'ms' : '—'}</span></td>
      <td style="color:var(--text-mid);font-family:var(--mono);font-size:12px">${ep.uptime_pct != null ? ep.uptime_pct + '%' : '—'}</td>
      <td>${trend}</td>
      <td style="color:var(--text-dim);font-family:var(--mono);font-size:11px">${timeAgo(ep.last_checked_at)}</td>
      <td style="white-space:nowrap">
        <button class="row-action" onclick="openEditModal('${ep.id}')">Edit</button>
        <button class="row-action" onclick="togglePause('${ep.id}')">${paused ? 'Resume' : 'Pause'}</button>
        <button class="row-action" onclick="deleteEndpoint('${ep.id}','${escapeHtml(ep.name || ep.url)}')">Delete</button>
      </td>`;
    tbody.appendChild(tr);
  });
}

function renderDonut(list) {
  const total = list.length;
  const inner = document.getElementById('donutInner');
  if (!total) {
    document.getElementById('donut').style.background = 'var(--surface2)';
    inner.textContent = '—';
    document.getElementById('legHealthy').textContent = '—';
    document.getElementById('legDegraded').textContent = '—';
    document.getElementById('legDown').textContent = '—';
    return;
  }
  let healthy = 0, degraded = 0, down = 0;
  list.forEach(ep => {
    const s = statusOf(ep).label;
    if (s === 'UP') healthy++;
    else if (s === 'SLOW') degraded++;
    else if (s === 'DOWN') down++;
    else healthy++; // pending counts as not-down for the visual
  });
  const pct = (n) => Math.round((n / total) * 100);
  const h = pct(healthy), d = pct(degraded);
  document.getElementById('donut').style.background =
    `conic-gradient(var(--green) 0% ${h}%, var(--yellow) ${h}% ${h + d}%, var(--red) ${h + d}% 100%)`;
  inner.textContent = h + '%';
  document.getElementById('legHealthy').textContent = h + '%';
  document.getElementById('legDegraded').textContent = d + '%';
  document.getElementById('legDown').textContent = pct(down) + '%';
}

function alertIcon(a) {
  if (a.type === 'recovery' || a.resolved_at) return '🟢';
  if (a.severity === 'critical') return '🔴';
  return '🟡';
}

function alertItemHtml(a) {
  const where = a.endpoint_name || a.endpoint_url || '';
  const state = a.resolved_at ? 'RESOLVED' : a.acknowledged_at ? `ACK by ${escapeHtml(a.acknowledged_by || '')}` : 'OPEN';
  const border = a.resolved_at ? 'var(--border)' : a.severity === 'critical' ? 'var(--red)' : 'var(--yellow)';
  const open = !a.resolved_at;
  const actions = open ? `
      <div style="display:flex;gap:6px;align-items:center">
        ${!a.acknowledged_at ? `<button class="row-action" onclick="ackAlert('${a.id}')">Ack</button>` : ''}
        <button class="row-action" onclick="aiSummary('${a.id}')">✨ AI</button>
      </div>` : '';
  return `
    <div class="alert-item" style="border-color:${border}">
      <div class="alert-icon">${alertIcon(a)}</div>
      <div class="alert-content">
        <div class="alert-title">${escapeHtml(a.message)}</div>
        <div class="alert-meta">${escapeHtml(where)} · ${state}${a.escalated_at ? ' · ⏫ ESCALATED' : ''}</div>
        <div id="aisum-${a.id}" style="display:none;margin-top:8px;padding:10px;border-radius:6px;background:var(--bg);font-size:12px;white-space:pre-wrap;color:var(--text-mid)"></div>
      </div>
      ${actions}
      <div class="alert-time">${timeAgo(a.created_at)}</div>
    </div>`;
}

async function ackAlert(id) {
  try { await Api.ackAlert(id); showToast('✓ Alert acknowledged'); loadAlerts(); }
  catch (e) { showToast(e.message, true); }
}

async function aiSummary(id) {
  const box = document.getElementById('aisum-' + id);
  if (box) { box.style.display = 'block'; box.textContent = '✨ Generating summary…'; }
  try {
    const { summary } = await Api.summarizeAlert(id);
    if (box) box.textContent = summary;
  } catch (e) {
    if (box) box.textContent = e.message;
  }
}

function renderAlerts(list) {
  const el = document.getElementById('alertsList');
  if (!list.length) {
    el.innerHTML = `<div class="empty-note">No alerts yet. Alerts appear here when an endpoint goes down, slows, or regresses.</div>`;
    return;
  }

  // Incident grouping: cluster OPEN alerts by endpoint.
  const open = list.filter(a => !a.resolved_at);
  const groups = {};
  open.forEach(a => {
    const key = a.endpoint_name || a.endpoint_url || 'unknown';
    (groups[key] = groups[key] || []).push(a);
  });
  const incidentKeys = Object.keys(groups);

  let html = '';
  if (incidentKeys.length) {
    html += `<div style="font-size:12px;color:var(--text-dim);font-family:var(--mono);margin-bottom:8px">OPEN INCIDENTS (${incidentKeys.length})</div>`;
    html += incidentKeys.map(k => {
      const items = groups[k];
      const worst = items.some(a => a.severity === 'critical') ? 'critical' : 'warning';
      const border = worst === 'critical' ? 'var(--red)' : 'var(--yellow)';
      const types = [...new Set(items.map(a => a.type))].join(', ');
      return `<div class="alert-item" style="border-color:${border}">
        <div class="alert-icon">${worst === 'critical' ? '🔴' : '🟡'}</div>
        <div class="alert-content">
          <div class="alert-title">${escapeHtml(k)} — ${items.length} open alert${items.length > 1 ? 's' : ''}</div>
          <div class="alert-meta">types: ${escapeHtml(types)} · since ${timeAgo(items[items.length - 1].created_at)}</div>
        </div>
      </div>`;
    }).join('');
    html += `<div style="font-size:12px;color:var(--text-dim);font-family:var(--mono);margin:18px 0 8px">ALL ALERTS</div>`;
  }
  html += list.map(alertItemHtml).join('');
  el.innerHTML = html;
}

function renderRecentAlerts(list) {
  const el = document.getElementById('recentAlerts');
  el.innerHTML = list.length
    ? list.map(alertItemHtml).join('')
    : `<div class="empty-note">No recent alerts.</div>`;
}

function buildRTChart(data) {
  const chart = document.getElementById('rtChart');
  chart.innerHTML = '';
  if (!data.length) {
    chart.innerHTML = `<div class="empty-note">No response data yet — checks accumulate every interval.</div>`;
    return;
  }
  const max = Math.max(...data);
  data.forEach(v => {
    const bar = document.createElement('div');
    bar.className = 'rt-bar';
    bar.style.height = (v / max * 100) + '%';
    bar.style.background = v > 170 ? 'rgba(239,68,68,0.5)' : v > 150 ? 'rgba(245,158,11,0.5)' : 'rgba(59,130,246,0.5)';
    bar.title = v + 'ms';
    chart.appendChild(bar);
  });
}

// ═══════════════ ADD / DELETE ENDPOINT ═══════════════
function openModal() {
  editingId = null;
  document.getElementById('modalTitle').textContent = 'Add Endpoint';
  document.getElementById('modalSaveBtn').textContent = 'Start monitoring';
  document.getElementById('epError').textContent = '';
  document.getElementById('epName').value = '';
  document.getElementById('epUrl').value = '';
  document.getElementById('epMethod').value = 'GET';
  document.getElementById('epThreshold').value = '500';
  document.getElementById('epInterval').value = '60';
  document.getElementById('epTag').value = '';
  document.getElementById('epExpectedStatus').value = '';
  document.getElementById('epContains').value = '';
  document.getElementById('epJsonPath').value = '';
  document.getElementById('epJsonEquals').value = '';
  document.getElementById('modal').classList.add('open');
}

function openEditModal(id) {
  const ep = endpointsCache[id];
  if (!ep) return;
  editingId = id;
  document.getElementById('modalTitle').textContent = 'Edit Endpoint';
  document.getElementById('modalSaveBtn').textContent = 'Save changes';
  document.getElementById('epError').textContent = '';
  document.getElementById('epName').value = ep.name || '';
  document.getElementById('epUrl').value = ep.url || '';
  document.getElementById('epMethod').value = (ep.method || 'GET').toUpperCase();
  document.getElementById('epThreshold').value = ep.threshold_ms ?? 500;
  document.getElementById('epInterval').value = String(ep.interval_seconds ?? 60);
  document.getElementById('epTag').value = ep.tag ?? '';
  document.getElementById('epExpectedStatus').value = ep.expected_status ?? '';
  document.getElementById('epContains').value = ep.assert_contains ?? '';
  document.getElementById('epJsonPath').value = ep.assert_json_path ?? '';
  document.getElementById('epJsonEquals').value = ep.assert_json_equals ?? '';
  document.getElementById('modal').classList.add('open');
}

function closeModal() { document.getElementById('modal').classList.remove('open'); }

async function saveEndpoint() {
  const url = document.getElementById('epUrl').value.trim();
  const errEl = document.getElementById('epError');
  errEl.textContent = '';
  if (!url) { errEl.textContent = 'Please enter a URL'; return; }

  const payload = {
    name: document.getElementById('epName').value.trim() || undefined,
    url,
    method: document.getElementById('epMethod').value,
    threshold_ms: parseInt(document.getElementById('epThreshold').value) || 500,
    interval_seconds: parseInt(document.getElementById('epInterval').value) || 60,
    tag: document.getElementById('epTag').value.trim(),
    expected_status: document.getElementById('epExpectedStatus').value.trim(),
    assert_contains: document.getElementById('epContains').value.trim(),
    assert_json_path: document.getElementById('epJsonPath').value.trim(),
    assert_json_equals: document.getElementById('epJsonEquals').value.trim(),
  };

  try {
    if (editingId) {
      await Api.updateEndpoint(editingId, payload);
      showToast('✓ Endpoint updated');
    } else {
      await Api.addEndpoint(payload);
      showToast('✓ Endpoint added — monitoring started');
    }
    closeModal();
    loadEndpoints();
    loadStats();
  } catch (e) {
    errEl.textContent = e.message;
  }
}

async function togglePause(id) {
  const ep = endpointsCache[id];
  if (!ep) return;
  try {
    await Api.updateEndpoint(id, { is_active: ep.is_active === false });
    showToast(ep.is_active === false ? 'Endpoint resumed' : 'Endpoint paused');
    loadEndpoints();
  } catch (e) { showToast(e.message, true); }
}

async function deleteEndpoint(id, name) {
  if (!confirm(`Delete "${name}"? This removes its check history too.`)) return;
  try {
    await Api.deleteEndpoint(id);
    showToast('Endpoint deleted');
    loadEndpoints();
    loadStats();
  } catch (e) { showToast(e.message, true); }
}

async function resolveAllAlerts() {
  try {
    const { resolved } = await Api.resolveAll();
    showToast(`Resolved ${resolved} alert${resolved === 1 ? '' : 's'}`);
    loadAlerts();
    loadStats();
  } catch (e) { showToast(e.message, true); }
}

async function saveSettings() {
  const qs = document.getElementById('setQuietStart').value;
  const qe = document.getElementById('setQuietEnd').value;
  const slack = document.getElementById('setSlack').value.trim();
  const discord = document.getElementById('setDiscord').value.trim();
  const webhook = document.getElementById('setWebhook').value.trim();
  try {
    await Api.saveSettings({
      slack_webhook: slack || null,
      slack_enabled: !!slack,
      discord_webhook: discord || null,
      discord_enabled: !!discord,
      webhook_url: webhook || null,
      webhook_enabled: !!webhook,
      pagerduty_key: document.getElementById('setPagerduty').value.trim() || null,
      email_enabled: document.getElementById('setEmailEnabled').checked,
      quiet_hours_start: qs === '' ? null : parseInt(qs),
      quiet_hours_end: qe === '' ? null : parseInt(qe),
      escalation_minutes: document.getElementById('setEscMinutes').value === '' ? null : parseInt(document.getElementById('setEscMinutes').value),
      escalation_email: document.getElementById('setEscEmail').value.trim() || null,
    });
    showToast('✓ Settings saved');
  } catch (e) { showToast(e.message, true); }
}

// ═══════════════ BILLING ═══════════════
async function loadBilling() {
  try {
    const cfg = await Api.billingConfig();
    document.getElementById('billingCurrent').textContent = `Current plan: ${cfg.current.toUpperCase()}`;
    document.getElementById('billingNote').textContent = cfg.enabled
      ? 'Secure checkout via Stripe.'
      : 'Billing is not configured (set STRIPE_SECRET_KEY in backend .env to enable checkout).';
  } catch (e) { /* ignore */ }
}

async function upgradePlan(plan) {
  try {
    const { url } = await Api.billingCheckout(plan);
    if (url) window.location.href = url;
  } catch (e) { showToast(e.message, true); }
}

function copyStatusUrl() {
  const el = document.getElementById('setStatusUrl');
  el.select();
  navigator.clipboard.writeText(el.value).then(
    () => showToast('✓ Status page URL copied'),
    () => showToast('Copy failed — select manually', true)
  );
}
function openStatusPage() {
  window.open(document.getElementById('setStatusUrl').value, '_blank');
}

// ═══════════════ ENDPOINT DETAIL ═══════════════
async function openDetail(id) {
  setTabByName('detail-panel');
  document.getElementById('detailName').textContent = 'Loading…';
  document.getElementById('detailUrl').textContent = '';
  try {
    const [{ endpoint }, { checks }] = await Promise.all([
      Api.getEndpoint(id),
      Api.getChecks(id, 24),
    ]);
    document.getElementById('detailName').textContent = endpoint.name || endpoint.url;
    document.getElementById('detailUrl').textContent = `${endpoint.method} ${endpoint.url}`;

    // SSL expiry line (https only)
    const sslEl = document.getElementById('detailSsl');
    if (endpoint.ssl_expires_at) {
      const days = Math.floor((new Date(endpoint.ssl_expires_at).getTime() - Date.now()) / 86400000);
      const col = days <= 3 ? 'var(--red)' : days <= 14 ? 'var(--yellow)' : 'var(--green)';
      sslEl.innerHTML = `🔒 TLS cert valid <span style="color:${col}">${days} day(s)</span> — until ${new Date(endpoint.ssl_expires_at).toLocaleDateString()}`;
    } else {
      sslEl.textContent = endpoint.url.startsWith('https://') ? '🔒 TLS cert: checking…' : '';
    }

    const latest = checks[0];
    const st = latest ? statusOf({ last_status: latest.status, last_ms: latest.response_ms, threshold_ms: endpoint.threshold_ms }) : { label: '—' };
    document.getElementById('detailStatus').textContent = latest ? st.label : 'PENDING';
    document.getElementById('detailMs').textContent = latest && latest.response_ms != null ? latest.response_ms + 'ms' : '—';

    const ups = checks.filter(c => c.status === 'up').length;
    document.getElementById('detailUptime').textContent = checks.length ? Math.round(100 * ups / checks.length) + '%' : '—';
    document.getElementById('detailBaseline').textContent = endpoint.avg_ms ? Math.round(endpoint.avg_ms) + 'ms' : '—';

    // chart (oldest → newest) from up-check response times
    const series = checks.slice().reverse().filter(c => c.response_ms != null).map(c => c.response_ms);
    buildChartInto('detailChart', series);
    document.getElementById('detailChartMeta').textContent = `${checks.length} checks / 24h`;

    // recent checks table
    const body = document.getElementById('detailChecksBody');
    body.innerHTML = checks.slice(0, 30).map(c => {
      const cls = c.status === 'up' ? 'pill-green' : c.status === 'timeout' || c.status === 'down' ? 'pill-red' : 'pill-yellow';
      return `<tr>
        <td><span class="status-pill ${cls}">${c.status?.toUpperCase() || '—'}</span></td>
        <td class="ms-val">${c.response_ms != null ? c.response_ms + 'ms' : '—'}</td>
        <td style="font-family:var(--mono);color:var(--text-dim)">${c.status_code ?? '—'}</td>
        <td style="font-family:var(--mono);color:var(--text-dim);font-size:11px">${timeAgo(c.checked_at)}</td>
      </tr>`;
    }).join('') || `<tr><td colspan="4" class="empty-note">No checks yet.</td></tr>`;
  } catch (e) {
    document.getElementById('detailName').textContent = 'Error';
    showToast(e.message, true);
  }
}

// ═══════════════ DEPLOYS ═══════════════
async function loadDeploys() {
  try {
    const { deploys } = await Api.listDeploys();
    const body = document.getElementById('deploysBody');
    body.innerHTML = deploys.length
      ? deploys.map(d => `<tr>
          <td class="endpoint-name">${escapeHtml(d.service || '—')}</td>
          <td style="font-family:var(--mono);color:var(--blue)">${escapeHtml(d.version || '—')}</td>
          <td style="color:var(--text-mid)">${escapeHtml(d.deployed_by || '—')}</td>
          <td style="font-family:var(--mono);color:var(--text-dim);font-size:11px">${timeAgo(d.deployed_at)}</td>
        </tr>`).join('')
      : `<tr><td colspan="4" class="empty-note">No deploys recorded yet.</td></tr>`;
  } catch (e) { showToast(e.message, true); }
}

async function addDeploy() {
  const service = document.getElementById('depService').value.trim();
  const version = document.getElementById('depVersion').value.trim();
  const deployed_by = document.getElementById('depBy').value.trim() || undefined;
  if (!service) { showToast('Service name is required', true); return; }
  try {
    await Api.addDeploy({ service, version, deployed_by });
    document.getElementById('depService').value = '';
    document.getElementById('depVersion').value = '';
    document.getElementById('depBy').value = '';
    showToast('✓ Deploy recorded');
    loadDeploys();
  } catch (e) { showToast(e.message, true); }
}

// ═══════════════ MAINTENANCE WINDOWS ═══════════════
async function loadMaintenance() {
  // populate endpoint dropdown from cache (or fetch)
  const sel = document.getElementById('mwEndpoint');
  let eps = Object.values(endpointsCache);
  if (!eps.length) { try { eps = (await Api.listEndpoints()).endpoints; } catch {} }
  sel.innerHTML = '<option value="">All endpoints</option>' +
    eps.map(e => `<option value="${e.id}">${escapeHtml(e.name || e.url)}</option>`).join('');

  try {
    const { windows } = await Api.listMaintenance();
    const now = Date.now();
    const body = document.getElementById('maintenanceBody');
    body.innerHTML = windows.length ? windows.map(w => {
      const start = new Date(w.starts_at).getTime(), end = new Date(w.ends_at).getTime();
      const state = now < start ? 'Scheduled' : now > end ? 'Ended' : 'ACTIVE';
      const color = state === 'ACTIVE' ? 'var(--yellow)' : state === 'Scheduled' ? 'var(--blue)' : 'var(--text-dim)';
      return `<tr>
        <td class="endpoint-name">${escapeHtml(w.endpoint_name || 'All endpoints')}</td>
        <td style="color:var(--text-mid)">${escapeHtml(w.reason || '—')}</td>
        <td style="font-family:var(--mono);font-size:11px;color:var(--text-dim)">${new Date(w.starts_at).toLocaleString()}</td>
        <td style="font-family:var(--mono);font-size:11px;color:var(--text-dim)">${new Date(w.ends_at).toLocaleString()}</td>
        <td style="font-family:var(--mono);font-size:11px;color:${color}">${state}</td>
        <td><button class="row-action" onclick="deleteMaintenance('${w.id}')">Delete</button></td>
      </tr>`;
    }).join('') : `<tr><td colspan="6" class="empty-note">No maintenance windows scheduled.</td></tr>`;
  } catch (e) { showToast(e.message, true); }
}

async function addMaintenance() {
  const endpoint_id = document.getElementById('mwEndpoint').value || null;
  const reason = document.getElementById('mwReason').value.trim() || null;
  const startV = document.getElementById('mwStart').value;
  const endV = document.getElementById('mwEnd').value;
  if (!startV || !endV) { showToast('Start and end times are required', true); return; }
  try {
    await Api.addMaintenance({
      endpoint_id, reason,
      starts_at: new Date(startV).toISOString(),
      ends_at: new Date(endV).toISOString(),
    });
    document.getElementById('mwReason').value = '';
    showToast('✓ Maintenance window scheduled');
    loadMaintenance();
  } catch (e) { showToast(e.message, true); }
}

async function deleteMaintenance(id) {
  try {
    await Api.deleteMaintenance(id);
    showToast('Window removed');
    loadMaintenance();
  } catch (e) { showToast(e.message, true); }
}

// ═══════════════ HEARTBEATS ═══════════════
async function loadHeartbeats() {
  try {
    const { heartbeats } = await Api.listHeartbeats();
    const body = document.getElementById('heartbeatsBody');
    body.innerHTML = heartbeats.length ? heartbeats.map(h => {
      const pill = h.status === 'up' ? 'pill-green' : h.status === 'down' ? 'pill-red' : 'pill-gray';
      const label = h.status === 'up' ? 'UP' : h.status === 'down' ? 'DOWN' : 'NEW';
      const pingUrl = `${API_BASE}/public/ping/${h.token}`;
      const period = h.period_seconds >= 86400 ? (h.period_seconds / 86400) + 'd'
                   : h.period_seconds >= 3600 ? (h.period_seconds / 3600) + 'h'
                   : (h.period_seconds / 60) + 'm';
      return `<tr>
        <td><span class="status-pill ${pill}">${label}</span></td>
        <td class="endpoint-name">${escapeHtml(h.name)}</td>
        <td style="font-family:var(--mono);color:var(--text-mid)">${period}</td>
        <td style="font-family:var(--mono);font-size:11px;color:var(--text-dim)">${timeAgo(h.last_ping_at)}</td>
        <td><code style="font-size:10px;color:var(--cyan);cursor:pointer" onclick="copyText('${pingUrl}')" title="Click to copy">${pingUrl.replace(API_BASE,'…')}</code></td>
        <td><button class="row-action" onclick="deleteHeartbeat('${h.id}')">Delete</button></td>
      </tr>`;
    }).join('') : `<tr><td colspan="6" class="empty-note">No heartbeats yet. Create one and have your cron job curl its ping URL.</td></tr>`;
  } catch (e) { showToast(e.message, true); }
}

async function addHeartbeat() {
  const name = document.getElementById('hbName').value.trim();
  if (!name) { showToast('Name is required', true); return; }
  try {
    await Api.addHeartbeat({ name, period_seconds: parseInt(document.getElementById('hbPeriod').value) });
    document.getElementById('hbName').value = '';
    showToast('✓ Heartbeat created');
    loadHeartbeats();
  } catch (e) { showToast(e.message, true); }
}

async function deleteHeartbeat(id) {
  try { await Api.deleteHeartbeat(id); showToast('Heartbeat deleted'); loadHeartbeats(); }
  catch (e) { showToast(e.message, true); }
}

function copyText(t) {
  navigator.clipboard.writeText(t).then(() => showToast('✓ Copied ping URL'), () => showToast('Copy failed', true));
}

// Shared chart builder (used by detail page).
function buildChartInto(elId, data) {
  const chart = document.getElementById(elId);
  chart.innerHTML = '';
  if (!data || !data.length) {
    chart.innerHTML = `<div class="empty-note">No response data yet.</div>`;
    return;
  }
  const max = Math.max(...data);
  data.forEach(v => {
    const bar = document.createElement('div');
    bar.className = 'rt-bar';
    bar.style.height = (v / max * 100) + '%';
    bar.style.background = v > 170 ? 'rgba(239,68,68,0.5)' : v > 150 ? 'rgba(245,158,11,0.5)' : 'rgba(59,130,246,0.5)';
    bar.title = v + 'ms';
    chart.appendChild(bar);
  });
}

async function sendTestAlert() {
  try {
    const { message } = await Api.testNotify();
    showToast('✓ ' + message);
  } catch (e) { showToast(e.message, true); }
}

// ═══════════════ HELPERS ═══════════════
function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function timeAgo(ts) {
  if (!ts) return 'never';
  const s = (Date.now() - new Date(ts).getTime()) / 1000;
  if (s < 60) return Math.max(0, Math.round(s)) + 's ago';
  if (s < 3600) return Math.round(s / 60) + 'm ago';
  if (s < 86400) return Math.round(s / 3600) + 'h ago';
  return Math.round(s / 86400) + 'd ago';
}

function updateTime() {
  const el = document.getElementById('lastUpdated');
  if (el) el.textContent = new Date().toLocaleTimeString();
}

function showToast(msg, isError) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.toggle('error', !!isError);
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3000);
}

function startRefresh() {
  stopRefresh();
  refreshTimer = setInterval(() => {
    if (document.getElementById('dashboard').classList.contains('active')) {
      updateTime();
      loadStats();
      loadEndpoints();
      loadAlerts();
      loadTrend();
    }
  }, 15000);
}
function stopRefresh() { if (refreshTimer) { clearInterval(refreshTimer); refreshTimer = null; } }

// ═══════════════ LANDING PREVIEW CHART ═══════════════
function buildPreviewChart() {
  const data = [30,45,38,52,41,60,48,35,70,42,80,55,45,38,90,62,50,40,35,48,55,62,45,38];
  const chart = document.getElementById('previewChart');
  if (!chart) return;
  const max = Math.max(...data);
  data.forEach(v => {
    const bar = document.createElement('div');
    bar.className = 'bar' + (v > 75 ? ' spike' : '');
    bar.style.height = (v / max * 100) + '%';
    chart.appendChild(bar);
  });
}

// ═══════════════ INIT ═══════════════
buildPreviewChart();
updateTime();
updateNav();
// Auto-resume session if a valid token is already stored.
if (Auth.token) {
  Api.me()
    .then(({ user }) => { Auth.user = user; showDashboard(); })
    .catch(() => { Auth.clear(); updateNav(); }); // token expired/invalid → stay on landing
}
