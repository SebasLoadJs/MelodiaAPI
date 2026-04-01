(function () {
  async function loadStatusOnce() {
    const res = await fetch('/status.json');
    if (!res.ok) throw new Error('No se pudo cargar status');
    const data = await res.json();
    return data && data.result ? data.result : null;
  }

  function fmtAgo(iso) {
    try {
      const t = new Date(iso).getTime();
      if (!Number.isFinite(t)) return '-';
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
      return '-';
    }
  }

  function renderBroadcasts(list) {
    const box = document.getElementById('homeBroadcasts');
    if (!box) return;
    const broadcasts = Array.isArray(list) ? list : [];
    if (!broadcasts.length) {
      box.innerHTML = '<div class="status-empty">Sin anuncios.</div>';
      return;
    }

    box.innerHTML = broadcasts
      .slice(0, 6)
      .map((b) => {
        const t = b.createdAt ? new Date(b.createdAt).toLocaleString() : '';
        const title = window.MelodiaApp.escapeHtml(b.title || 'Broadcast');
        const body = window.MelodiaApp.escapeHtml(b.body || '');
        const href = b.href ? String(b.href) : '';
        const link = href ? `<a class="broadcast-link" href="${window.MelodiaApp.escapeHtml(href)}">Open</a>` : '';
        return `
          <div class="broadcast-item">
            <div class="broadcast-top">
              <div class="broadcast-title">${title}</div>
              <div class="broadcast-time">${window.MelodiaApp.escapeHtml(t)}</div>
            </div>
            <div class="broadcast-body">${body}</div>
            ${link}
          </div>
        `;
      })
      .join('');
  }

  function renderSummary(result) {
    const servicesCountEl = document.getElementById('homeServicesCount');
    const downCountEl = document.getElementById('homeDownCount');
    const lastCheckEl = document.getElementById('homeLastCheck');

    const services = result && result.services ? result.services : {};
    const entries = Object.values(services);

    const total = entries.length;
    const down = entries.filter((s) => s && s.up === false).length;
    let lastCheckedAt = null;
    for (const s of entries) {
      if (!s || !s.lastCheckedAt) continue;
      if (!lastCheckedAt || String(s.lastCheckedAt) > String(lastCheckedAt)) lastCheckedAt = s.lastCheckedAt;
    }

    if (servicesCountEl) servicesCountEl.textContent = String(total);
    if (downCountEl) downCountEl.textContent = String(down);
    if (lastCheckEl) lastCheckEl.textContent = lastCheckedAt ? fmtAgo(lastCheckedAt) : '-';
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
    const refresh = throttle(async () => {
      try {
        const r = await loadStatusOnce();
        if (!r) return;
        renderSummary(r);
        renderBroadcasts(r.broadcasts);
      } catch {
        // ignore
      }
    }, 3000);

    refresh();

    window.MelodiaApp.on('monitor:update', refresh);
    window.MelodiaApp.on('notification:new', refresh);
  });
})();
