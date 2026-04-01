document.addEventListener('DOMContentLoaded', async () => {
    // Enhanced loading screen
    const loadingScreen = document.getElementById("loadingScreen");
    const body = document.body;
    body.classList.add("no-scroll");

    // More dynamic loading dots animation
    const loadingDotsAnimation = setInterval(() => {
        const loadingDots = document.querySelector(".loading-dots");
        if (loadingDots) {
            if (loadingDots.textContent === '...') {
                loadingDots.textContent = '.';
            } else {
                loadingDots.textContent += '.';
            }
        }
    }, 500);

    // Side navigation functionality
    const sideNav = document.querySelector('.side-nav');
    const mainWrapper = document.querySelector('.main-wrapper');
    const navCollapseBtn = document.querySelector('.nav-collapse-btn');
    const menuToggle = document.querySelector('.menu-toggle');
    
    navCollapseBtn.addEventListener('click', () => {
        sideNav.classList.toggle('collapsed');
        mainWrapper.classList.toggle('nav-collapsed');
    });
    
    if (menuToggle) {
        menuToggle.addEventListener('click', () => {
        sideNav.classList.toggle('active');
        });
    }
    
    // Close side nav when clicking outside on mobile
    document.addEventListener('click', (e) => {
        if (window.innerWidth < 992 && 
            !e.target.closest('.side-nav') && 
            !e.target.closest('.menu-toggle') && 
            sideNav.classList.contains('active')) {
            sideNav.classList.remove('active');
        }
    });
    
    // Smooth scrolling for anchor links
    document.querySelectorAll('.side-nav-link').forEach(link => {
        if (link.getAttribute('href').startsWith('#')) {
            link.addEventListener('click', function(e) {
                e.preventDefault();
                const targetId = this.getAttribute('href');
                const targetElement = document.querySelector(targetId);
                
                if (targetElement) {
                    targetElement.scrollIntoView({ 
                        behavior: 'smooth' 
                    });
                    
                    // Update active link
                    document.querySelectorAll('.side-nav-link').forEach(l => {
                        l.classList.remove('active');
                    });
                    this.classList.add('active');
                    
                    // Close side nav on mobile
                    if (window.innerWidth < 992) {
                        sideNav.classList.remove('active');
                    }
                }
            });
        }
    });
    
    // Update active nav link on scroll
    window.addEventListener('scroll', () => {
        const scrollPosition = window.scrollY;
        
        document.querySelectorAll('section[id]').forEach(section => {
            const sectionTop = section.offsetTop - 100;
            const sectionHeight = section.offsetHeight;
            const sectionId = section.getAttribute('id');
            
            if (scrollPosition >= sectionTop && scrollPosition < sectionTop + sectionHeight) {
                document.querySelectorAll('.side-nav-link').forEach(link => {
                    link.classList.remove('active');
                    if (link.getAttribute('href') === `#${sectionId}`) {
                        link.classList.add('active');
                    }
                });
            }
        });
    });

    // Toast notification system
    const showToast = (message, type = 'info') => {
        const toast = document.getElementById('notificationToast');
        const toastBody = toast.querySelector('.toast-body');
        const toastTitle = toast.querySelector('.toast-title');
        const toastIcon = toast.querySelector('.toast-icon');
        
        toastBody.textContent = message;
        
        // Set toast appearance based on type
        toast.style.borderLeftColor = type === 'success' 
            ? 'var(--success-color)' 
            : type === 'error' 
                ? 'var(--error-color)' 
                : 'var(--primary-color)';
        
        toastIcon.className = `toast-icon fas fa-${
            type === 'success' 
                ? 'check-circle' 
                : type === 'error' 
                    ? 'exclamation-circle' 
                    : 'info-circle'
        } me-2`;
        
        toastIcon.style.color = type === 'success' 
            ? 'var(--success-color)' 
            : type === 'error' 
                ? 'var(--error-color)' 
                : 'var(--primary-color)';
        
        toastTitle.textContent = type.charAt(0).toUpperCase() + type.slice(1);
        
        const bsToast = new bootstrap.Toast(toast);
        bsToast.show();
    };

    // Notifications (real, per-user)
    const notif = {
        bell: document.getElementById('notifBell'),
        badge: document.getElementById('notifBadge'),
        panel: document.getElementById('notifPanel'),
        list: document.getElementById('notifList'),
        readAll: document.getElementById('notifReadAll'),
        open: false,
        sse: null,
        lastUnread: 0
    };

    const fmtTime = (iso) => {
        try {
            const d = new Date(iso);
            return d.toLocaleString();
        } catch {
            return '';
        }
    };

    const setBadge = (unread) => {
        const n = Number(unread || 0);
        notif.lastUnread = n;
        if (!notif.badge) return;
        if (n > 0) {
            notif.badge.textContent = String(Math.min(n, 99));
            notif.badge.classList.remove('d-none');
        } else {
            notif.badge.textContent = '0';
            notif.badge.classList.add('d-none');
        }
    };

    const renderNotifList = (items) => {
        if (!notif.list) return;
        const arr = Array.isArray(items) ? items : [];
        if (!arr.length) {
            notif.list.innerHTML = '<div class="notif-empty">No hay notificaciones.</div>';
            return;
        }

        notif.list.innerHTML = arr.map((n) => {
            const isRead = !!n.readAt;
            const title = (n.title || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const body = (n.body || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const time = fmtTime(n.createdAt);
            return `
                <article class="notif-item ${isRead ? 'read' : ''}" data-id="${n.id}" data-href="${n.href || ''}">
                    <span class="notif-dot" aria-hidden="true"></span>
                    <div class="notif-meta">
                        <p class="notif-item-title">${title}</p>
                        <p class="notif-item-body">${body}</p>
                        <p class="notif-item-time">${time}</p>
                    </div>
                </article>
            `;
        }).join('');
    };

    const fetchNotifications = async () => {
        const res = await fetch('/notifications?limit=25');
        if (!res.ok) throw new Error('No se pudo cargar notificaciones');
        const data = await res.json();
        const unread = data && data.result ? data.result.unread : 0;
        const items = data && data.result ? data.result.notifications : [];
        setBadge(unread);
        renderNotifList(items);
    };

    const openPanel = async () => {
        if (!notif.panel) return;
        notif.open = true;
        notif.panel.classList.add('open');
        notif.panel.setAttribute('aria-hidden', 'false');
        try {
            await fetchNotifications();
        } catch (e) {
            showToast(e && e.message ? e.message : 'Error', 'error');
        }
    };

    const closePanel = () => {
        if (!notif.panel) return;
        notif.open = false;
        notif.panel.classList.remove('open');
        notif.panel.setAttribute('aria-hidden', 'true');
    };

    if (notif.bell && notif.panel) {
        notif.bell.addEventListener('click', async (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (notif.open) closePanel();
            else await openPanel();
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

    if (notif.list) {
        notif.list.addEventListener('click', async (e) => {
            const item = e.target.closest('.notif-item');
            if (!item) return;
            const id = item.getAttribute('data-id');
            const href = item.getAttribute('data-href');
            try {
                await fetch(`/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' });
                item.classList.add('read');
                const next = Math.max(0, notif.lastUnread - 1);
                setBadge(next);
            } catch {}

            if (href && href.startsWith('/')) {
                closePanel();
                location.href = href;
            }
        });
    }

    // SSE for unread counter updates
    try {
        notif.sse = new EventSource('/notifications/stream');
        notif.sse.addEventListener('unread', (ev) => {
            try {
                const payload = JSON.parse(ev.data || '{}');
                if (typeof payload.unread === 'number') setBadge(payload.unread);
            } catch {}
        });
    } catch {
        // ignore
    }

    // Socket.IO realtime (broadcast + monitor + notifications)
    const rt = {
        socket: null,
        connected: false
    };

    const connectSocket = () => {
        if (typeof window.io !== 'function') return;
        try {
            rt.socket = window.io({
                transports: ['websocket', 'polling'],
                withCredentials: true
            });
            rt.socket.on('connect', () => {
                rt.connected = true;
            });
            rt.socket.on('disconnect', () => {
                rt.connected = false;
            });

            rt.socket.on('notification:new', async (n) => {
                try {
                    const title = n && n.title ? String(n.title) : 'Notificacion';
                    const body = n && n.body ? String(n.body) : '';
                    const type = n && n.type ? String(n.type) : 'info';
                    showToast(`${title}${body ? ': ' + body : ''}`, type);

                    // Update badge/list
                    try {
                        const res = await fetch('/notifications/unread');
                        const data = await res.json().catch(() => null);
                        const unread = data && data.result ? data.result.unread : null;
                        if (typeof unread === 'number') setBadge(unread);
                    } catch {}

                    if (notif.open) {
                        await fetchNotifications().catch(() => {});
                    }
                } catch {
                    // ignore
                }
            });

            rt.socket.on('monitor:alert', (p) => {
                try {
                    const up = !!(p && p.up);
                    const url = p && p.url ? String(p.url) : 'service';
                    const type = up ? 'success' : 'error';
                    const msg = up
                        ? `Recuperado: ${url}`
                        : `Caida: ${url}`;
                    showToast(msg, type);
                } catch {}
            });

            rt.socket.on('monitor:update', (p) => {
                try {
                    if (!p || !p.target) return;
                    updateServiceCard(String(p.target), p);
                } catch {}
            });
        } catch {
            // ignore
        }
    };

    connectSocket();

    // Status section
    const status = {
        refresh: document.getElementById('statusRefresh'),
        services: document.getElementById('statusServices'),
        incidents: document.getElementById('statusIncidents'),
        broadcasts: document.getElementById('statusBroadcasts'),
        last: null
    };

    const escapeHtml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const fmtAgo = (iso) => {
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
    };

    const renderServices = (services) => {
        if (!status.services) return;
        const entries = Object.entries(services || {});
        if (!entries.length) {
            status.services.innerHTML = '<div class="status-empty">No hay servicios monitoreados.</div>';
            return;
        }

        status.services.innerHTML = entries
            .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
            .map(([k, v]) => {
                const up = v && typeof v.up === 'boolean' ? v.up : null;
                const cls = up === true ? 'up' : up === false ? 'down' : 'unknown';
                const label = up === true ? 'UP' : up === false ? 'DOWN' : 'UNKNOWN';
                const latency = v && typeof v.lastLatencyMs === 'number' ? `${v.lastLatencyMs} ms` : '-';
                const checked = v && v.lastCheckedAt ? fmtAgo(v.lastCheckedAt) : '';
                const err = v && v.lastError ? escapeHtml(v.lastError) : '';
                return `
                  <article class="status-service ${cls}" data-target="${escapeHtml(k)}">
                    <div class="status-service-top">
                      <div class="status-service-name">${escapeHtml(k)}</div>
                      <div class="status-pill ${cls}">${label}</div>
                    </div>
                    <div class="status-service-meta">
                      <div class="status-meta"><span>Latency</span><strong>${latency}</strong></div>
                      <div class="status-meta"><span>Checked</span><strong>${escapeHtml(checked || '-')}</strong></div>
                    </div>
                    ${err ? `<div class="status-service-err">${err}</div>` : ''}
                  </article>
                `;
            })
            .join('');
    };

    const renderIncidents = (incidents) => {
        if (!status.incidents) return;
        const arr = Array.isArray(incidents) ? incidents : [];
        if (!arr.length) {
            status.incidents.innerHTML = '<div class="status-empty">Sin incidentes recientes.</div>';
            return;
        }
        status.incidents.innerHTML = arr
            .map((it) => {
                const open = !it.endedAt;
                const cls = open ? 'open' : 'closed';
                const title = escapeHtml(it.target || 'service');
                const t = it.startedAt ? new Date(it.startedAt).toLocaleString() : '';
                const end = it.endedAt ? new Date(it.endedAt).toLocaleString() : '';
                const badge = open ? 'OPEN' : 'RESOLVED';
                return `
                  <div class="incident-item ${cls}">
                    <div class="incident-top">
                      <div class="incident-title">${title}</div>
                      <div class="incident-badge">${badge}</div>
                    </div>
                    <div class="incident-time">${escapeHtml(t)}${end ? ' → ' + escapeHtml(end) : ''}</div>
                  </div>
                `;
            })
            .join('');
    };

    const renderBroadcasts = (broadcasts) => {
        if (!status.broadcasts) return;
        const arr = Array.isArray(broadcasts) ? broadcasts : [];
        if (!arr.length) {
            status.broadcasts.innerHTML = '<div class="status-empty">Sin anuncios.</div>';
            return;
        }
        status.broadcasts.innerHTML = arr
            .map((b) => {
                const t = b.createdAt ? new Date(b.createdAt).toLocaleString() : '';
                const title = escapeHtml(b.title || 'Broadcast');
                const body = escapeHtml(b.body || '');
                const href = b.href ? String(b.href) : '';
                const link = href ? `<a class="broadcast-link" href="${escapeHtml(href)}">Open</a>` : '';
                return `
                  <div class="broadcast-item">
                    <div class="broadcast-top">
                      <div class="broadcast-title">${title}</div>
                      <div class="broadcast-time">${escapeHtml(t)}</div>
                    </div>
                    <div class="broadcast-body">${body}</div>
                    ${link}
                  </div>
                `;
            })
            .join('');
    };

    async function loadStatus() {
        const res = await fetch('/status.json');
        if (!res.ok) throw new Error('No se pudo cargar status');
        const data = await res.json();
        status.last = data && data.result ? data.result : null;
        renderServices(status.last && status.last.services);
        renderIncidents(status.last && status.last.incidents);
        renderBroadcasts(status.last && status.last.broadcasts);
    }

    function updateServiceCard(target, p) {
        if (!status.services) return;
        const safe = (window.CSS && typeof CSS.escape === 'function')
            ? CSS.escape(target)
            : String(target).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        const el = status.services.querySelector(`[data-target="${safe}"]`);
        if (!el) return;
        const up = typeof p.up === 'boolean' ? p.up : null;
        el.classList.remove('up', 'down', 'unknown');
        el.classList.add(up === true ? 'up' : up === false ? 'down' : 'unknown');
        const pill = el.querySelector('.status-pill');
        if (pill) {
            pill.classList.remove('up', 'down', 'unknown');
            pill.classList.add(up === true ? 'up' : up === false ? 'down' : 'unknown');
            pill.textContent = up === true ? 'UP' : up === false ? 'DOWN' : 'UNKNOWN';
        }
        const metas = el.querySelectorAll('.status-meta strong');
        if (metas && metas.length >= 2) {
            metas[0].textContent = typeof p.lastLatencyMs === 'number' ? `${p.lastLatencyMs} ms` : '-';
            metas[1].textContent = p.lastCheckedAt ? fmtAgo(p.lastCheckedAt) : '-';
        }
        const errBox = el.querySelector('.status-service-err');
        const err = p.lastError ? String(p.lastError) : '';
        if (err && errBox) errBox.textContent = err;
        else if (err && !errBox) {
            const div = document.createElement('div');
            div.className = 'status-service-err';
            div.textContent = err;
            el.appendChild(div);
        } else if (!err && errBox) {
            errBox.remove();
        }
    }

    if (status.refresh) {
        status.refresh.addEventListener('click', async () => {
            try {
                await loadStatus();
                showToast('Status actualizado', 'success');
            } catch (e) {
                showToast(e && e.message ? e.message : 'Error', 'error');
            }
        });
    }

    // Initial load
    loadStatus().catch(() => {});

    // Account (profile)
    const acct = {
        btn: document.getElementById('acctBtn'),
        panel: document.getElementById('acctPanel'),
        avatar: document.getElementById('acctAvatar'),
        name: document.getElementById('acctName'),
        email: document.getElementById('acctEmail'),
        inName: document.getElementById('profileName'),
        inAvatar: document.getElementById('profileAvatar'),
        inAvatarFile: document.getElementById('profileAvatarFile'),
        upload: document.getElementById('profileUpload'),
        save: document.getElementById('profileSave'),
        open: false,
        me: null
    };

    const initials = (text) => {
        const s = String(text || '').trim();
        if (!s) return 'U';
        const parts = s.split(/\s+/).filter(Boolean);
        const a = (parts[0] || '').charAt(0);
        const b = (parts.length > 1 ? parts[parts.length - 1].charAt(0) : '');
        return (a + b).toUpperCase();
    };

    const renderAccount = () => {
        if (!acct.me) return;
        const displayName = acct.me.name || (acct.me.email ? acct.me.email.split('@')[0] : 'Cuenta');
        if (acct.name) acct.name.textContent = displayName;
        if (acct.email) acct.email.textContent = acct.me.email || 'Admin';

        if (acct.inName) acct.inName.value = acct.me.name || '';
        if (acct.inAvatar) acct.inAvatar.value = acct.me.avatarUrl || '';

        if (acct.avatar) {
            acct.avatar.innerHTML = '';
            if (acct.me.avatarUrl) {
                const img = document.createElement('img');
                img.src = acct.me.avatarUrl;
                img.alt = displayName;
                img.loading = 'lazy';
                img.onerror = () => {
                    acct.avatar.innerHTML = initials(displayName);
                };
                acct.avatar.appendChild(img);
            } else {
                acct.avatar.textContent = initials(displayName);
            }
        }

        const ro = !!acct.me.readOnly;
        if (acct.inName) acct.inName.disabled = ro;
        if (acct.inAvatar) acct.inAvatar.disabled = ro;
        if (acct.save) acct.save.disabled = ro;
    };

    // Owner-only UI
    const ownerUi = {
        nav: document.getElementById('ownerNavLink'),
        section: document.getElementById('owner'),
        inTitle: document.getElementById('broadcastTitle'),
        inBody: document.getElementById('broadcastBody'),
        inType: document.getElementById('broadcastType'),
        inAudience: document.getElementById('broadcastAudience'),
        inHref: document.getElementById('broadcastHref'),
        send: document.getElementById('broadcastSend'),
        targets: document.getElementById('monitorTargets'),
        saveTargets: document.getElementById('monitorSave'),
        inited: false
    };

    const isOwner = () => {
        const role = acct.me && acct.me.role ? String(acct.me.role).toLowerCase() : '';
        return role === 'owner';
    };

    const applyRoleUI = () => {
        const showOwner = isOwner();
        if (ownerUi.nav) ownerUi.nav.classList.toggle('d-none', !showOwner);
        if (ownerUi.section) ownerUi.section.classList.toggle('d-none', !showOwner);
        if (showOwner) initOwnerTools();
    };

    const initOwnerTools = () => {
        if (ownerUi.inited) return;
        ownerUi.inited = true;

        const loadTargets = async () => {
            const res = await fetch('/monitor/targets');
            if (!res.ok) throw new Error('No se pudo cargar targets');
            const data = await res.json().catch(() => null);
            const list = data && data.result && data.result.targets ? data.result.targets : [];
            if (ownerUi.targets) ownerUi.targets.value = Array.isArray(list) ? list.join('\n') : '';
        };

        const saveTargets = async () => {
            const raw = ownerUi.targets ? ownerUi.targets.value : '';
            const targets = String(raw)
                .split(/\r?\n/)
                .map((s) => s.trim())
                .filter(Boolean);

            const res = await fetch('/monitor/targets', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ targets }),
                credentials: 'same-origin'
            });
            const data = await res.json().catch(() => null);
            if (!res.ok) throw new Error((data && data.error) ? data.error : 'No se pudo guardar');
            showToast('Targets guardados', 'success');
            await loadStatus().catch(() => {});
        };

        const sendBroadcast = async () => {
            const payload = {
                type: ownerUi.inType ? ownerUi.inType.value : 'info',
                title: ownerUi.inTitle ? ownerUi.inTitle.value : '',
                body: ownerUi.inBody ? ownerUi.inBody.value : '',
                href: ownerUi.inHref ? ownerUi.inHref.value : null,
                audience: ownerUi.inAudience ? ownerUi.inAudience.value : 'global'
            };

            const res = await fetch('/owner/broadcast', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                credentials: 'same-origin'
            });
            const data = await res.json().catch(() => null);
            if (!res.ok) throw new Error((data && data.error) ? data.error : 'No se pudo enviar');

            showToast('Broadcast enviado', 'success');
            if (ownerUi.inTitle) ownerUi.inTitle.value = '';
            if (ownerUi.inBody) ownerUi.inBody.value = '';
            if (ownerUi.inHref) ownerUi.inHref.value = '';
            await loadStatus().catch(() => {});
        };

        if (ownerUi.saveTargets) {
            ownerUi.saveTargets.addEventListener('click', async () => {
                try {
                    await saveTargets();
                } catch (e) {
                    showToast(e && e.message ? e.message : 'Error', 'error');
                }
            });
        }

        if (ownerUi.send) {
            ownerUi.send.addEventListener('click', async () => {
                try {
                    await sendBroadcast();
                } catch (e) {
                    showToast(e && e.message ? e.message : 'Error', 'error');
                }
            });
        }

        loadTargets().catch(() => {});
    };

    const fetchMe = async () => {
        const res = await fetch('/me');
        if (res.status === 401) {
            location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search);
            return null;
        }
        if (!res.ok) throw new Error('No se pudo cargar tu cuenta');
        const data = await res.json();
        return data && data.result ? data.result : null;
    };

    const openAcct = async () => {
        if (!acct.panel) return;
        acct.open = true;
        acct.panel.classList.add('open');
        acct.panel.setAttribute('aria-hidden', 'false');
        try {
            if (!acct.me) acct.me = await fetchMe();
            renderAccount();
            applyRoleUI();
        } catch (e) {
            showToast(e && e.message ? e.message : 'Error', 'error');
        }
    };

    const closeAcct = () => {
        if (!acct.panel) return;
        acct.open = false;
        acct.panel.classList.remove('open');
        acct.panel.setAttribute('aria-hidden', 'true');
    };

    if (acct.btn && acct.panel) {
        acct.btn.addEventListener('click', async (e) => {
            e.preventDefault();
            e.stopPropagation();
            // close notifications if open
            if (notif.open) closePanel();
            if (acct.open) closeAcct();
            else await openAcct();
        });

        document.addEventListener('click', (e) => {
            if (!acct.open) return;
            if (e.target.closest('#acctPanel') || e.target.closest('#acctBtn')) return;
            closeAcct();
        });
    }

    if (acct.save) {
        acct.save.addEventListener('click', async () => {
            try {
                const payload = {
                    name: acct.inName ? acct.inName.value : '',
                    avatarUrl: acct.inAvatar ? acct.inAvatar.value : ''
                };

                const res = await fetch('/me/profile', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                    credentials: 'same-origin'
                });
                const data = await res.json().catch(() => null);
                if (!res.ok) throw new Error((data && data.error) ? data.error : 'No se pudo guardar');

                acct.me = {
                    uid: data.result.id,
                    email: data.result.email,
                    name: data.result.name,
                    avatarUrl: data.result.avatarUrl,
                    role: data.result.role,
                    readOnly: false
                };
                renderAccount();
                applyRoleUI();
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

                acct.me = {
                    uid: data.result.id,
                    email: data.result.email,
                    name: data.result.name,
                    avatarUrl: data.result.avatarUrl,
                    role: data.result.role,
                    readOnly: false
                };
                if (acct.inAvatar) acct.inAvatar.value = acct.me.avatarUrl || '';
                if (acct.inAvatarFile) acct.inAvatarFile.value = '';
                renderAccount();
                applyRoleUI();
                showToast('Foto subida', 'success');
            } catch (e) {
                showToast(e && e.message ? e.message : 'Error', 'error');
            }
        });
    }

    if (acct.inAvatarFile) {
        acct.inAvatarFile.addEventListener('change', () => {
            const file = acct.inAvatarFile.files ? acct.inAvatarFile.files[0] : null;
            if (!file) return;
            if (!/^image\/(png|jpeg|webp|gif)$/i.test(String(file.type || ''))) {
                showToast('Formato no permitido. Usa JPG/PNG/WebP/GIF.', 'error');
                acct.inAvatarFile.value = '';
                return;
            }
            try {
                const previewUrl = URL.createObjectURL(file);
                if (acct.avatar) {
                    acct.avatar.innerHTML = '';
                    const img = document.createElement('img');
                    img.src = previewUrl;
                    img.alt = 'Preview';
                    img.onload = () => URL.revokeObjectURL(previewUrl);
                    img.onerror = () => URL.revokeObjectURL(previewUrl);
                    acct.avatar.appendChild(img);
                }
            } catch {
                // ignore
            }
        });
    }

    // Load account summary for header
    try {
        acct.me = await fetchMe();
        renderAccount();
        applyRoleUI();
    } catch {
        // ignore
    }

    // Check for saved theme preference
    const themeToggle = document.getElementById('themeToggle');
    
    if (localStorage.getItem('darkMode') === 'true') {
        document.body.classList.add('dark-mode');
        themeToggle.checked = true;
    }

    // Enhanced theme toggle functionality
    themeToggle.addEventListener('change', () => {
        document.body.classList.toggle('dark-mode');
        const isDarkMode = document.body.classList.contains('dark-mode');
        localStorage.setItem('darkMode', isDarkMode);
        
        // Show toast notification
        showToast(`Switched to ${isDarkMode ? 'dark' : 'light'} mode`, 'success');
    });

    // Improved clear search button functionality
    document.getElementById('clearSearch').addEventListener('click', () => {
        const searchInput = document.getElementById('searchInput');
        if (searchInput.value.length > 0) {
            searchInput.value = '';
            searchInput.focus();
            // Trigger input event to update the search results
            searchInput.dispatchEvent(new Event('input'));
            // Add haptic feedback animation
            searchInput.classList.add('shake-animation');
            setTimeout(() => {
                searchInput.classList.remove('shake-animation');
            }, 400);
        }
    });

    // Enhanced copy to clipboard functionality
    const copyToClipboard = (elementId) => {
        const element = document.getElementById(elementId);
        const text = element.textContent;
        
        navigator.clipboard.writeText(text).then(() => {
            const btn = elementId === 'apiEndpoint' ? 
                document.getElementById('copyEndpoint') : 
                document.getElementById('copyResponse');
            
            // Show enhanced success animation
            btn.innerHTML = '<i class="fas fa-check"></i>';
            btn.classList.add('copy-success');
            
            // Show toast
            showToast('Copied to clipboard successfully!', 'success');
            
            setTimeout(() => {
                btn.innerHTML = '<i class="far fa-copy"></i>';
                btn.classList.remove('copy-success');
            }, 1500);
        }).catch(err => {
            showToast('Failed to copy text: ' + err, 'error');
        });
    };
    
    document.getElementById('copyEndpoint').addEventListener('click', () => {
        copyToClipboard('apiEndpoint');
    });
    
    document.getElementById('copyResponse').addEventListener('click', () => {
        copyToClipboard('apiResponseContent');
    });

    try {
        // Fetch settings with improved error handling
        const settingsResponse = await fetch('/src/settings.json');
        
        if (!settingsResponse.ok) {
            throw new Error(`Failed to load settings: ${settingsResponse.status} ${settingsResponse.statusText}`);
        }
        
        const settings = await settingsResponse.json();

        // Enhanced content setter function
        const setContent = (id, property, value, fallback = '') => {
            const element = document.getElementById(id);
            if (element) element[property] = value || fallback;
        };
        
        // Set page content from settings with fallbacks
        const currentYear = new Date().getFullYear();
        setContent('page', 'textContent', settings.name, "MelodyApi");
        setContent('wm', 'textContent', `© ${currentYear} ${settings.apiSettings?.creator || 'Melodia'}. All rights reserved.`);
        setContent('header', 'textContent', settings.name, "MelodyApi");
        setContent('name', 'textContent', settings.name, "MelodyApi");
        setContent('sideNavName', 'textContent', settings.name || "API");
        setContent('version', 'textContent', settings.version, "v1.0");
        setContent('versionHeader', 'textContent', settings.header?.status, "Active!");
        setContent('description', 'textContent', settings.description, "Simple Web API's");

        // Set banner image with improved error handling
        const dynamicImage = document.getElementById('dynamicImage');
        if (dynamicImage) {
            if (settings.bannerImage) {
                dynamicImage.src = settings.bannerImage;
            }
            
            // Add loading animation and error handling
            dynamicImage.onerror = () => {
                dynamicImage.src = '/src/banner-oguricap.jpg'; // Fallback image
                showToast('Failed to load banner image, using default', 'error');
            };
            
            dynamicImage.onload = () => {
                dynamicImage.classList.add('fade-in');
            };
        }

        // Set links with enhanced UI
        const apiLinksContainer = document.getElementById('apiLinks');
        if (apiLinksContainer && settings.links?.length) {
            apiLinksContainer.innerHTML = ''; // Clear existing links
            
            settings.links.forEach(({ url, name }, index) => {
                const link = document.createElement('a');
                link.href = url;
                link.textContent = name;
                link.target = '_blank';
                link.className = 'api-link';
                link.style.animationDelay = `${index * 0.1}s`;
                link.setAttribute('aria-label', name);
                
                // Add icon based on URL
                if (url.includes('github')) {
                    link.innerHTML = `<i class="fab fa-github"></i> ${name}`;
                } else if (url.includes('docs') || url.includes('documentation')) {
                    link.innerHTML = `<i class="fas fa-book"></i> ${name}`;
                } else {
                    link.innerHTML = `<i class="fas fa-external-link-alt"></i> ${name}`;
                }
                
                apiLinksContainer.appendChild(link);
            });
        }

        // Render Snoopy gallery cards (Catbox)
        const snoopyGallery = document.getElementById('snoopyGallery');
        if (snoopyGallery) {
            const images = Array.isArray(settings.snoopyImages) ? settings.snoopyImages : [];
            snoopyGallery.innerHTML = '';

            if (!images.length) {
                snoopyGallery.innerHTML = '<p class="text-slate-600">No hay imagenes de Snoopy configuradas en <code>snoopyImages</code>.</p>';
            } else {
                images.forEach((image, index) => {
                    const card = document.createElement('article');
                    card.className = 'rounded-2xl overflow-hidden bg-white/80 backdrop-blur border border-white/70 shadow-md';
                    card.innerHTML = `
                        <img src="${image}" alt="Snoopy ${index + 1}" class="w-full h-56 object-cover" loading="lazy" />
                        <div class="p-4 flex items-center justify-between">
                            <p class="text-sm font-semibold text-slate-700 m-0">Snoopy #${index + 1}</p>
                            <a href="${image}" target="_blank" rel="noopener noreferrer" class="text-xs px-3 py-1 rounded-full bg-slate-900 text-white">Open</a>
                        </div>
                    `;
                    snoopyGallery.appendChild(card);
                });
            }
        }

        // Create API content with enhanced UI and animations
        const apiContent = document.getElementById('apiContent');
        if (!settings.categories || !settings.categories.length) {
            apiContent.innerHTML = `
                <div class="no-results-message">
                    <i class="fas fa-database"></i>
                    <p>No API categories found</p>
                    <button class="btn btn-primary" onclick="location.reload()">
                        <i class="fas fa-sync-alt"></i> Refresh
                    </button>
                </div>
            `;
        } else {
            settings.categories.forEach((category, categoryIndex) => {
                // Sort items alphabetically
                const sortedItems = category.items.sort((a, b) => a.name.localeCompare(b.name));
                
                const categoryElement = document.createElement('div');
                categoryElement.className = 'category-section';
                categoryElement.style.transitionDelay = `${categoryIndex * 0.08}s`;
                
                const categoryHeader = document.createElement('h3');
                categoryHeader.className = 'category-header';
                categoryHeader.textContent = category.name;
                
                // Add category icon if available
                if (category.icon) {
                    const icon = document.createElement('i');
                    icon.className = category.icon;
                    icon.style.color = 'var(--primary-color)';
                    categoryHeader.prepend(icon);
                }
                
                categoryElement.appendChild(categoryHeader);
                
                // Add category image if available
                if (category.image) {
                    const categoryImage = document.createElement('img');
                    categoryImage.src = category.image;
                    categoryImage.alt = `${category.name} category`;
                    categoryImage.className = 'category-image';
                    categoryElement.appendChild(categoryImage);
                }
                
                const itemsRow = document.createElement('div');
                itemsRow.className = 'row';
                
                sortedItems.forEach((item, index) => {
                    const itemCol = document.createElement('div');
                    itemCol.className = 'col-md-6 col-lg-4 api-item';
                    itemCol.dataset.name = item.name;
                    itemCol.dataset.desc = item.desc;
                    itemCol.dataset.category = category.name;
                    itemCol.style.transitionDelay = `${index * 0.035}s`;
                    
                    const heroSection = document.createElement('div');
                    heroSection.className = 'hero-section';
                    
                    const infoDiv = document.createElement('div');
                    
                    const itemTitle = document.createElement('h5');
                    itemTitle.className = 'mb-0';
                    itemTitle.textContent = item.name;
                    
                    const itemDesc = document.createElement('p');
                    itemDesc.className = 'text-muted mb-0';
                    itemDesc.textContent = item.desc;
                    
                    infoDiv.appendChild(itemTitle);
                    infoDiv.appendChild(itemDesc);
                    
                    const actionsDiv = document.createElement('div');
                    actionsDiv.className = 'api-actions';
                    
                    const getBtn = document.createElement('button');
                    getBtn.className = 'btn get-api-btn';
                    getBtn.innerHTML = '<i class="fas fa-code"></i> GET';
                    getBtn.dataset.apiPath = item.path;
                    getBtn.dataset.apiName = item.name;
                    getBtn.dataset.apiDesc = item.desc;
                    getBtn.setAttribute('aria-label', `Get ${item.name} API`);
                    
                    // Add API status indicator with enhanced styling
                    const statusIndicator = document.createElement('div');
                    statusIndicator.className = 'api-status';
                    
                    // Set status based on item.status (or default to "ready")
                    const status = item.status || "ready";
                    let statusClass, statusIcon, statusTooltip;
                    
                    switch(status) {
                        case "error":
                            statusClass = "status-error";
                            statusIcon = "fa-exclamation-triangle";
                            statusTooltip = "API has errors";
                            break;
                        case "update":
                            statusClass = "status-update";
                            statusIcon = "fa-arrow-up";
                            statusTooltip = "Updates available";
                            break;
                        default: // "ready"
                            statusClass = "status-ready";
                            statusIcon = "fa-circle";
                            statusTooltip = "API is ready";
                    }
                    
                    statusIndicator.classList.add(statusClass);
                    statusIndicator.setAttribute('title', statusTooltip);
                    statusIndicator.setAttribute('data-bs-toggle', 'tooltip');
                    statusIndicator.setAttribute('data-bs-placement', 'left');
                    
                    const icon = document.createElement('i');
                    icon.className = `fas ${statusIcon}`;
                    statusIndicator.appendChild(icon);
                    
                    const statusText = document.createElement('span');
                    statusText.textContent = status;
                    statusIndicator.appendChild(statusText);
                    
                    actionsDiv.appendChild(getBtn);
                    actionsDiv.appendChild(statusIndicator);
                    
                    heroSection.appendChild(infoDiv);
                    heroSection.appendChild(actionsDiv);
                    
                    itemCol.appendChild(heroSection);
                    itemsRow.appendChild(itemCol);
                });
                
                categoryElement.appendChild(itemsRow);
                apiContent.appendChild(categoryElement);
            });
        }

        // Enhanced search functionality with improved UX
        const searchInput = document.getElementById('searchInput');
        const clearSearchBtn = document.getElementById('clearSearch');
        
        searchInput.addEventListener('focus', () => {
            // Add animation to search container on focus
            searchInput.parentElement.classList.add('search-focused');
        });
        
        searchInput.addEventListener('blur', () => {
            searchInput.parentElement.classList.remove('search-focused');
        });
        
        searchInput.addEventListener('input', () => {
            const searchTerm = searchInput.value.toLowerCase();
            
            // Show/hide clear button based on search input with animation
            if (searchTerm.length > 0) {
                clearSearchBtn.style.opacity = '1';
                clearSearchBtn.style.pointerEvents = 'auto';
            } else {
                clearSearchBtn.style.opacity = '0';
                clearSearchBtn.style.pointerEvents = 'none';
            }
            
            const apiItems = document.querySelectorAll('.api-item');
            const categoryHeaders = document.querySelectorAll('.category-header');
            const categoryImages = document.querySelectorAll('.category-image');
            const categoryCount = {};

            apiItems.forEach(item => {
                const name = item.getAttribute('data-name').toLowerCase();
                const desc = item.getAttribute('data-desc').toLowerCase();
                const category = item.getAttribute('data-category').toLowerCase();
                
                const matchesSearch = name.includes(searchTerm) || 
                                     desc.includes(searchTerm) || 
                                     category.includes(searchTerm);
                
                if (matchesSearch) {
                    item.style.display = '';
                    // Highlight what was found
                    if (searchTerm !== '') {
                        item.classList.add('search-match');
                        setTimeout(() => item.classList.remove('search-match'), 800);
                    }
                    
                    // Count visible items per category
                    if (!categoryCount[category]) {
                        categoryCount[category] = 0;
                    }
                    categoryCount[category]++;
                } else {
                    item.style.display = 'none';
                }
            });

            categoryHeaders.forEach((header, index) => {
                const categorySection = header.closest('.category-section');
                const categoryRow = categorySection.querySelector('.row');
                const categoryName = header.textContent.toLowerCase();
                
                if (categoryCount[categoryName] > 0) {
                    categorySection.style.display = '';
                    if (categoryImages[index]) {
                        categoryImages[index].style.display = '';
                    }
                    
                    // Add counter badge to header for non-empty search
                    if (searchTerm.length > 0) {
                        let countBadge = header.querySelector('.count-badge');
                        if (!countBadge) {
                            countBadge = document.createElement('span');
                            countBadge.className = 'count-badge';
                            countBadge.style.fontSize = '14px';
                            countBadge.style.marginLeft = '10px';
                            countBadge.style.fontWeight = 'normal';
                            countBadge.style.color = 'var(--text-muted)';
                            header.appendChild(countBadge);
                        }
                        countBadge.textContent = `(${categoryCount[categoryName]} results)`;
                    } else {
                        const countBadge = header.querySelector('.count-badge');
                        if (countBadge) {
                            header.removeChild(countBadge);
                        }
                    }
                } else {
                    categorySection.style.display = 'none';
                    if (categoryImages[index]) {
                        categoryImages[index].style.display = 'none';
                    }
                }
            });
            
            // Show enhanced no results message if needed
            const noVisibleSections = Array.from(document.querySelectorAll('.category-section')).every(
                section => section.style.display === 'none'
            );
            
            let noResultsMsg = document.getElementById('noResultsMessage');
            
            if (noVisibleSections && searchTerm.length > 0) {
                if (!noResultsMsg) {
                    noResultsMsg = document.createElement('div');
                    noResultsMsg.id = 'noResultsMessage';
                    noResultsMsg.className = 'no-results-message fade-in';
                    noResultsMsg.innerHTML = `
                        <i class="fas fa-search"></i>
                        <p>No results found for "<span>${searchTerm}</span>"</p>
                        <button id="clearSearchFromMsg" class="btn btn-primary">
                            <i class="fas fa-times"></i> Clear Search
                        </button>
                    `;
                    apiContent.appendChild(noResultsMsg);
                    
                    document.getElementById('clearSearchFromMsg').addEventListener('click', () => {
                        searchInput.value = '';
                        searchInput.dispatchEvent(new Event('input'));
                        searchInput.focus();
                    });
                } else {
                    noResultsMsg.querySelector('span').textContent = searchTerm;
                    noResultsMsg.style.display = 'flex';
                }
            } else if (noResultsMsg) {
                noResultsMsg.style.display = 'none';
            }
        });

        // Enhanced API Button click handler
        document.addEventListener('click', event => {
            const getApiBtn = event.target.closest('.get-api-btn');
            if (!getApiBtn) return;

            // Add click feedback animation
            getApiBtn.classList.add('pulse-animation');
            setTimeout(() => {
                getApiBtn.classList.remove('pulse-animation');
            }, 300);

            const { apiPath, apiName, apiDesc } = getApiBtn.dataset;
            const modal = new bootstrap.Modal(document.getElementById('apiResponseModal'));
            const modalRefs = {
                label: document.getElementById('apiResponseModalLabel'),
                desc: document.getElementById('apiResponseModalDesc'),
                content: document.getElementById('apiResponseContent'),
                container: document.getElementById('responseContainer'),
                endpoint: document.getElementById('apiEndpoint'),
                spinner: document.getElementById('apiResponseLoading'),
                queryInputContainer: document.getElementById('apiQueryInputContainer'),
                submitBtn: document.getElementById('submitQueryBtn')
            };

            // Reset modal with enhanced animations
            modalRefs.label.textContent = apiName;
            modalRefs.desc.textContent = apiDesc;
            modalRefs.content.textContent = '';
            modalRefs.endpoint.textContent = '';
            modalRefs.spinner.classList.add('d-none');
            modalRefs.content.classList.add('d-none');
            modalRefs.container.classList.add('d-none');
            modalRefs.endpoint.classList.add('d-none');

            modalRefs.queryInputContainer.innerHTML = '';
            modalRefs.submitBtn.classList.add('d-none');
            modalRefs.submitBtn.disabled = true;
            modalRefs.submitBtn.classList.remove('btn-active');

            let baseApiUrl = `${window.location.origin}${apiPath}`;
            let params = new URLSearchParams(apiPath.split('?')[1]);
            let hasParams = params.toString().length > 0;

            if (hasParams) {
                // Create enhanced input fields for parameters
                const paramContainer = document.createElement('div');
                paramContainer.className = 'param-container';

                const paramsArray = Array.from(params.keys());
                
                const formTitle = document.createElement('h6');
                formTitle.className = 'param-form-title';
                formTitle.innerHTML = '<i class="fas fa-sliders-h"></i> Parameters';
                paramContainer.appendChild(formTitle);
                
                paramsArray.forEach((param, index) => {
                    const paramGroup = document.createElement('div');
                    paramGroup.className = index < paramsArray.length - 1 ? 'mb-3 param-group' : 'param-group';

                    // Create enhanced label with animated focus effect
                    const labelContainer = document.createElement('div');
                    labelContainer.className = 'param-label-container';
                    
                    const label = document.createElement('label');
                    label.className = 'form-label';
                    label.textContent = param;
                    label.htmlFor = `param-${param}`;
                    
                    // Add required indicator
                    const requiredSpan = document.createElement('span');
                    requiredSpan.className = 'required-indicator';
                    requiredSpan.textContent = '*';
                    label.appendChild(requiredSpan);
                    
                    labelContainer.appendChild(label);
                    
                    // Add enhanced parameter description tooltip
                    const currentItem = settings.categories
                        .flatMap(category => category.items)
                        .find(item => item.path === apiPath);
                    
                    if (currentItem && currentItem.params && currentItem.params[param]) {
                        const tooltipIcon = document.createElement('i');
                        tooltipIcon.className = 'fas fa-info-circle param-info';
                        tooltipIcon.setAttribute('data-bs-toggle', 'tooltip');
                        tooltipIcon.setAttribute('data-bs-placement', 'top');
                        tooltipIcon.title = currentItem.params[param];
                        labelContainer.appendChild(tooltipIcon);
                    }
                    
                    paramGroup.appendChild(labelContainer);
                    
                    // Create input with enhanced styling
                    const inputContainer = document.createElement('div');
                    inputContainer.className = 'input-container';
                    
                    const inputField = document.createElement('input');
                    inputField.type = 'text';
                    inputField.className = 'form-control custom-input';
                    inputField.id = `param-${param}`;
                    inputField.placeholder = `Enter ${param}...`;
                    inputField.dataset.param = param;
                    inputField.required = true;
                    inputField.autocomplete = "off";
                    
                    // Add animation and validation events
                    inputField.addEventListener('focus', () => {
                        inputContainer.classList.add('input-focused');
                    });
                    
                    inputField.addEventListener('blur', () => {
                        inputContainer.classList.remove('input-focused');
                        
                        // Validate on blur
                        if (!inputField.value.trim()) {
                            inputField.classList.add('is-invalid');
                        } else {
                            inputField.classList.remove('is-invalid');
                        }
                    });
                    
                    inputField.addEventListener('input', validateInputs);
                    
                    inputContainer.appendChild(inputField);
                    paramGroup.appendChild(inputContainer);
                    paramContainer.appendChild(paramGroup);
                });
                
                // Check for inner description and add with enhanced styling
                const currentItem = settings.categories
                    .flatMap(category => category.items)
                    .find(item => item.path === apiPath);

                if (currentItem && currentItem.innerDesc) {
                    const innerDescDiv = document.createElement('div');
                    innerDescDiv.className = 'inner-desc';
                    innerDescDiv.innerHTML = `<i class="fas fa-info-circle"></i> ${currentItem.innerDesc.replace(/\n/g, '<br>')}`;
                    paramContainer.appendChild(innerDescDiv);
                }

                modalRefs.queryInputContainer.appendChild(paramContainer);
                modalRefs.submitBtn.classList.remove('d-none');

                // Enhanced submit button handler
                modalRefs.submitBtn.onclick = async () => {
                    const inputs = modalRefs.queryInputContainer.querySelectorAll('input');
                    const newParams = new URLSearchParams();
                    let isValid = true;

                    inputs.forEach(input => {
                        if (!input.value.trim()) {
                            isValid = false;
                            input.classList.add('is-invalid');
                            input.parentElement.classList.add('shake-animation');
                            setTimeout(() => {
                                input.parentElement.classList.remove('shake-animation');
                            }, 500);
                        } else {
                            input.classList.remove('is-invalid');
                            newParams.append(input.dataset.param, input.value.trim());
                        }
                    });

                    if (!isValid) {
                        // Enhanced error message with animation
                        const errorMsg = document.createElement('div');
                        errorMsg.className = 'alert alert-danger mt-3 fade-in';
                        errorMsg.innerHTML = '<i class="fas fa-exclamation-circle"></i> Please fill in all required fields.';
                        
                        // Remove existing error message if any
                        const existingError = modalRefs.queryInputContainer.querySelector('.alert');
                        if (existingError) existingError.remove();
                        
                        modalRefs.queryInputContainer.appendChild(errorMsg);
                        
                        // Shake the submit button for feedback
                        modalRefs.submitBtn.classList.add('shake-animation');
                        setTimeout(() => {
                            modalRefs.submitBtn.classList.remove('shake-animation');
                        }, 500);
                        
                        return;
                    }

                    // Enhanced loading animation
                    modalRefs.submitBtn.disabled = true;
                    modalRefs.submitBtn.innerHTML = '<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Processing...';

                    const apiUrlWithParams = `${window.location.origin}${apiPath.split('?')[0]}?${newParams.toString()}`;
                    
                    // Improved animated transition
                    modalRefs.queryInputContainer.style.opacity = '0';
                    setTimeout(() => {
                        modalRefs.queryInputContainer.innerHTML = '';
                        modalRefs.queryInputContainer.style.opacity = '1';
                        modalRefs.submitBtn.classList.add('d-none');
                        handleApiRequest(apiUrlWithParams, modalRefs, apiName);
                    }, 300);
                };
                
                // Initialize tooltips
                const tooltips = modalRefs.queryInputContainer.querySelectorAll('[data-bs-toggle="tooltip"]');
                tooltips.forEach(tooltip => {
                    new bootstrap.Tooltip(tooltip);
                });
            } else {
                handleApiRequest(baseApiUrl, modalRefs, apiName);
            }

            modal.show();
        });

        // Enhanced input validation with visual feedback
        function validateInputs() {
            const submitBtn = document.getElementById('submitQueryBtn');
            const inputs = document.querySelectorAll('.param-container input');
            const isValid = Array.from(inputs).every(input => input.value.trim() !== '');
            
            if (isValid) {
                submitBtn.disabled = false;
                submitBtn.classList.add('btn-active');
            } else {
                submitBtn.disabled = true;
                submitBtn.classList.remove('btn-active');
            }
            
            // Remove validation error on input
            this.classList.remove('is-invalid');
            
            // Remove error message when user starts typing
            const errorMsg = document.querySelector('.alert.alert-danger');
            if (errorMsg && this.value.trim() !== '') {
                errorMsg.classList.add('fade-out');
                setTimeout(() => errorMsg.remove(), 300);
            }
        }

        // Enhanced API request handler with improved animations and error handling
        async function handleApiRequest(apiUrl, modalRefs, apiName) {
            modalRefs.spinner.classList.remove('d-none');
            modalRefs.container.classList.add('d-none');
            
            // Display the endpoint with enhanced typing animation
            modalRefs.endpoint.textContent = '';
            modalRefs.endpoint.classList.remove('d-none');
            
            const typingSpeed = 20; // ms per character
            const endpointText = apiUrl;
            let charIndex = 0;
            
            const typeEndpoint = () => {
                if (charIndex < endpointText.length) {
                    modalRefs.endpoint.textContent += endpointText.charAt(charIndex);
                    charIndex++;
                    setTimeout(typeEndpoint, typingSpeed);
                }
            };
            
            typeEndpoint();

            try {
                // Add request timeout for better UX
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 15000); // 15s timeout
                
                const response = await fetch(apiUrl, { 
                    signal: controller.signal 
                }).catch(error => {
                    if (error.name === 'AbortError') {
                        throw new Error('Request timed out. Please try again.');
                    }
                    throw error;
                });
                
                clearTimeout(timeoutId);

                if (!response.ok) {
                    throw new Error(`HTTP error! status: ${response.status} - ${response.statusText || 'Unknown error'}`);
                }

                const contentType = response.headers.get('Content-Type');
                if (contentType && contentType.startsWith('image/')) {
                    // Handle image response with enhanced animation
                    const blob = await response.blob();
                    const imageUrl = URL.createObjectURL(blob);

                    const img = document.createElement('img');
                    img.src = imageUrl;
                    img.alt = apiName;
                    img.className = 'response-image fade-in';
                    img.style.maxWidth = '100%';
                    img.style.height = 'auto';
                    img.style.borderRadius = 'var(--border-radius)';
                    img.style.boxShadow = 'var(--shadow)';
                    img.style.transition = 'var(--transition)';
                    
                    // Add hover effect
                    img.onmouseover = () => {
                        img.style.transform = 'scale(1.02)';
                        img.style.boxShadow = 'var(--hover-shadow)';
                    };
                    
                    img.onmouseout = () => {
                        img.style.transform = 'scale(1)';
                        img.style.boxShadow = 'var(--shadow)';
                    };

                    modalRefs.content.innerHTML = '';
                    modalRefs.content.appendChild(img);
                    
                    // Show download button for images
                    const downloadBtn = document.createElement('button');
                    downloadBtn.className = 'btn btn-primary mt-3';
                    downloadBtn.innerHTML = '<i class="fas fa-download"></i> Download Image';
                    downloadBtn.style.width = '100%';
                    
                    downloadBtn.onclick = () => {
                        const link = document.createElement('a');
                        link.href = imageUrl;
                        link.download = `${apiName.toLowerCase().replace(/\s+/g, '-')}.${blob.type.split('/')[1]}`;
                        document.body.appendChild(link);
                        link.click();
                        document.body.removeChild(link);
                        
                        // Show notification
                        showToast('Image download started!', 'success');
                    };
                    
                    modalRefs.content.appendChild(downloadBtn);
                } else {
                    // Handle JSON response with enhanced syntax highlighting and animation
                    const data = await response.json();
                    
                    // Pretty-print JSON with enhanced syntax highlighting
                    const formattedJson = syntaxHighlight(JSON.stringify(data, null, 2));
                    modalRefs.content.innerHTML = formattedJson;
                    
                    // Add code folding for large responses with enhanced UI
                    if (JSON.stringify(data, null, 2).split('\n').length > 15) {
                        addCodeFolding(modalRefs.content);
                    }
                }

                modalRefs.container.classList.remove('d-none');
                modalRefs.content.classList.remove('d-none');
                
                // Animate the response container with enhanced animation
                modalRefs.container.classList.add('slide-in-bottom');
                
                // Show success toast
                showToast(`Successfully retrieved ${apiName}`, 'success');
            } catch (error) {
                // Enhanced error display with more information
                const errorContainer = document.createElement('div');
                errorContainer.className = 'error-container fade-in';
                
                const errorIcon = document.createElement('div');
                errorIcon.className = 'error-icon';
                errorIcon.innerHTML = '<i class="fas fa-exclamation-circle"></i>';
                
                const errorMessage = document.createElement('div');
                errorMessage.className = 'error-message';
                errorMessage.innerHTML = `
                    <h6>Error Occurred</h6>
                    <p>${error.message}</p>
                    <div class="mt-2">
                        <button class="btn btn-sm retry-btn">
                            <i class="fas fa-sync-alt"></i> Retry Request
                        </button>
                    </div>
                `;
                
                errorContainer.appendChild(errorIcon);
                errorContainer.appendChild(errorMessage);
                
                modalRefs.content.innerHTML = '';
                modalRefs.content.appendChild(errorContainer);
                modalRefs.container.classList.remove('d-none');
                modalRefs.content.classList.remove('d-none');
                
                // Add retry functionality
                errorContainer.querySelector('.retry-btn').addEventListener('click', () => {
                    modalRefs.content.classList.add('d-none');
                    modalRefs.container.classList.add('d-none');
                    handleApiRequest(apiUrl, modalRefs, apiName);
                });
                
                // Show error toast
                showToast('Error retrieving data. Check response for details.', 'error');
            } finally {
                modalRefs.spinner.classList.add('d-none');
            }
        }
        
        // Enhanced code folding functionality
        function addCodeFolding(container) {
            const codeLines = container.innerHTML.split('\n');
            let foldableContent = '';
            let inObject = false;
            let objectLevel = 0;
            let foldedLineCount = 0;
            
            for (let i = 0; i < codeLines.length; i++) {
                const line = codeLines[i];
                
                if (line.includes('{') && !line.includes('}')) {
                    if (!inObject) {
                        foldableContent += `<div class="code-fold-trigger" data-folded="false">${line}</div>`;
                        foldableContent += '<div class="code-fold-content">';
                        inObject = true;
                        objectLevel = 1;
                    } else {
                        foldableContent += line + '\n';
                        objectLevel++;
                    }
                } else if (line.includes('}') && !line.includes('{')) {
                    objectLevel--;
                    if (objectLevel === 0 && inObject) {
                        foldableContent += line + '\n';
                        foldableContent += '</div>';
                        inObject = false;
                    } else {
                        foldableContent += line + '\n';
                    }
                } else {
                    if (inObject) {
                        foldableContent += line + '\n';
                        foldedLineCount++;
                    } else {
                        foldableContent += line + '\n';
                    }
                }
            }
            
            container.innerHTML = foldableContent;
            
            // Add enhanced click handlers for fold/unfold
            const foldTriggers = container.querySelectorAll('.code-fold-trigger');
            foldTriggers.forEach(trigger => {
                trigger.addEventListener('click', () => {
                    const isFolded = trigger.getAttribute('data-folded') === 'true';
                    const content = trigger.nextElementSibling;
                    
                    if (isFolded) {
                        // Unfold with animation
                        content.style.maxHeight = '0';
                        content.style.display = 'block';
                        setTimeout(() => {
                            content.style.maxHeight = content.scrollHeight + 'px';
                            trigger.setAttribute('data-folded', 'false');
                            trigger.classList.remove('folded');
                        }, 10);
                        
                        setTimeout(() => {
                            content.style.maxHeight = '';
                        }, 300);
                    } else {
                        // Fold with animation
                        content.style.maxHeight = content.scrollHeight + 'px';
                        setTimeout(() => {
                            content.style.maxHeight = '0';
                        }, 10);
                        
                        setTimeout(() => {
                            content.style.display = 'none';
                            trigger.setAttribute('data-folded', 'true');
                            trigger.classList.add('folded');
                        }, 300);
                    }
                });
                
                // Add enhanced fold icon and count
                if (trigger.nextElementSibling.classList.contains('code-fold-content')) {
                    const lineCount = trigger.nextElementSibling.innerHTML.split('\n').length - 1;
                    const foldIndicator = document.createElement('span');
                    foldIndicator.className = 'fold-indicator';
                    foldIndicator.innerHTML = `<i class="fas fa-chevron-down"></i> ${lineCount} lines`;
                    trigger.appendChild(foldIndicator);
                }
            });
        }
        
        // Enhanced JSON syntax highlighting
        function syntaxHighlight(json) {
            json = json.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            return json.replace(/("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g, function (match) {
                let cls = 'json-number';
                if (/^"/.test(match)) {
                    if (/:$/.test(match)) {
                        cls = 'json-key';
                    } else {
                        cls = 'json-string';
                    }
                } else if (/true|false/.test(match)) {
                    cls = 'json-boolean';
                } else if (/null/.test(match)) {
                    cls = 'json-null';
                }
                return '<span class="' + cls + '">' + match + '</span>';
            });
        }
        
        // Initialize all tooltips
        const tooltipTriggerList = [].slice.call(document.querySelectorAll('[data-bs-toggle="tooltip"]'));
        tooltipTriggerList.forEach(function (tooltipTriggerEl) {
            new bootstrap.Tooltip(tooltipTriggerEl);
        });

        // Add bell notification dropdown on click
        // Notification bell is handled by the real notification system.
        
    } catch (error) {
        console.error('Error loading settings:', error);
        
        // Show enhanced error notification
        showToast(`Failed to load settings: ${error.message}`, 'error');
    } finally {
        // Add enhanced animation to loading screen disappearance
        clearInterval(loadingDotsAnimation);
        setTimeout(() => {
            loadingScreen.classList.add('fade-out');
            
            setTimeout(() => {
                loadingScreen.style.display = "none";
                body.classList.remove("no-scroll");
            }, 500);
        }, 1000);
    }
    
    // Animate in cards/sections as they come into view
    const observeElements = () => {
        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('in-view');
                    observer.unobserve(entry.target);
                }
            });
        }, {
            threshold: 0.1
        });
        
        document
            .querySelectorAll('.api-item:not(.in-view), .category-section:not(.in-view)')
            .forEach((el) => observer.observe(el));
    };
    
    // Call on load and whenever content might change
    observeElements();
    // Re-run on window resize
    window.addEventListener('resize', observeElements);
});
