(function () {
  try {
    document.documentElement.classList.add('js');
  } catch {}

  const app = (window.MelodiaApp = window.MelodiaApp || {});

  const state = (app.state = app.state || {
    settings: null,
    me: null,
    billing: null,
    socket: null
  });

  const events = new EventTarget();
  app.on = (name, fn) => {
    events.addEventListener(String(name), (ev) => {
      try {
        fn(ev.detail);
      } catch {
        // ignore
      }
    });
  };
  app.emit = (name, detail) => {
    try {
      events.dispatchEvent(new CustomEvent(String(name), { detail }));
    } catch {
      // ignore
    }
  };

  let readyResolve;
  app.ready = new Promise((r) => {
    readyResolve = r;
  });

  function el(id) {
    return document.getElementById(id);
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  app.escapeHtml = escapeHtml;

  function activityPct(used) {
    const u = Math.max(0, Number(used) || 0);
    if (!u) return 0;
    // Soft-cap meter for unlimited plans (purely visual).
    const k = 400;
    const p = 1 - Math.exp(-u / k);
    return Math.max(0, Math.min(1, Math.max(0.03, p)));
  }
  app.activityPct = activityPct;

  function fmtTime(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleString();
    } catch {
      return '';
    }
  }

  function pulseClass(node, className, ms) {
    try {
      if (!node) return;
      node.classList.remove(className);
      void node.offsetWidth;
      node.classList.add(className);
      setTimeout(() => {
        try { node.classList.remove(className); } catch {}
      }, Number(ms || 900));
    } catch {
      // ignore
    }
  }

  function showToast(message, type) {
    const toast = el('notificationToast');
    if (!toast || !window.bootstrap || !bootstrap.Toast) {
      try {
        console.log('[toast]', type || 'info', message);
      } catch {}
      return;
    }

    const toastBody = toast.querySelector('.toast-body');
    const toastTitle = toast.querySelector('.toast-title');
    const toastIcon = toast.querySelector('.toast-icon');

    if (toastBody) toastBody.textContent = String(message || '');
    const t = String(type || 'info');

    const color =
      t === 'success'
        ? 'var(--success-color)'
        : t === 'error'
          ? 'var(--error-color)'
          : t === 'warning'
            ? 'var(--warning-color)'
            : 'var(--primary-color)';

    toast.style.borderLeftColor = color;
    if (toastTitle) toastTitle.textContent = t.charAt(0).toUpperCase() + t.slice(1);
    if (toastIcon) {
      const iconName =
        t === 'success'
          ? 'check-circle'
          : t === 'error'
            ? 'exclamation-circle'
            : t === 'warning'
              ? 'triangle-exclamation'
              : 'info-circle';
      toastIcon.className = `toast-icon fas fa-${iconName} me-2`;
      toastIcon.style.color = color;
    }

    try {
      toast.classList.remove('toast-pop');
      void toast.offsetWidth;
      toast.classList.add('toast-pop');
      setTimeout(() => {
        try { toast.classList.remove('toast-pop'); } catch {}
      }, 900);
    } catch {
      // ignore
    }

    try {
      const bsToast = new bootstrap.Toast(toast);
      bsToast.show();
    } catch {
      // ignore
    }
  }
  app.showToast = showToast;

  let settingsPromise = null;
  async function whenSettings() {
    if (state.settings) return state.settings;
    if (settingsPromise) return settingsPromise;

    settingsPromise = (async () => {
      try {
        const res = await fetch('/settings.json', { credentials: 'same-origin' });
        if (res.status === 401) throw new Error('Unauthorized');
        if (!res.ok) throw new Error('No se pudo cargar settings');
        const settings = await res.json();
        state.settings = settings;
        applySettings(settings);
        return settings;
      } catch (e) {
        // Allow retry on transient failures.
        settingsPromise = null;
        throw e;
      }
    })();

    return settingsPromise;
  }
  app.whenSettings = whenSettings;

  function applySettings(settings) {
    if (!settings || typeof settings !== 'object') return;

    try {
      const currentYear = new Date().getFullYear();
      const name = settings.name || 'MelodiaAPI';
      document.title = name;

      const page = el('page');
      if (page && page.tagName && page.tagName.toLowerCase() === 'title') {
        page.textContent = name;
      }

      const wm = el('wm');
      if (wm) wm.textContent = `© ${currentYear} ${(settings.apiSettings && settings.apiSettings.creator) || 'Melodia'}. All rights reserved.`;

      const sideNavName = el('sideNavName');
      if (sideNavName) sideNavName.textContent = name;

      const versionHeader = el('versionHeader');
      if (versionHeader) versionHeader.textContent = (settings.header && settings.header.status) || 'Active!';

      const heroName = el('name');
      if (heroName) heroName.textContent = name;

      const version = el('version');
      if (version) version.textContent = settings.version || 'v1.0';

      const desc = el('description');
      if (desc) desc.textContent = settings.description || "Simple Web API's";

      const dynamicImage = el('dynamicImage');
      if (dynamicImage) {
        if (settings.bannerImage) dynamicImage.src = settings.bannerImage;
        dynamicImage.onerror = () => {
          dynamicImage.src = '/src/banner-oguricap.jpg';
        };
      }

      const apiLinks = el('apiLinks');
      if (apiLinks && Array.isArray(settings.links) && settings.links.length) {
        apiLinks.innerHTML = '';
        settings.links.forEach((l, idx) => {
          if (!l || !l.url || !l.name) return;
          const a = document.createElement('a');
          a.href = l.url;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.className = 'api-link';
          a.style.animationDelay = `${idx * 0.08}s`;

          const url = String(l.url);
          if (url.includes('github')) a.innerHTML = `<i class="fab fa-github"></i> ${escapeHtml(l.name)}`;
          else if (url.includes('docs') || url.includes('documentation')) a.innerHTML = `<i class="fas fa-book"></i> ${escapeHtml(l.name)}`;
          else a.innerHTML = `<i class="fas fa-external-link-alt"></i> ${escapeHtml(l.name)}`;

          apiLinks.appendChild(a);
        });
      }
    } catch {
      // ignore
    }
  }

  let mePromise = null;
  async function whenMe() {
    if (state.me) return state.me;
    if (mePromise) return mePromise;

    mePromise = (async () => {
      const res = await fetch('/me');
      if (res.status === 401) {
        const next = location.pathname + location.search;
        location.href = '/login?next=' + encodeURIComponent(next);
        return null;
      }
      if (!res.ok) throw new Error('No se pudo cargar tu cuenta');
      const data = await res.json();
      const me = data && data.result ? data.result : null;
      state.me = me;
      app.emit('me:update', me);
      applyRoleUI(me);
      return me;
    })();

    return mePromise;
  }
  app.whenMe = whenMe;

  let billingPromise = null;
  async function whenBilling(force) {
    if (force) {
      state.billing = null;
      billingPromise = null;
    }

    if (state.billing) return state.billing;
    if (billingPromise) return billingPromise;

    billingPromise = (async () => {
      try {
        const res = await fetch('/me/billing', { credentials: 'same-origin' });
        if (res.status === 401) return null;
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error((data && data.error) ? data.error : 'No se pudo cargar billing');

        const result = data && data.result ? data.result : null;
        state.billing = result;
        app.emit('billing:update', result);
        return result;
      } catch (e) {
        billingPromise = null;
        throw e;
      }
    })();

    return billingPromise;
  }
  app.whenBilling = whenBilling;

  function applyBillingUsagePatch(payload) {
    const p = payload && typeof payload === 'object' ? payload : {};
    const nextCount = Number(p.count);
    if (!Number.isFinite(nextCount) || nextCount < 0) return;

    const monthStart = p.monthStart ? String(p.monthStart) : null;
    const nextLimit = (Object.prototype.hasOwnProperty.call(p, 'limit') ? p.limit : undefined);

    const cur = (state.billing && typeof state.billing === 'object') ? state.billing : { plan: null, subscription: null, usage: null };
    const prevUsed = cur.usage && typeof cur.usage.count === 'number' ? Number(cur.usage.count) : 0;

    const usage = (cur.usage && typeof cur.usage === 'object') ? { ...cur.usage } : {};
    usage.count = nextCount;
    if (monthStart) usage.monthStart = monthStart;
    cur.usage = usage;

    if (nextLimit === null || typeof nextLimit === 'number') {
      const plan = (cur.plan && typeof cur.plan === 'object') ? { ...cur.plan } : {};
      plan.monthlyRequestLimit = nextLimit;
      if (p.planId) plan.id = String(p.planId);
      cur.plan = plan;
    }

    state.billing = cur;
    try {
      billingPromise = Promise.resolve(cur);
    } catch {}

    app.emit('billing:update', cur);

    // Pulse UI when usage increases.
    if (nextCount > prevUsed) {
      pulseClass(el('acctBtn'), 'usage-bump', 900);
      pulseClass(el('usageBar'), 'usage-bump', 900);
      pulseClass(el('usageHud'), 'usage-bump', 900);
      pulseClass(document.querySelector('.acct-plan-mini'), 'usage-bump', 900);
    }

    // Optional per-key usage update
    if (p.apiKeyId && typeof p.keyCount === 'number' && Number.isFinite(Number(p.keyCount))) {
      app.emit('apikey:usage', {
        apiKeyId: String(p.apiKeyId),
        monthStart: monthStart,
        count: Number(p.keyCount)
      });
    }
  }

  function applyRoleUI(me) {
    const role = me && me.role ? String(me.role).toLowerCase() : '';
    const isOwner = role === 'owner';
    const isStaff = role === 'owner' || role === 'developer';

    const ownerLink = el('ownerNavLink');
    if (ownerLink) ownerLink.classList.toggle('d-none', !isOwner);

    const ownerSettingsLink = el('ownerSettingsNavLink');
    if (ownerSettingsLink) ownerSettingsLink.classList.toggle('d-none', !isOwner);

    const staffUsersLink = el('staffUsersNavLink');
    if (staffUsersLink) staffUsersLink.classList.toggle('d-none', !isStaff);
  }

  function initNav() {
    const sideNav = document.querySelector('.side-nav');
    const mainWrapper = document.querySelector('.main-wrapper');
    const navCollapseBtn = document.querySelector('.nav-collapse-btn');
    const menuToggle = document.querySelector('.menu-toggle');

    if (navCollapseBtn && sideNav && mainWrapper) {
      navCollapseBtn.addEventListener('click', () => {
        sideNav.classList.toggle('collapsed');
        mainWrapper.classList.toggle('nav-collapsed');
      });
    }

    if (menuToggle && sideNav) {
      menuToggle.addEventListener('click', () => {
        sideNav.classList.toggle('active');
      });

      document.addEventListener('click', (e) => {
        if (!sideNav.classList.contains('active')) return;
        if (window.innerWidth >= 992) return;
        if (e.target.closest('.side-nav') || e.target.closest('.menu-toggle')) return;
        sideNav.classList.remove('active');
      });
    }

    // Active link based on pathname
    const current = location.pathname || '/';
    document.querySelectorAll('.side-nav-link').forEach((a) => {
      try {
        const href = a.getAttribute('href') || '';
        if (!href || href.startsWith('http') || href.startsWith('mailto:')) return;
        const p = new URL(href, location.origin).pathname;
        a.classList.toggle('active', p === current);
      } catch {
        // ignore
      }
    });
  }

  function ensureHeaderThemeToggle() {
    const headerActions = document.querySelector('.header-actions');
    if (!headerActions) return null;

    let btn = headerActions.querySelector('[data-theme-toggle="button"]');
    if (btn) return btn;

    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'theme-toggle-header';
    btn.setAttribute('data-theme-toggle', 'button');
    btn.setAttribute('aria-label', 'Cambiar tema');
    btn.setAttribute('aria-pressed', 'false');
    btn.setAttribute('title', 'Cambiar tema');
    btn.innerHTML = `
      <span class="theme-toggle-icons" aria-hidden="true">
        <i class="fas fa-sun theme-ico theme-ico-sun"></i>
        <i class="fas fa-moon theme-ico theme-ico-moon"></i>
      </span>
    `;

    const notif = headerActions.querySelector('#notifBell');
    if (notif) headerActions.insertBefore(btn, notif);
    else headerActions.prepend(btn);
    return btn;
  }

  function initTheme() {
    ensureHeaderThemeToggle();

    const switches = Array.from(document.querySelectorAll('input#themeToggle, input[data-theme-toggle="switch"]'));
    const buttons = Array.from(document.querySelectorAll('[data-theme-toggle="button"]'));
    if (!switches.length && !buttons.length) return;

    const applyTheme = (isDark, opts) => {
      const options = opts && typeof opts === 'object' ? opts : {};
      const persist = options.persist !== false;
      const notify = !!options.notify;

      document.body.classList.toggle('dark-mode', !!isDark);

      switches.forEach((input) => {
        try { input.checked = !!isDark; } catch {}
      });

      buttons.forEach((btn) => {
        try {
          btn.classList.toggle('is-dark', !!isDark);
          btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
          btn.setAttribute('title', isDark ? 'Tema oscuro activo' : 'Tema claro activo');
        } catch {
          // ignore
        }
      });

      if (persist) {
        try { localStorage.setItem('darkMode', String(!!isDark)); } catch {}
      }

      if (notify) {
        showToast(isDark ? 'Dark mode' : 'Light mode', 'success');
      }
    };

    let initial = document.body.classList.contains('dark-mode');
    try {
      const saved = localStorage.getItem('darkMode');
      if (saved === 'true' || saved === 'false') initial = saved === 'true';
    } catch {
      // ignore
    }
    applyTheme(initial, { persist: false, notify: false });

    switches.forEach((toggle) => {
      toggle.addEventListener('change', () => {
        applyTheme(!!toggle.checked, { persist: true, notify: true });
      });
    });

    buttons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = !document.body.classList.contains('dark-mode');
        applyTheme(next, { persist: true, notify: true });
      });
    });
  }

  function initPointerGlow() {
    try {
      const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
      if (reduce && reduce.matches) return;

      const fine = window.matchMedia && window.matchMedia('(pointer: fine)');
      if (fine && !fine.matches) return;

      const root = document.documentElement;
      let raf = 0;
      let px = 0;
      let py = 0;

      const apply = () => {
        raf = 0;
        root.style.setProperty('--pointer-x', px + 'px');
        root.style.setProperty('--pointer-y', py + 'px');
      };

      const onMove = (e) => {
        if (!e) return;
        const x = typeof e.clientX === 'number' ? e.clientX : NaN;
        const y = typeof e.clientY === 'number' ? e.clientY : NaN;
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        px = x;
        py = y;
        root.style.setProperty('--pointer-opacity', '1');
        if (!raf) raf = requestAnimationFrame(apply);
      };

      const hide = () => {
        try {
          root.style.setProperty('--pointer-opacity', '0');
        } catch {}
      };

      // Default position (center-ish) until first move.
      try {
        root.style.setProperty('--pointer-opacity', '0');
        root.style.setProperty('--pointer-x', '50vw');
        root.style.setProperty('--pointer-y', '22vh');
      } catch {}

      document.addEventListener('pointermove', onMove, { passive: true });
      document.addEventListener('pointerdown', onMove, { passive: true });
      window.addEventListener('blur', hide);
      document.addEventListener('mouseleave', hide);
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) hide();
      });
    } catch {
      // ignore
    }
  }

  function initLoading() {
    const loadingScreen = el('loadingScreen');
    if (!loadingScreen) return { stop: () => {} };

    document.body.classList.add('no-scroll');

    const stop = () => {
      setTimeout(() => {
        loadingScreen.classList.add('fade-out');
        setTimeout(() => {
          loadingScreen.style.display = 'none';
          document.body.classList.remove('no-scroll');
        }, 500);
      }, 650);
    };

    return { stop };
  }

  function initSocket() {
    if (typeof window.io !== 'function') return;

    try {
      const socket = window.io({
        transports: ['websocket', 'polling'],
        withCredentials: true
      });
      state.socket = socket;

      socket.on('connect', () => {
        app.emit('socket:connect', { ok: true });
      });
      socket.on('disconnect', () => {
        app.emit('socket:disconnect', { ok: false });
      });

      socket.on('notification:new', (n) => {
        app.emit('notification:new', n);
      });

      socket.on('monitor:update', (p) => {
        app.emit('monitor:update', p);
      });

      socket.on('monitor:alert', (p) => {
        app.emit('monitor:alert', p);
      });

      socket.on('billing:usage', (p) => {
        try {
          applyBillingUsagePatch(p);
        } catch {
          // ignore
        }
      });
    } catch {
      // ignore
    }
  }

  function initNotifications() {
    const notif = {
      bell: el('notifBell'),
      badge: el('notifBadge'),
      panel: el('notifPanel'),
      list: el('notifList'),
      readAll: el('notifReadAll'),
      clearAll: null,
      open: false,
      sse: null,
      lastUnread: 0
    };

    function ensureActions() {
      if (!notif.panel) return;
      const head = notif.panel.querySelector('.notif-head');
      if (!head) return;

      let actions = head.querySelector('.notif-actions');
      if (!actions) {
        actions = document.createElement('div');
        actions.className = 'notif-actions';
        head.appendChild(actions);
      }

      if (notif.readAll && notif.readAll.parentElement !== actions) {
        actions.appendChild(notif.readAll);
      }

      let clearBtn = head.querySelector('#notifClearAll');
      if (!clearBtn) {
        clearBtn = document.createElement('button');
        clearBtn.id = 'notifClearAll';
        clearBtn.className = 'notif-action notif-action-danger';
        clearBtn.type = 'button';
        clearBtn.textContent = 'Eliminar todo';
        actions.appendChild(clearBtn);
      }

      notif.clearAll = clearBtn;
    }

    function setBadge(unread) {
      const n = Number(unread || 0);
      const prev = Number(notif.lastUnread || 0);
      notif.lastUnread = n;
      if (!notif.badge) return;
      if (n > 0) {
        notif.badge.textContent = String(Math.min(n, 99));
        notif.badge.classList.remove('d-none');
      } else {
        notif.badge.textContent = '0';
        notif.badge.classList.add('d-none');
      }

      // Liven up indicators when unread increases.
      if (n > prev) {
        try {
          if (notif.badge) {
            notif.badge.classList.remove('notif-pop');
            void notif.badge.offsetWidth;
            notif.badge.classList.add('notif-pop');
            setTimeout(() => {
              try { notif.badge.classList.remove('notif-pop'); } catch {}
            }, 900);
          }

          if (notif.bell) {
            notif.bell.classList.remove('notif-wiggle');
            void notif.bell.offsetWidth;
            notif.bell.classList.add('notif-wiggle');
            setTimeout(() => {
              try { notif.bell.classList.remove('notif-wiggle'); } catch {}
            }, 900);
          }
        } catch {
          // ignore
        }
      }
    }

    async function fetchNotifications() {
      const res = await fetch('/notifications?limit=25');
      if (res.status === 401) return null;
      if (!res.ok) throw new Error('No se pudo cargar notificaciones');
      const data = await res.json();
      const unread = data && data.result ? data.result.unread : 0;
      const items = data && data.result ? data.result.notifications : [];
      setBadge(unread);
      renderList(items);
      return { unread, items };
    }

    function renderList(items) {
      if (!notif.list) return;
      const arr = Array.isArray(items) ? items : [];
      if (!arr.length) {
        notif.list.innerHTML = '<div class="notif-empty">No hay notificaciones.</div>';
        return;
      }

      notif.list.innerHTML = arr
        .map((n) => {
          const isRead = !!n.readAt;
          const title = escapeHtml(n.title || '');
          const body = escapeHtml(n.body || '');
          const time = fmtTime(n.createdAt);
          const href = n.href ? String(n.href) : '';
          return `
            <article class="notif-item ${isRead ? 'read' : ''}" data-id="${escapeHtml(n.id)}" data-href="${escapeHtml(href)}">
              <span class="notif-dot" aria-hidden="true"></span>
              <div class="notif-meta">
                <p class="notif-item-title">${title}</p>
                <p class="notif-item-body">${body}</p>
                <p class="notif-item-time">${escapeHtml(time)}</p>
              </div>
            </article>
          `;
        })
        .join('');
    }

    async function refreshUnread() {
      try {
        const res = await fetch('/notifications/unread');
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        const unread = data && data.result ? data.result.unread : null;
        if (typeof unread === 'number') setBadge(unread);
      } catch {
        // ignore
      }
    }

    function openPanel() {
      if (!notif.panel) return;
      notif.open = true;
      notif.panel.classList.add('open');
      notif.panel.setAttribute('aria-hidden', 'false');
      fetchNotifications().catch((e) => showToast(e && e.message ? e.message : 'Error', 'error'));
    }

    function closePanel() {
      if (!notif.panel) return;
      notif.open = false;
      notif.panel.classList.remove('open');
      notif.panel.setAttribute('aria-hidden', 'true');
    }

    if (notif.bell && notif.panel) {
      notif.bell.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (notif.open) closePanel();
        else openPanel();
      });

      document.addEventListener('click', (e) => {
        if (!notif.open) return;
        if (e.target.closest('#notifPanel') || e.target.closest('#notifBell')) return;
        closePanel();
      });
    }

    if (notif.readAll) {
      notif.readAll.addEventListener('click', async (e) => {
        e.preventDefault();
        try {
          const res = await fetch('/notifications/read-all', { method: 'POST' });
          if (!res.ok) throw new Error('No se pudo marcar todo leido');
          await fetchNotifications();
          showToast('Notificaciones marcadas como leidas', 'success');
        } catch (err) {
          showToast(err && err.message ? err.message : 'Error', 'error');
        }
      });
    }

    ensureActions();

    if (notif.clearAll) {
      notif.clearAll.addEventListener('click', async (e) => {
        e.preventDefault();
        try {
          const ok = window.confirm('Eliminar todas tus notificaciones? Esto tambien borra las no leidas.');
          if (!ok) return;

          const res = await fetch('/notifications/clear', { method: 'POST' });
          const data = await res.json().catch(() => null);
          if (!res.ok) throw new Error((data && data.error) ? data.error : 'No se pudo eliminar');

          await fetchNotifications().catch(() => {
            setBadge(0);
            renderList([]);
          });
          showToast('Notificaciones eliminadas', 'success');
        } catch (err) {
          showToast(err && err.message ? err.message : 'Error', 'error');
        }
      });
    }

    if (notif.list) {
      notif.list.addEventListener('click', async (e) => {
        const item = e.target.closest('.notif-item');
        if (!item) return;
        const nid = item.getAttribute('data-id');
        const href = item.getAttribute('data-href');
        try {
          await fetch(`/notifications/${encodeURIComponent(nid)}/read`, { method: 'POST' });
          item.classList.add('read');
          setBadge(Math.max(0, notif.lastUnread - 1));
        } catch {
          // ignore
        }

        if (href && href.startsWith('/')) {
          closePanel();
          location.href = href;
        }
      });
    }

    // SSE is a fallback only. Keeping Socket.IO and SSE open in every tab used
    // to duplicate connections and PostgreSQL unread-count polling.
    const stopSse = () => {
      if (!notif.sse) return;
      try { notif.sse.close(); } catch {}
      notif.sse = null;
    };
    const startSse = () => {
      if (notif.sse || typeof window.EventSource !== 'function') return;
      try {
        notif.sse = new EventSource('/notifications/stream');
        notif.sse.addEventListener('unread', (ev) => {
          try {
            const payload = JSON.parse(ev.data || '{}');
            if (typeof payload.unread === 'number') setBadge(payload.unread);
          } catch {}
        });
      } catch {
        notif.sse = null;
      }
    };

    app.on('socket:connect', stopSse);
    app.on('socket:disconnect', startSse);
    if (!state.socket || !state.socket.connected) startSse();

    // Socket events
    app.on('notification:new', async (n) => {
      try {
        const title = n && n.title ? String(n.title) : 'Notificacion';
        const body = n && n.body ? String(n.body) : '';
        const type = n && n.type ? String(n.type) : 'info';
        showToast(`${title}${body ? ': ' + body : ''}`, type);
      } catch {
        // ignore
      }

      await refreshUnread();
      if (notif.open) await fetchNotifications().catch(() => {});

      // If plan changed, refresh billing UI.
      try {
        if (n && String(n.kind || '') === 'billing') {
          await whenBilling(true).catch(() => {});
        }
      } catch {
        // ignore
      }
    });

    refreshUnread().catch(() => {});
  }

  function initAccount() {
    const acct = {
      btn: el('acctBtn'),
      panel: el('acctPanel'),
      avatar: el('acctAvatar'),
      name: el('acctName'),
      email: el('acctEmail'),
      inName: el('profileName'),
      inAvatar: el('profileAvatar'),
      inAvatarFile: el('profileAvatarFile'),
      upload: el('profileUpload'),
      save: el('profileSave'),
      tierChip: null,
      tierRing: null,
      planMini: null,
      planName: null,
      planMeta: null,
      planLink: null,
      origName: '',
      origAvatarUrl: '',
      avatarInternal: false,
      open: false,
      usageHud: null,
      usageHudFill: null,
      usageHudText: null
    };

    function normalizePlanLabel(plan) {
      const p = plan && typeof plan === 'object' ? plan : null;
      if (!p) return '';
      const name = p.name ? String(p.name).trim() : '';
      if (name) return name;
      const id = p.id ? String(p.id).trim() : '';
      if (!id) return '';
      return id.charAt(0).toUpperCase() + id.slice(1);
    }

    function isStaffAccount(me) {
      return !!(me && me.readOnly);
    }

    function isPremiumPlan(plan) {
      if (!plan || typeof plan !== 'object') return false;
      const id = plan.id ? String(plan.id).toLowerCase() : '';
      if (!id || id === 'free' || id === 'internal') return false;
      return true;
    }

    function isFreePlan(plan) {
      if (!plan || typeof plan !== 'object') return true;
      const id = plan.id ? String(plan.id).toLowerCase() : '';
      return !id || id === 'free';
    }

    function ensureTierUI() {
      if (!acct.btn) return;

      if (!acct.tierRing) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 40 40');
        svg.setAttribute('aria-hidden', 'true');
        svg.classList.add('acct-tier-ring');

        const bg = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        bg.setAttribute('cx', '20');
        bg.setAttribute('cy', '20');
        bg.setAttribute('r', '16');
        bg.classList.add('acct-tier-ring-bg');

        const fg = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        fg.setAttribute('cx', '20');
        fg.setAttribute('cy', '20');
        fg.setAttribute('r', '16');
        fg.classList.add('acct-tier-ring-fg');

        svg.appendChild(bg);
        svg.appendChild(fg);

        acct.tierRing = svg;
        acct.btn.prepend(svg);
      }

      if (!acct.tierChip) {
        const chip = document.createElement('span');
        chip.className = 'acct-tier-chip';
        chip.setAttribute('aria-hidden', 'true');
        chip.innerHTML = '<i class="fas fa-gem"></i><span class="acct-tier-chip-text">Premium</span>';
        acct.tierChip = chip;
        acct.btn.appendChild(chip);
      }
    }

    function ensurePlanMini() {
      if (!acct.panel) return;
      const body = acct.panel.querySelector('.acct-body');
      if (!body) return;

      if (acct.planMini) return;

      const box = document.createElement('div');
      box.className = 'acct-plan-mini';
      box.innerHTML = `
        <div class="acct-plan-mini-left">
          <p class="acct-plan-mini-kicker">Plan</p>
          <div class="acct-plan-mini-name" id="acctPlanName">-</div>
          <div class="acct-plan-mini-meta" id="acctPlanMeta">-</div>
        </div>
        <a class="acct-plan-mini-link" href="/account">Billing</a>
      `;

      body.prepend(box);
      acct.planMini = box;
      acct.planName = box.querySelector('#acctPlanName');
      acct.planMeta = box.querySelector('#acctPlanMeta');
      acct.planLink = box.querySelector('.acct-plan-mini-link');
    }

    function ensureUsageHud() {
      if (acct.usageHud) return;
      const header = document.querySelector('.main-header');
      const actions = document.querySelector('.header-actions');
      if (!header || !actions) return;

      const a = document.createElement('a');
      a.id = 'usageHud';
      a.href = '/account';
      a.className = 'usage-hud';
      a.setAttribute('aria-label', 'Uso mensual');
      a.innerHTML = `
        <span class="usage-hud-label">Uso</span>
        <span class="usage-hud-text">-</span>
        <span class="usage-hud-bar"><span class="usage-hud-fill"></span></span>
      `;

      actions.prepend(a);
      acct.usageHud = a;
      acct.usageHudText = a.querySelector('.usage-hud-text');
      acct.usageHudFill = a.querySelector('.usage-hud-fill');
    }

    function updateUsageHud(billing) {
      try {
        const me = state.me;
        if (!me) return;
        ensureUsageHud();
        if (!acct.usageHud || !acct.usageHudFill || !acct.usageHudText) return;

        const plan = billing && billing.plan ? billing.plan : null;
        const usage = billing && billing.usage ? billing.usage : null;
        const used = usage && typeof usage.count === 'number' ? Number(usage.count || 0) : 0;
        const limit = plan && typeof plan.monthlyRequestLimit === 'number' ? Number(plan.monthlyRequestLimit) : null;
        const hasLimit = typeof limit === 'number' && limit > 0;
        const pct = hasLimit ? Math.max(0, Math.min(1, used / limit)) : activityPct(used);

        acct.usageHudFill.style.width = Math.round(pct * 100) + '%';
        acct.usageHudText.textContent = hasLimit ? `${used}/${limit}` : `${used}`;
        acct.usageHud.title = hasLimit ? `Uso mensual: ${used}/${limit}` : `Uso mensual: ${used} (sin limite)`;
      } catch {
        // ignore
      }
    }

    function setRingProgress(pct) {
      try {
        const fg = acct.tierRing ? acct.tierRing.querySelector('.acct-tier-ring-fg') : null;
        const bg = acct.tierRing ? acct.tierRing.querySelector('.acct-tier-ring-bg') : null;
        const r = 16;
        const circ = 2 * Math.PI * r;
        const p = Math.max(0, Math.min(1, Number.isFinite(pct) ? pct : 1));

        if (fg) {
          fg.style.strokeDasharray = `${circ} ${circ}`;
          fg.style.strokeDashoffset = String(circ * (1 - p));
        }
        if (bg) {
          bg.style.strokeDasharray = `${circ} ${circ}`;
          bg.style.strokeDashoffset = '0';
        }
      } catch {
        // ignore
      }
    }

    function setTierFromBilling(billing) {
      if (!acct.btn) return;

      const me = state.me;
      const plan = billing && billing.plan ? billing.plan : null;
      const usage = billing && billing.usage ? billing.usage : null;

      // Reset
      acct.btn.classList.remove('has-tier', 'is-premium', 'is-staff', 'is-free', 'usage-warn', 'usage-critical');
      if (acct.tierChip) acct.tierChip.remove();
      if (acct.tierRing) acct.tierRing.remove();
      acct.tierChip = null;
      acct.tierRing = null;

      if (!me) return;

      const planLabel = normalizePlanLabel(plan);
      const used = usage && typeof usage.count === 'number' ? usage.count : 0;
      const limit = plan && typeof plan.monthlyRequestLimit === 'number' ? plan.monthlyRequestLimit : null;
      const hasLimit = typeof limit === 'number' && limit > 0;
      const pct = hasLimit ? Math.max(0, Math.min(1, used / limit)) : 1;

      if (isStaffAccount(me)) {
        acct.btn.classList.add('has-tier', 'is-staff');
        ensureTierUI();
        if (acct.tierChip) {
          const role = me.role ? String(me.role).toLowerCase() : 'staff';
          const label = role === 'owner' ? 'Owner' : role === 'developer' ? 'Dev' : 'Staff';
          acct.tierChip.innerHTML = `<i class="fas fa-shield-halved"></i><span class="acct-tier-chip-text">${escapeHtml(label)}</span>`;
          acct.tierChip.title = label;
        }
        setRingProgress(1);
        return;
      }

      if (hasLimit) {
        if (pct >= 0.95) acct.btn.classList.add('usage-critical');
        else if (pct >= 0.8) acct.btn.classList.add('usage-warn');
      }

      if (isPremiumPlan(plan)) {
        acct.btn.classList.add('has-tier', 'is-premium');
        ensureTierUI();

        if (acct.tierChip) {
          acct.tierChip.innerHTML = '<i class="fas fa-gem"></i><span class="acct-tier-chip-text">Premium</span>';
          acct.tierChip.title = planLabel ? `Premium: ${planLabel}` : 'Premium';
        }

        setRingProgress(pct);
        return;
      }

      // Free flow (default plan)
      if (!isFreePlan(plan)) return;

      acct.btn.classList.add('has-tier', 'is-free');
      ensureTierUI();
      if (acct.tierChip) {
        acct.tierChip.innerHTML = '<i class="fas fa-leaf"></i><span class="acct-tier-chip-text">Free</span>';
        const tip = (planLabel ? planLabel : 'Free') + (hasLimit ? ` (${used}/${limit} req)` : '');
        acct.tierChip.title = tip;
      }
      setRingProgress(pct);
    }

    function renderPlanMini(billing) {
      const me = state.me;
      if (!me) return;
      if (!acct.panel) return;

      ensurePlanMini();
      if (!acct.planMini || !acct.planName || !acct.planMeta) return;

      const plan = billing && billing.plan ? billing.plan : null;
      const usage = billing && billing.usage ? billing.usage : null;

      const planLabel = isStaffAccount(me)
        ? (me.role && String(me.role).toLowerCase() === 'owner' ? 'Owner (staff)' : 'Developer (staff)')
        : (normalizePlanLabel(plan) || 'Free');

      const used = usage && typeof usage.count === 'number' ? usage.count : 0;
      const limit = plan && typeof plan.monthlyRequestLimit === 'number' ? plan.monthlyRequestLimit : null;
      const meta = (typeof limit === 'number') ? `${used}/${limit} req (mes)` : `${used} req (mes)`;

      acct.planName.textContent = planLabel;
      acct.planMeta.textContent = meta;

      if (acct.planLink) {
        const free = !isStaffAccount(me) && isFreePlan(plan);
        acct.planLink.textContent = free ? 'Upgrade' : 'Billing';
        acct.planLink.classList.toggle('upgrade', free);
      }
    }

    function initials(text) {
      const s = String(text || '').trim();
      if (!s) return 'U';
      const parts = s.split(/\s+/).filter(Boolean);
      const a = (parts[0] || '').charAt(0);
      const b = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
      return (a + b).toUpperCase();
    }

    function render() {
      const me = state.me;
      if (!me) return;

      const displayName = me.name || (me.email ? String(me.email).split('@')[0] : 'Cuenta');
      if (acct.name) acct.name.textContent = displayName;
      if (acct.email) acct.email.textContent = me.email || 'Admin';

      const rawName = me.name || '';
      const rawAvatar = me.avatarUrl || '';
      acct.origName = rawName;
      acct.origAvatarUrl = rawAvatar;
      acct.avatarInternal = !!(rawAvatar && String(rawAvatar).startsWith('/uploads/'));

      if (acct.inName) acct.inName.value = rawName;
      if (acct.inAvatar) {
        if (acct.avatarInternal) {
          // Avoid showing internal upload URLs in the input.
          acct.inAvatar.value = '';
          acct.inAvatar.placeholder = 'Foto subida (URL oculto)';
        } else {
          acct.inAvatar.value = rawAvatar;
          acct.inAvatar.placeholder = 'https://...';
        }
      }

      if (acct.avatar) {
        acct.avatar.innerHTML = '';
        if (me.avatarUrl) {
          const img = document.createElement('img');
          img.src = me.avatarUrl;
          img.alt = displayName;
          img.loading = 'lazy';
          img.onerror = () => {
            acct.avatar.textContent = initials(displayName);
          };
          acct.avatar.appendChild(img);
        } else {
          acct.avatar.textContent = initials(displayName);
        }
      }

      const ro = !!me.readOnly;
      if (acct.inName) acct.inName.disabled = ro;
      if (acct.inAvatar) acct.inAvatar.disabled = ro;
      if (acct.save) acct.save.disabled = ro;
    }

    function open() {
      if (!acct.panel) return;
      acct.open = true;
      acct.panel.classList.add('open');
      acct.panel.setAttribute('aria-hidden', 'false');
      whenMe().then(render).catch((e) => showToast(e && e.message ? e.message : 'Error', 'error'));

      whenBilling()
        .then((b) => {
          if (!b) return;
          setTierFromBilling(b);
          renderPlanMini(b);
        })
        .catch(() => {});
    }

    function close() {
      if (!acct.panel) return;
      acct.open = false;
      acct.panel.classList.remove('open');
      acct.panel.setAttribute('aria-hidden', 'true');
    }

    if (acct.btn && acct.panel) {
      acct.btn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (acct.open) close();
        else open();
      });

      document.addEventListener('click', (e) => {
        if (!acct.open) return;
        if (e.target.closest('#acctPanel') || e.target.closest('#acctBtn')) return;
        close();
      });
    }

    if (acct.save) {
      acct.save.addEventListener('click', async () => {
        try {
          const payload = {};

          if (acct.inName) {
            const nextName = String(acct.inName.value || '').trim();
            const prevName = String(acct.origName || '').trim();
            if (nextName !== prevName) payload.name = nextName;
          }

          if (acct.inAvatar) {
            const typed = String(acct.inAvatar.value || '').trim();
            const prevAvatar = String(acct.origAvatarUrl || '').trim();

            if (acct.avatarInternal) {
              // Only update if user explicitly types an URL.
              if (typed) payload.avatarUrl = typed;
            } else {
              if (typed !== prevAvatar) {
                if (typed) payload.avatarUrl = typed;
                else if (prevAvatar) payload.avatarUrl = '';
              }
            }
          }

          if (!Object.keys(payload).length) {
            showToast('Sin cambios', 'warning');
            return;
          }

          const res = await fetch('/me/profile', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            credentials: 'same-origin'
          });
          const data = await res.json().catch(() => null);
          if (!res.ok) throw new Error((data && data.error) ? data.error : 'No se pudo guardar');

          state.me = {
            uid: data.result.id,
            email: data.result.email,
            name: data.result.name,
            avatarUrl: data.result.avatarUrl,
            role: data.result.role,
            readOnly: false
          };
          app.emit('me:update', state.me);
          applyRoleUI(state.me);
          render();
          showToast('Perfil actualizado', 'success');
        } catch (e) {
          showToast(e && e.message ? e.message : 'Error', 'error');
        }
      });
    }

    if (acct.upload) {
      acct.upload.addEventListener('click', async () => {
        try {
          const file = acct.inAvatarFile && acct.inAvatarFile.files ? acct.inAvatarFile.files[0] : null;
          if (!file) throw new Error('Selecciona una imagen primero');

          const fd = new FormData();
          fd.append('avatar', file);

          const res = await fetch('/me/avatar', { method: 'POST', body: fd, credentials: 'same-origin' });
          const data = await res.json().catch(() => null);
          if (!res.ok) throw new Error((data && data.error) ? data.error : 'No se pudo subir');

          state.me = {
            uid: data.result.id,
            email: data.result.email,
            name: data.result.name,
            avatarUrl: data.result.avatarUrl,
            role: data.result.role,
            readOnly: false
          };
          app.emit('me:update', state.me);
          applyRoleUI(state.me);

          if (acct.inAvatarFile) acct.inAvatarFile.value = '';
          render();
          showToast('Foto subida', 'success');
        } catch (e) {
          showToast(e && e.message ? e.message : 'Error', 'error');
        }
      });
    }

    // Initial load
    whenMe().then(render).catch(() => {});

    app.on('billing:update', (b) => {
      try {
        setTierFromBilling(b);
        renderPlanMini(b);
        updateUsageHud(b);
      } catch {
        // ignore
      }
    });

    // Prime billing (best effort)
    whenBilling().catch(() => {});
  }

  function toSlug(input) {
    return String(input || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 64);
  }

  function pageMeta(page) {
    const map = {
      apis: {
        eyebrow: 'API Explorer',
        title: 'Catalogo de endpoints',
        subtitle: 'Descubre categorias, prueba requests y copia ejemplos para tu bot.',
        actions: [
          { href: '/docs', icon: 'fas fa-book', label: 'Guia' },
          { href: '/status', icon: 'fas fa-signal', label: 'Estado' }
        ]
      },
      docs: {
        eyebrow: 'Developer Docs',
        title: 'Integracion rapida',
        subtitle: 'Todo lo esencial para autenticar, consumir endpoints y monitorear en tiempo real.',
        actions: [
          { href: '/apis', icon: 'fas fa-plug', label: 'Probar APIs' },
          { href: '/account', icon: 'fas fa-key', label: 'Mis API keys' }
        ]
      },
      status: {
        eyebrow: 'Live Monitor',
        title: 'Salud del sistema',
        subtitle: 'Visualiza estado de servicios, incidentes y broadcasts del owner.',
        actions: [
          { href: '/docs', icon: 'fas fa-book', label: 'Runbook' },
          { href: '/apis', icon: 'fas fa-plug', label: 'Explorar endpoints' }
        ]
      },
      account: {
        eyebrow: 'Billing Center',
        title: 'Plan y API keys',
        subtitle: 'Administra plan, uso mensual y llaves para tus bots y servicios.',
        actions: [
          { href: '/docs', icon: 'fas fa-book', label: 'Guia de uso' },
          { href: '/apis', icon: 'fas fa-vial', label: 'Tester web' }
        ]
      },
      owner: {
        eyebrow: 'Control Room',
        title: 'Panel owner',
        subtitle: 'Broadcast, targets de monitor, billing manual y llaves internas.',
        actions: [
          { href: '/users', icon: 'fas fa-users', label: 'Usuarios' },
          { href: '/settings', icon: 'fas fa-gear', label: 'Configuracion' }
        ]
      },
      users: {
        eyebrow: 'User Ops',
        title: 'Gestion de usuarios',
        subtitle: 'Filtra cuentas, asigna planes y supervisa el estado comercial.',
        actions: [
          { href: '/owner', icon: 'fas fa-crown', label: 'Owner' },
          { href: '/account', icon: 'fas fa-credit-card', label: 'Billing' }
        ]
      },
      settings: {
        eyebrow: 'Config Studio',
        title: 'Editor de settings',
        subtitle: 'Ajusta branding y comportamiento global con validacion previa.',
        actions: [
          { href: '/owner', icon: 'fas fa-crown', label: 'Owner' },
          { href: '/status', icon: 'fas fa-signal', label: 'Estado' }
        ]
      },
      snoopy: {
        eyebrow: 'Media Gallery',
        title: 'Coleccion Snoopy',
        subtitle: 'Recursos visuales para branding y pruebas de imagen.',
        actions: [
          { href: '/apis', icon: 'fas fa-plug', label: 'Todas las APIs' },
          { href: '/random/snoopy', icon: 'fas fa-shuffle', label: 'Endpoint random' }
        ]
      }
    };

    return map[String(page || '').toLowerCase()] || null;
  }

  function buildSectionNavigator(main, intro, page) {
    if (!main || !intro) return;
    const old = main.querySelector('.section-nav');
    if (old) old.remove();

    const titleSelector =
      page === 'apis'
        ? '.category-header'
        : '.status-card-title, .owner-card-title, .category-header';

    const titles = Array.from(main.querySelectorAll(titleSelector));
    if (!titles.length) return;

    const used = new Set();
    const items = [];

    titles.forEach((titleEl, idx) => {
      const label = String(titleEl.textContent || '').trim();
      if (!label) return;

      const target =
        titleEl.closest('.status-card, .owner-card, .category-section, .status-service, .api-section, .owner-section') ||
        titleEl;

      let id = target.id ? String(target.id) : '';
      if (!id) {
        id = `sec-${toSlug(label) || 'section'}-${idx + 1}`;
      }

      while (used.has(id)) id = `${id}-${Math.floor(Math.random() * 9) + 1}`;
      used.add(id);
      target.id = id;

      items.push({ id, label, target });
    });

    if (items.length < 2) return;

    const nav = document.createElement('nav');
    nav.className = 'section-nav';
    nav.setAttribute('aria-label', 'Navegacion de secciones');

    const prefersReduced = !!(
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );

    items.slice(0, 14).forEach((it, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'section-nav-chip';
      if (idx === 0) btn.classList.add('active');
      btn.textContent = it.label;
      btn.dataset.target = it.id;
      btn.addEventListener('click', () => {
        const node = document.getElementById(it.id);
        if (!node) return;
        node.scrollIntoView({
          behavior: prefersReduced ? 'auto' : 'smooth',
          block: 'start',
          inline: 'nearest'
        });
      });
      nav.appendChild(btn);
    });

    intro.insertAdjacentElement('afterend', nav);

    if ('IntersectionObserver' in window) {
      const chips = Array.from(nav.querySelectorAll('.section-nav-chip'));
      const io = new IntersectionObserver(
        (entries) => {
          let current = null;
          entries.forEach((entry) => {
            if (entry.isIntersecting) current = entry.target && entry.target.id ? entry.target.id : null;
          });
          if (!current) return;
          chips.forEach((chip) => {
            chip.classList.toggle('active', chip.dataset.target === current);
          });
        },
        {
          root: null,
          threshold: 0.25,
          rootMargin: '-20% 0px -55% 0px'
        }
      );

      items.forEach((it) => {
        try { io.observe(it.target); } catch {}
      });
    }
  }

  function initPageRemodel() {
    const body = document.body;
    if (!body) return;

    const page = String(body.getAttribute('data-page') || '').toLowerCase();
    if (!page || page === 'home') return;

    const meta = pageMeta(page);
    if (!meta) return;

    const main = document.querySelector('main.main-wrapper');
    if (!main) return;

    body.classList.add('layout-v2');
    main.classList.add('layout-v2-main');

    const firstContent = main.querySelector('section.api-section, section.status-section, section.owner-section');
    if (!firstContent) return;

    const firstTitle = firstContent.querySelector('.section-title');
    const firstDesc = firstContent.querySelector('.section-description');
    if (firstTitle) {
      const wrap = firstTitle.parentElement;
      const sameWrap = !!(wrap && firstDesc && wrap.contains(firstDesc));
      if (sameWrap && wrap !== firstContent) {
        wrap.classList.add('v2-heading-wrap');
      } else {
        firstTitle.classList.add('v2-hide');
        if (firstDesc) firstDesc.classList.add('v2-hide');
      }
    }

    if (!main.querySelector('.page-intro')) {
      const intro = document.createElement('section');
      intro.className = 'page-intro';

      const actions = Array.isArray(meta.actions)
        ? meta.actions
            .map((a) => {
              const href = escapeHtml(a && a.href ? a.href : '#');
              const icon = escapeHtml(a && a.icon ? a.icon : 'fas fa-arrow-right');
              const label = escapeHtml(a && a.label ? a.label : 'Abrir');
              return `<a class="page-action" href="${href}"><i class="${icon}"></i><span>${label}</span></a>`;
            })
            .join('')
        : '';

      intro.innerHTML = `
        <div class="page-intro-main">
          <p class="page-eyebrow">${escapeHtml(meta.eyebrow || 'Panel')}</p>
          <h1 class="page-title-xl">${escapeHtml(meta.title || 'Dashboard')}</h1>
          <p class="page-subtitle">${escapeHtml(meta.subtitle || '')}</p>
          <div class="page-actions">${actions}</div>
        </div>
        <div class="page-kpis" aria-hidden="true">
          <span class="page-kpi"><i class="fas fa-bolt"></i> Realtime</span>
          <span class="page-kpi"><i class="fas fa-shield-halved"></i> Private</span>
          <span class="page-kpi"><i class="fas fa-wave-square"></i> Live API</span>
        </div>
      `;

      firstContent.insertAdjacentElement('beforebegin', intro);
      buildSectionNavigator(main, intro, page);

      if (page === 'apis') {
        const content = document.getElementById('apiContent');
        if (content && 'MutationObserver' in window) {
          const mo = new MutationObserver(() => {
            const currentIntro = main.querySelector('.page-intro');
            if (!currentIntro) return;
            buildSectionNavigator(main, currentIntro, page);
          });
          mo.observe(content, { childList: true, subtree: true });
        }
      }
    }

    main
      .querySelectorAll('section.api-section, section.status-section, section.owner-section')
      .forEach((section) => {
        section.classList.add('remix-section');
      });
  }

  function initVisualRemix() {
    try {
      document.body.classList.add('ui-remix');
    } catch {
      // ignore
    }

    const reduceMotion = !!(
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );

    const revealTargets = Array.from(
      document.querySelectorAll(
        '.page-intro, .section-nav, .category-rail, .hero-section, .status-card, .owner-card, .status-service, .param-container, .acct-plan-mini, .status-empty, .code-block'
      )
    );

    if (revealTargets.length) {
      revealTargets.forEach((node, idx) => {
        try {
          if (!node || node.classList.contains('in-view')) return;
          node.classList.add('ux-reveal-ready');
          node.style.setProperty('--reveal-delay', `${Math.min(18, idx) * 42}ms`);
        } catch {
          // ignore
        }
      });

      if (reduceMotion || !('IntersectionObserver' in window)) {
        revealTargets.forEach((node) => {
          try { node.classList.add('ux-reveal-in'); } catch {}
        });
      } else {
        const io = new IntersectionObserver(
          (entries, observer) => {
            entries.forEach((entry) => {
              if (!entry.isIntersecting) return;
              try {
                entry.target.classList.add('ux-reveal-in');
                observer.unobserve(entry.target);
              } catch {
                // ignore
              }
            });
          },
          { root: null, rootMargin: '0px 0px -12% 0px', threshold: 0.1 }
        );

        revealTargets.forEach((node) => {
          try { io.observe(node); } catch {}
        });
      }
    }

    if (reduceMotion) return;

    const cardTargets = document.querySelectorAll('.hero-section, .status-card, .owner-card, .status-service');
    cardTargets.forEach((card) => {
      if (!card) return;

      card.addEventListener(
        'pointermove',
        (ev) => {
          try {
            const rect = card.getBoundingClientRect();
            if (!rect.width || !rect.height) return;
            const x = ((ev.clientX - rect.left) / rect.width) * 100;
            const y = ((ev.clientY - rect.top) / rect.height) * 100;
            card.style.setProperty('--mx', `${Math.max(0, Math.min(100, x)).toFixed(2)}%`);
            card.style.setProperty('--my', `${Math.max(0, Math.min(100, y)).toFixed(2)}%`);
          } catch {
            // ignore
          }
        },
        { passive: true }
      );

      card.addEventListener(
        'pointerleave',
        () => {
          try {
            card.style.removeProperty('--mx');
            card.style.removeProperty('--my');
          } catch {
            // ignore
          }
        },
        { passive: true }
      );
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const loading = initLoading();
    initNav();
    initTheme();
    initPageRemodel();
    initPointerGlow();
    initVisualRemix();
    initSocket();
    initNotifications();
    initAccount();

    await whenSettings().catch(() => {});
    await whenMe().catch(() => {});
    await whenBilling().catch(() => {});

    // Global monitor toasts
    app.on('monitor:alert', (p) => {
      try {
        const up = !!(p && p.up);
        const url = p && p.url ? String(p.url) : 'service';
        showToast(up ? `Recuperado: ${url}` : `Caida: ${url}`, up ? 'success' : 'error');
      } catch {
        // ignore
      }
    });

    try {
      document.body.classList.add('page-ready');
    } catch {}

    loading.stop();
    readyResolve();
  });
})();
