// Public status page — standalone, no auth. Reads ?user=<id> and renders uptime.
(function () {
  const API_BASE = (location.protocol.startsWith('http') && location.port !== '5500')
    ? location.origin
    : 'http://localhost:4000';

  const params = new URLSearchParams(location.search);
  const userId = params.get('user');
  const banner = document.getElementById('banner');
  const list = document.getElementById('list');

  function timeAgo(ts) {
    if (!ts) return 'never';
    const s = (Date.now() - new Date(ts).getTime()) / 1000;
    if (s < 60) return Math.max(0, Math.round(s)) + 's ago';
    if (s < 3600) return Math.round(s / 60) + 'm ago';
    if (s < 86400) return Math.round(s / 3600) + 'h ago';
    return Math.round(s / 86400) + 'd ago';
  }

  function pill(status) {
    if (status === 'up') return { dot: 'var(--green)', label: 'Operational', cls: 'pill-green' };
    if (status === 'down' || status === 'timeout') return { dot: 'var(--red)', label: 'Down', cls: 'pill-red' };
    if (!status) return { dot: 'var(--text-dim)', label: 'Pending', cls: 'pill-gray' };
    return { dot: 'var(--yellow)', label: 'Degraded', cls: 'pill-yellow' };
  }

  if (!userId) {
    banner.className = 'status-banner bad';
    banner.innerHTML = '<div class="big">Missing ?user= parameter</div>';
    return;
  }

  fetch(`${API_BASE}/public/status/${userId}`)
    .then(r => { if (!r.ok) throw new Error('Status page not found'); return r.json(); })
    .then(data => {
      if (data.team) document.getElementById('teamName').textContent = `${data.team} — Service Status`;

      const ok = data.all_operational;
      banner.className = 'status-banner ' + (ok ? 'ok' : 'bad');
      banner.innerHTML = `
        <span class="status-dot" style="background:${ok ? 'var(--green)' : 'var(--red)'}"></span>
        <div class="big" style="color:${ok ? 'var(--green)' : 'var(--red)'}">
          ${ok ? 'All systems operational' : 'Some systems are experiencing issues'}
        </div>`;

      if (!data.endpoints.length) {
        list.innerHTML = '<div class="srow"><div class="sname">No public endpoints.</div></div>';
        return;
      }
      list.innerHTML = data.endpoints.map(e => {
        const p = pill(e.last_status);
        return `<div class="srow">
          <span class="status-dot" style="background:${p.dot}"></span>
          <div class="sname"><b>${escapeHtml(e.name || e.host)}</b><div>${escapeHtml(e.host)} · checked ${timeAgo(e.last_checked_at)}</div></div>
          <span class="status-pill ${p.cls}">${p.label}</span>
          <span class="sup" style="min-width:64px;text-align:right;color:var(--text-mid)">${e.uptime_pct != null ? e.uptime_pct + '%' : '—'}</span>
        </div>`;
      }).join('');
    })
    .catch(err => {
      banner.className = 'status-banner bad';
      banner.innerHTML = `<div class="big">${escapeHtml(err.message)}</div>`;
    });

  window.subscribe = function () {
    const email = document.getElementById('subEmail').value.trim();
    const msg = document.getElementById('subMsg');
    fetch(`${API_BASE}/public/subscribe/${userId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    })
      .then(r => r.json().then(d => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        msg.style.color = ok ? 'var(--green)' : 'var(--red)';
        msg.textContent = ok ? '✓ Subscribed — you\'ll be notified of incidents.' : (d.error || 'Failed');
        if (ok) document.getElementById('subEmail').value = '';
      })
      .catch(() => { msg.style.color = 'var(--red)'; msg.textContent = 'Network error'; });
  };

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, c =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
})();
