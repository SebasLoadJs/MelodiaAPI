(function () {
  function fmtAgo(iso) {
    try {
      const t = new Date(iso).getTime();
      if (!Number.isFinite(t)) return '';
      const sec = Math.max(0, Math.floor((Date.now() - t) / 1000));
      if (sec < 10) return 'just now';
      if (sec < 60) return `${sec}s ago`;
      const min = Math.floor(sec / 60);
      if (min < 60) return `${min}m ago`;
      const h = Math.floor(min / 60);
      if (h < 24) return `${h}h ago`;
      const d = Math.floor(h / 24);
      return `${d}d ago`;
    } catch {
      return '';
    }
  }

  async function fetchStatus() {
    const res = await fetch('/status.json');
    if (!res.ok) throw new Error('No se pudo cargar status');
    const data = await res.json();
    return data && data.result ? data.result : null;
  }

  function escape(s) {
    return window.MelodiaApp.escapeHtml(s);
  }

  function renderServices(root, services) {
    const entries = Object.entries(services || {});
    if (!entries.length) {
      root.innerHTML = '<div class="status-empty">No hay servicios monitoreados.</div>';
      return;
    }

    root.innerHTML = entries
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
      .map(([k, v]) => {
        const up = v && typeof v.up === 'boolean' ? v.up : null;
        const cls = up === true ? 'up' : up === false ? 'down' : 'unknown';
        const label = up === true ? 'UP' : up === false ? 'DOWN' : 'UNKNOWN';
        const latency = v && typeof v.lastLatencyMs === 'number' ? `${v.lastLatencyMs} ms` : '-';
        const checked = v && v.lastCheckedAt ? fmtAgo(v.lastCheckedAt) : '';
        const err = v && v.lastError ? escape(v.lastError) : '';
        return `
          <article class="status-service ${cls}" data-target="${escape(k)}">
            <div class="status-service-top">
              <div class="status-service-name">${escape(k)}</div>
              <div class="status-pill ${cls}">${label}</div>
            </div>
            <div class="status-service-meta">
              <div class="status-meta"><span>Latency</span><strong>${escape(latency)}</strong></div>
              <div class="status-meta"><span>Checked</span><strong>${escape(checked || '-') || '-'}</strong></div>
            </div>
            ${err ? `<div class="status-service-err">${err}</div>` : ''}
          </article>
        `;
      })
      .join('');
  }

  function renderIncidents(root, incidents) {
    const arr = Array.isArray(incidents) ? incidents : [];
    if (!arr.length) {
      root.innerHTML = '<div class="status-empty">Sin incidentes recientes.</div>';
      return;
    }

    root.innerHTML = arr
      .map((it) => {
        const open = !it.endedAt;
        const cls = open ? 'open' : 'closed';
        const title = escape(it.target || 'service');
        const t = it.startedAt ? new Date(it.startedAt).toLocaleString() : '';
        const end = it.endedAt ? new Date(it.endedAt).toLocaleString() : '';
        const badge = open ? 'OPEN' : 'RESOLVED';
        return `
          <div class="incident-item ${cls}">
            <div class="incident-top">
              <div class="incident-title">${title}</div>
              <div class="incident-badge">${badge}</div>
            </div>
            <div class="incident-time">${escape(t)}${end ? ' -> ' + escape(end) : ''}</div>
          </div>
        `;
      })
      .join('');
  }

  function renderBroadcasts(root, broadcasts) {
    const arr = Array.isArray(broadcasts) ? broadcasts : [];
    if (!arr.length) {
      root.innerHTML = '<div class="status-empty">Sin anuncios.</div>';
      return;
    }

    root.innerHTML = arr
      .map((b) => {
        const t = b.createdAt ? new Date(b.createdAt).toLocaleString() : '';
        const title = escape(b.title || 'Broadcast');
        const body = escape(b.body || '');
        const href = b.href ? String(b.href) : '';
        const link = href ? `<a class="broadcast-link" href="${escape(href)}">Open</a>` : '';
        return `
          <div class="broadcast-item">
            <div class="broadcast-top">
              <div class="broadcast-title">${title}</div>
              <div class="broadcast-time">${escape(t)}</div>
            </div>
            <div class="broadcast-body">${body}</div>
            ${link}
          </div>
        `;
      })
      .join('');
  }

  function safeEscapeForAttr(v) {
    try {
      if (window.CSS && typeof CSS.escape === 'function') return CSS.escape(v);
      return String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    } catch {
      return String(v);
    }
  }

  function updateServiceCard(root, target, p) {
    const safe = safeEscapeForAttr(target);
    const el = root.querySelector(`[data-target="${safe}"]`);
    if (!el) return;

    const up = typeof p.up === 'boolean' ? p.up : null;
    const nextState = up === true ? 'up' : up === false ? 'down' : 'unknown';
    const prevState = el.getAttribute('data-up') || '';
    const changed = !!prevState && prevState !== nextState;
    el.setAttribute('data-up', nextState);

    el.classList.remove('up', 'down', 'unknown');
    el.classList.add(nextState);

    const pill = el.querySelector('.status-pill');
    if (pill) {
      pill.classList.remove('up', 'down', 'unknown');
      pill.classList.add(nextState);
      pill.textContent = up === true ? 'UP' : up === false ? 'DOWN' : 'UNKNOWN';
    }

    // Animate only when state changes (avoid flashing on every poll).
    if (changed) {
      try {
        el.classList.remove('status-flash');
        void el.offsetWidth;
        el.classList.add('status-flash');
        setTimeout(() => {
          try { el.classList.remove('status-flash'); } catch {}
        }, 900);
      } catch {
        // ignore
      }
    }

    const metas = el.querySelectorAll('.status-meta strong');
    if (metas && metas.length >= 2) {
      metas[0].textContent = typeof p.lastLatencyMs === 'number' ? `${p.lastLatencyMs} ms` : '-';
      metas[1].textContent = p.lastCheckedAt ? fmtAgo(p.lastCheckedAt) : '-';
    }

    const err = p.lastError ? String(p.lastError) : '';
    const errBox = el.querySelector('.status-service-err');
    if (err) {
      if (errBox) errBox.textContent = err;
      else {
        const div = document.createElement('div');
        div.className = 'status-service-err';
        div.textContent = err;
        el.appendChild(div);
      }
    } else if (errBox) {
      errBox.remove();
    }
  }

  function throttle(fn, ms) {
    let t = 0;
    let pending = false;
    return async () => {
      const now = Date.now();
      if (now - t > ms) {
        t = now;
        pending = false;
        await fn();
        return;
      }
      if (pending) return;
      pending = true;
      setTimeout(async () => {
        pending = false;
        t = Date.now();
        await fn();
      }, ms);
    };
  }

  window.MelodiaApp.ready.then(() => {
    const servicesEl = document.getElementById('statusServices');
    const incidentsEl = document.getElementById('statusIncidents');
    const broadcastsEl = document.getElementById('statusBroadcasts');
    const refreshBtn = document.getElementById('statusRefresh');

    if (!servicesEl || !incidentsEl || !broadcastsEl) return;

    const reload = throttle(async () => {
      const r = await fetchStatus();
      if (!r) return;
      renderServices(servicesEl, r.services);
      renderIncidents(incidentsEl, r.incidents);
      renderBroadcasts(broadcastsEl, r.broadcasts);
    }, 2500);

    reload().catch(() => {});

    if (refreshBtn) {
      refreshBtn.addEventListener('click', async () => {
        try {
          await reload();
          window.MelodiaApp.showToast('Status actualizado', 'success');
        } catch (e) {
          window.MelodiaApp.showToast(e && e.message ? e.message : 'Error', 'error');
        }
      });
    }

    window.MelodiaApp.on('monitor:update', (p) => {
      if (!p || !p.target) return;
      updateServiceCard(servicesEl, String(p.target), p);
    });

    window.MelodiaApp.on('notification:new', reload);
  });
})();
