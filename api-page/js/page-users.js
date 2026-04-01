(function () {
  function el(id) {
    return document.getElementById(id);
  }

  function escapeHtml(s) {
    if (window.MelodiaApp && window.MelodiaApp.escapeHtml) return window.MelodiaApp.escapeHtml(s);
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function showToast(msg, type) {
    if (window.MelodiaApp && window.MelodiaApp.showToast) return window.MelodiaApp.showToast(msg, type);
    try { console.log('[toast]', type || 'info', msg); } catch {}
  }

  function fmtTime(iso) {
    try {
      return new Date(iso).toLocaleString();
    } catch {
      return '-';
    }
  }

  async function getJson(url, opts) {
    const res = await fetch(url, { credentials: 'same-origin', ...(opts || {}) });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = data && data.error ? data.error : ('HTTP ' + res.status);
      throw new Error(msg);
    }
    return data;
  }

  function isStaff(me) {
    const role = me && me.role ? String(me.role).toLowerCase() : '';
    return role === 'owner' || role === 'developer';
  }

  function isOwner(me) {
    const role = me && me.role ? String(me.role).toLowerCase() : '';
    return role === 'owner';
  }

  function planLabel(p) {
    const name = p && p.name ? String(p.name) : '';
    const id = p && p.id ? String(p.id) : '';
    const priceCents = p && typeof p.priceCents === 'number' ? p.priceCents : 0;
    const cur = p && p.currency ? String(p.currency) : 'USD';
    const lim = (p && typeof p.monthlyRequestLimit === 'number') ? `${p.monthlyRequestLimit} req/mo` : 'sin limite';
    const price = priceCents > 0 ? `${cur} ${(priceCents / 100).toFixed(2)}` : 'Gratis';
    const active = (p && typeof p.active === 'boolean') ? p.active : true;
    const tag = active ? '' : ' [ARCHIVED]';
    return `${id} - ${name} (${price} / ${lim})${tag}`;
  }

  function formatPrice(plan) {
    const priceCents = plan && typeof plan.priceCents === 'number' ? plan.priceCents : 0;
    const cur = plan && plan.currency ? String(plan.currency) : 'USD';
    if (!priceCents) return 'Gratis';
    return `${cur} ${(priceCents / 100).toFixed(2)}`;
  }

  function renderPlansEditor(editorEl, plans) {
    if (!editorEl) return;
    const arr = Array.isArray(plans) ? plans : [];
    if (!arr.length) {
      editorEl.innerHTML = '<div class="notif-empty">No hay planes.</div>';
      return;
    }

    const createCard = `
      <article class="owner-card" style="padding: 14px; margin-bottom: 12px;">
        <div style="display:flex; align-items:flex-start; justify-content:space-between; gap: 12px; flex-wrap: wrap;">
          <div>
            <div style="font-weight: 950;">Crear plan</div>
            <div class="small" style="color: var(--text-muted); margin-top: 2px;">Crea un plan nuevo (manual).</div>
          </div>
          <div>
            <span class="badge-pill" style="background: rgba(34,197,94,0.12); border-color: rgba(34,197,94,0.25);">Nuevo</span>
          </div>
        </div>

        <div class="owner-row" style="margin-top: 12px;">
          <div class="owner-col">
            <label class="owner-label" for="newPlanId">ID</label>
            <input id="newPlanId" class="owner-input" type="text" placeholder="vip" maxlength="32" />
          </div>
          <div class="owner-col">
            <label class="owner-label" for="newPlanName">Nombre</label>
            <input id="newPlanName" class="owner-input" type="text" placeholder="VIP" maxlength="120" />
          </div>
        </div>

        <div class="owner-row" style="margin-top: 10px;">
          <div class="owner-col">
            <label class="owner-label" for="newPlanCurrency">Moneda</label>
            <input id="newPlanCurrency" class="owner-input" type="text" value="USD" maxlength="12" />
          </div>
          <div class="owner-col">
            <label class="owner-label" for="newPlanPrice">Precio</label>
            <input id="newPlanPrice" class="owner-input" type="number" step="0.01" min="0" value="0" />
          </div>
        </div>

        <div class="owner-row" style="margin-top: 10px;">
          <div class="owner-col">
            <label class="owner-label" for="newPlanLimit">Limite mensual</label>
            <input id="newPlanLimit" class="owner-input" type="number" step="1" min="0" placeholder="Ej: 5000 (vacio = sin limite)" />
          </div>
          <div class="owner-col">
            <label class="owner-label" for="newPlanSort">Orden</label>
            <input id="newPlanSort" class="owner-input" type="number" step="1" value="0" />
          </div>
        </div>

        <div class="owner-row" style="margin-top: 10px;">
          <div class="owner-col">
            <label class="owner-label" for="newPlanActive">Activo</label>
            <select id="newPlanActive" class="owner-input">
              <option value="1" selected>Si</option>
              <option value="0">No</option>
            </select>
          </div>
          <div class="owner-col">
            <label class="owner-label">&nbsp;</label>
            <button class="btn btn-primary plan-create" type="button"><i class="fas fa-plus"></i> Crear plan</button>
          </div>
        </div>

        <label class="owner-label" for="newPlanDesc">Descripcion</label>
        <textarea id="newPlanDesc" class="owner-textarea" rows="2" maxlength="600" placeholder="Descripcion"></textarea>
      </article>
    `;

    editorEl.innerHTML = createCard + arr
      .map((p) => {
        const id = escapeHtml(p.id);
        const name = escapeHtml(p.name || p.id);
        const desc = p.description ? escapeHtml(p.description) : '';
        const cur = escapeHtml(p.currency || 'USD');
        const price = (p && typeof p.priceCents === 'number') ? (p.priceCents / 100) : 0;
        const limit = (p && typeof p.monthlyRequestLimit === 'number') ? p.monthlyRequestLimit : '';
        const active = (p && typeof p.active === 'boolean') ? p.active : true;
        const sortOrder = (p && typeof p.sortOrder === 'number') ? p.sortOrder : 0;
        const subs = p && p.subscribers ? p.subscribers : null;
        const subsText = subs ? `${subs.active || 0} active / ${subs.total || 0} total` : '-';

        return `
          <article class="owner-card" style="padding: 14px; margin-bottom: 12px;">
            <div style="display:flex; align-items:flex-start; justify-content:space-between; gap: 12px; flex-wrap: wrap;">
              <div>
                <div style="font-weight: 950;">${name}</div>
                <div class="small" style="color: var(--text-muted); margin-top: 2px;">ID: <code>${id}</code></div>
                <div class="small" style="color: var(--text-muted); margin-top: 2px;">Subs: <strong style="color: var(--text-color);">${escapeHtml(subsText)}</strong></div>
              </div>
              <div>
                <span class="badge-pill" style="background: rgba(56,189,248,0.14); border-color: rgba(56,189,248,0.25);">${escapeHtml(formatPrice(p))}</span>
              </div>
            </div>
            ${desc ? `<div class="small" style="color: var(--text-muted); margin-top: 8px;">${desc}</div>` : ''}

            <div class="owner-row" style="margin-top: 12px;">
              <div class="owner-col">
                <label class="owner-label" for="planName-${id}">Nombre</label>
                <input id="planName-${id}" class="owner-input" type="text" value="${escapeHtml(p.name)}" maxlength="120" />
              </div>
              <div class="owner-col">
                <label class="owner-label" for="planCurrency-${id}">Moneda</label>
                <input id="planCurrency-${id}" class="owner-input" type="text" value="${cur}" maxlength="12" />
              </div>
            </div>

            <div class="owner-row" style="margin-top: 10px;">
              <div class="owner-col">
                <label class="owner-label" for="planPrice-${id}">Precio</label>
                <input id="planPrice-${id}" class="owner-input" type="number" step="0.01" min="0" value="${escapeHtml(String(price))}" />
              </div>
              <div class="owner-col">
                <label class="owner-label" for="planLimit-${id}">Limite mensual</label>
                <input id="planLimit-${id}" class="owner-input" type="number" step="1" min="0" value="${escapeHtml(String(limit))}" placeholder="Ej: 1500" />
              </div>
            </div>

            <div class="owner-row" style="margin-top: 10px;">
              <div class="owner-col">
                <label class="owner-label" for="planActive-${id}">Activo</label>
                <select id="planActive-${id}" class="owner-input">
                  <option value="1" ${active ? 'selected' : ''}>Si</option>
                  <option value="0" ${!active ? 'selected' : ''}>No</option>
                </select>
              </div>
              <div class="owner-col">
                <label class="owner-label" for="planSort-${id}">Orden</label>
                <input id="planSort-${id}" class="owner-input" type="number" step="1" value="${escapeHtml(String(sortOrder))}" />
              </div>
            </div>

            <label class="owner-label" for="planDesc-${id}">Descripcion</label>
            <textarea id="planDesc-${id}" class="owner-textarea" rows="2" maxlength="600" placeholder="Descripcion">${desc}</textarea>

            <button class="btn btn-primary plan-save" type="button" data-plan-id="${id}"><i class="fas fa-floppy-disk"></i> Guardar plan</button>
          </article>
        `;
      })
      .join('');
  }

  function renderUsers(listEl, users, plans, opts) {
    if (!listEl) return;
    const arr = Array.isArray(users) ? users : [];
    if (!arr.length) {
      listEl.innerHTML = '<div class="notif-empty">No hay usuarios para mostrar.</div>';
      return;
    }

    const canDelete = !!(opts && opts.canDelete);

    const planOptions = (Array.isArray(plans) ? plans : [])
      .map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(planLabel(p))}</option>`)
      .join('');

    listEl.innerHTML = arr
      .map((u) => {
        const email = escapeHtml(u.email || '');
        const name = u.name ? escapeHtml(u.name) : '<span style="color: var(--text-muted);">(sin nombre)</span>';
        const uid = escapeHtml(u.id || '');
        const created = u.createdAt ? escapeHtml(fmtTime(u.createdAt)) : '-';

        const plan = u.plan || {};
        const planId = String(plan.id || 'free');
        const planName = escapeHtml(plan.name || planId);
        const used = u.usage && typeof u.usage.used === 'number' ? u.usage.used : 0;
        const limit = plan && typeof plan.monthlyRequestLimit === 'number' ? plan.monthlyRequestLimit : null;
        const usageText = (typeof limit === 'number') ? `${used}/${limit}` : String(used);
        const keysTotal = u.apiKeys && typeof u.apiKeys.total === 'number' ? u.apiKeys.total : 0;
        const keysActive = u.apiKeys && typeof u.apiKeys.active === 'number' ? u.apiKeys.active : 0;
        const role = u && u.role ? String(u.role) : 'user';

        const badgeStyle = planId === 'pro'
          ? 'background: rgba(56,189,248,0.14); border-color: rgba(56,189,248,0.25);'
          : 'background: rgba(34,197,94,0.12); border-color: rgba(34,197,94,0.22);';

        return `
          <article class="owner-card" style="padding: 14px; margin-bottom: 12px;" data-user="${uid}">
            <div style="display:flex; align-items:flex-start; justify-content:space-between; gap: 12px; flex-wrap: wrap;">
              <div>
                <div style="font-weight: 950;">${email}</div>
                <div class="small" style="color: var(--text-muted); margin-top: 2px;">${name}</div>
              </div>
              <div>
                <span class="badge-pill" style="${badgeStyle}">${planName}</span>
              </div>
            </div>

            <div class="small" style="color: var(--text-muted); margin-top: 10px; display:flex; gap: 14px; flex-wrap: wrap;">
              <span>ID: <code>${uid}</code></span>
              <span>Creado: <strong style="color: var(--text-color);">${created}</strong></span>
              <span>Uso mes: <strong style="color: var(--text-color);">${escapeHtml(usageText)}</strong></span>
              <span>Role: <strong style="color: var(--text-color);">${escapeHtml(role)}</strong></span>
              <span>Keys: <strong style="color: var(--text-color);">${escapeHtml(String(keysActive))}</strong>/${escapeHtml(String(keysTotal))}</span>
            </div>

            <div class="owner-row" style="margin-top: 12px;">
              <div class="owner-col">
                <label class="owner-label" for="plan-${uid}">Plan</label>
                <select id="plan-${uid}" class="owner-input user-plan" data-user-id="${uid}">
                  ${planOptions}
                </select>
              </div>
              <div class="owner-col">
                <label class="owner-label" for="end-${uid}">Periodo termina (opcional)</label>
                <input id="end-${uid}" class="owner-input user-end" data-user-id="${uid}" type="datetime-local" />
              </div>
            </div>

            <div class="owner-row" style="margin-top: 10px;">
              <div class="owner-col">
                <button class="btn btn-primary user-save" type="button" data-user-id="${uid}"><i class="fas fa-floppy-disk"></i> Guardar</button>
              </div>
              <div class="owner-col">
                <button class="btn btn-outline-secondary user-copy" type="button" data-email="${email}"><i class="fas fa-copy"></i> Copiar email</button>
              </div>
            </div>

            <div class="owner-row" style="margin-top: 10px;">
              <div class="owner-col">
                <button class="btn btn-outline-danger user-revoke-keys" type="button" data-user-id="${uid}"><i class="fas fa-ban"></i> Revocar keys</button>
              </div>
              <div class="owner-col">
                ${canDelete
                  ? `<button class="btn btn-danger user-delete" type="button" data-user-id="${uid}" data-email="${email}"><i class="fas fa-trash"></i> Eliminar</button>`
                  : `<button class="btn btn-outline-secondary user-copy-id" type="button" data-user-id="${uid}"><i class="fas fa-copy"></i> Copiar ID</button>`
                }
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    // Select correct current plan after HTML render
    try {
      arr.forEach((u) => {
        const uid = String(u.id || '');
        const planId = u && u.plan && u.plan.id ? String(u.plan.id) : 'free';
        const sel = listEl.querySelector(`select.user-plan[data-user-id="${CSS.escape(uid)}"]`);
        if (sel) sel.value = planId;
      });
    } catch {
      // ignore
    }
  }

  function debounce(fn, ms) {
    let t = null;
    return (...args) => {
      if (t) clearTimeout(t);
      t = setTimeout(() => fn(...args), Math.max(0, Number(ms || 250)));
    };
  }

  window.MelodiaApp.ready.then(async () => {
    const inSearch = el('userSearch');
    const inLimit = el('userLimit');
    const btnReload = el('usersReload');
    const btnClear = el('usersClear');
    const meta = el('usersMeta');
    const list = el('usersList');
    const plansEditor = el('plansEditor');
    const kpiTotal = el('usersTotalKpi');
    const kpiFiltered = el('usersFilteredKpi');
    const kpiPlans = el('usersPlansKpi');
    const kpiRole = el('usersRoleKpi');

    let me = null;
    try {
      me = await window.MelodiaApp.whenMe();
    } catch {
      me = null;
    }

    const canDelete = isOwner(me);
    if (kpiRole) {
      const role = me && me.role ? String(me.role) : 'guest';
      const access = canDelete ? 'full' : (isStaff(me) ? 'staff' : 'none');
      kpiRole.textContent = `${role} / ${access}`;
    }

    if (!isStaff(me)) {
      if (list) list.innerHTML = '<div class="status-empty">Solo disponible para owner/developer.</div>';
      if (meta) meta.textContent = '-';
      return;
    }

    let plans = [];
    try {
      const p = await getJson('/admin/plans');
      plans = p && p.result && Array.isArray(p.result.plans) ? p.result.plans : [];
    } catch (e) {
      plans = [];
      showToast(e && e.message ? e.message : 'No se pudieron cargar planes', 'error');
    }

    renderPlansEditor(plansEditor, plans);

    async function loadUsers() {
      const q = inSearch ? String(inSearch.value || '').trim() : '';
      const limit = inLimit ? Number(inLimit.value || 50) : 50;
      const url = new URL(location.origin + '/admin/users');
      if (q) url.searchParams.set('q', q);
      url.searchParams.set('limit', String(limit));

      const t0 = Date.now();
      const data = await getJson(url.pathname + url.search);
      const r = data && data.result ? data.result : null;
      const users = r && Array.isArray(r.users) ? r.users : [];
      const total = r && typeof r.total === 'number' ? r.total : users.length;
      const ms = r && r.monthStart ? String(r.monthStart) : '';

      renderUsers(list, users, plans, { canDelete });

      if (meta) {
        meta.textContent = `Total: ${total} | Mostrando: ${users.length} | Mes: ${ms || '-'} | ${Date.now() - t0}ms`;
      }

      if (kpiTotal) kpiTotal.textContent = String(total);
      if (kpiFiltered) kpiFiltered.textContent = String(users.length);
      if (kpiPlans) {
        const activePlans = Array.isArray(plans) ? plans.filter((p) => !p || p.active !== false).length : 0;
        const archived = Array.isArray(plans) ? Math.max(0, plans.length - activePlans) : 0;
        kpiPlans.textContent = `${activePlans} act${archived ? ` / ${archived} arc` : ''}`;
      }

      return users;
    }

    const loadUsersDebounced = debounce(() => {
      loadUsers().catch((e) => {
        showToast(e && e.message ? e.message : 'Error', 'error');
      });
    }, 300);

    if (inSearch) inSearch.addEventListener('input', loadUsersDebounced);
    if (inLimit) inLimit.addEventListener('change', loadUsersDebounced);

    if (btnReload) {
      btnReload.addEventListener('click', () => {
        loadUsers().catch((e) => showToast(e && e.message ? e.message : 'Error', 'error'));
      });
    }

    if (btnClear) {
      btnClear.addEventListener('click', () => {
        if (inSearch) inSearch.value = '';
        if (inLimit) inLimit.value = '50';
        loadUsers().catch((e) => showToast(e && e.message ? e.message : 'Error', 'error'));
      });
    }

    if (list) {
      list.addEventListener('click', async (e) => {
        const save = e.target.closest('.user-save');
        const copy = e.target.closest('.user-copy');
        const copyId = e.target.closest('.user-copy-id');
        const revokeKeys = e.target.closest('.user-revoke-keys');
        const del = e.target.closest('.user-delete');

        try {
          if (copy) {
            const email = copy.getAttribute('data-email') || '';
            await navigator.clipboard.writeText(String(email));
            showToast('Email copiado', 'success');
            return;
          }

          if (copyId) {
            const uid = copyId.getAttribute('data-user-id') || '';
            await navigator.clipboard.writeText(String(uid));
            showToast('ID copiado', 'success');
            return;
          }

          if (revokeKeys) {
            const uid = revokeKeys.getAttribute('data-user-id') || '';
            const ok = window.confirm('Revocar TODAS las API keys activas de este usuario?');
            if (!ok) return;

            const data = await getJson('/admin/users/' + encodeURIComponent(uid) + '/api-keys/revoke-all', { method: 'POST' });
            const n = data && data.result && typeof data.result.revoked === 'number' ? data.result.revoked : 0;
            showToast(`Keys revocadas: ${n}`, 'success');
            await loadUsers();
            return;
          }

          if (del) {
            if (!canDelete) throw new Error('Forbidden');
            const uid = del.getAttribute('data-user-id') || '';
            const email = del.getAttribute('data-email') || '';
            const confirmText = window.prompt(`Eliminar usuario ${email || uid}? Escribe DELETE para confirmar:`, '');
            if (confirmText !== 'DELETE') return;

            await getJson('/admin/users/' + encodeURIComponent(uid) + '/delete', { method: 'POST' });
            showToast('Usuario eliminado', 'success');
            await loadUsers();
            return;
          }

          if (save) {
            const uid = save.getAttribute('data-user-id') || '';
            const sel = list.querySelector(`select.user-plan[data-user-id="${CSS.escape(uid)}"]`);
            const end = list.querySelector(`input.user-end[data-user-id="${CSS.escape(uid)}"]`);
            const planId = sel ? String(sel.value || '').trim() : '';
            const endRaw = end ? String(end.value || '').trim() : '';

            if (!uid) throw new Error('Missing user');
            if (!planId) throw new Error('Plan requerido');

            let periodEnd = null;
            if (endRaw) {
              const d = new Date(endRaw);
              if (Number.isNaN(d.getTime())) throw new Error('Fecha invalida');
              periodEnd = d.toISOString();
            }

            await getJson('/owner/billing/set-plan', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ userId: uid, planId, periodEnd })
            });

            showToast('Plan actualizado', 'success');
            await loadUsers();
          }
        } catch (err) {
          showToast(err && err.message ? err.message : 'Error', 'error');
        }
      });
    }

    if (plansEditor) {
      plansEditor.addEventListener('click', async (e) => {
        const create = e.target.closest('.plan-create');
        const save = e.target.closest('.plan-save');
        if (!create && !save) return;

        if (create) {
          try {
            const idEl = document.getElementById('newPlanId');
            const nameEl = document.getElementById('newPlanName');
            const curEl = document.getElementById('newPlanCurrency');
            const priceEl = document.getElementById('newPlanPrice');
            const limitEl = document.getElementById('newPlanLimit');
            const sortEl = document.getElementById('newPlanSort');
            const activeEl = document.getElementById('newPlanActive');
            const descEl = document.getElementById('newPlanDesc');

            const id = idEl ? String(idEl.value || '').trim() : '';
            const name = nameEl ? String(nameEl.value || '').trim() : '';
            const currency = curEl ? String(curEl.value || '').trim() : 'USD';
            const price = priceEl ? Number(priceEl.value || 0) : 0;
            const monthlyRequestLimit = limitEl && String(limitEl.value || '').trim() !== ''
              ? Number(limitEl.value)
              : null;
            const sortOrder = sortEl ? Number(sortEl.value || 0) : 0;
            const active = activeEl ? String(activeEl.value) === '1' : true;
            const description = descEl ? String(descEl.value || '') : '';

            if (!id) throw new Error('ID requerido');
            if (!name) throw new Error('Nombre requerido');
            if (!currency) throw new Error('Moneda requerida');
            if (!Number.isFinite(price) || price < 0) throw new Error('Precio invalido');
            if (monthlyRequestLimit !== null && (!Number.isFinite(monthlyRequestLimit) || monthlyRequestLimit < 0)) {
              throw new Error('Limite invalido');
            }
            if (!Number.isFinite(sortOrder)) throw new Error('Orden invalido');

            const r = await getJson('/admin/plans', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id, name, currency, price, monthlyRequestLimit, sortOrder, active, description })
            });

            plans = r && r.result && Array.isArray(r.result.plans) ? r.result.plans : plans;
            // Refresh with counts
            const p2 = await getJson('/admin/plans');
            plans = p2 && p2.result && Array.isArray(p2.result.plans) ? p2.result.plans : plans;

            renderPlansEditor(plansEditor, plans);
            showToast('Plan creado', 'success');
            await loadUsers();
          } catch (err) {
            showToast(err && err.message ? err.message : 'Error', 'error');
          }
          return;
        }

        const id = save.getAttribute('data-plan-id') || '';
        if (!id) return;

        try {
          const nameEl = document.getElementById('planName-' + id);
          const curEl = document.getElementById('planCurrency-' + id);
          const priceEl = document.getElementById('planPrice-' + id);
          const limitEl = document.getElementById('planLimit-' + id);
          const descEl = document.getElementById('planDesc-' + id);
          const activeEl = document.getElementById('planActive-' + id);
          const sortEl = document.getElementById('planSort-' + id);

          const name = nameEl ? String(nameEl.value || '').trim() : '';
          const currency = curEl ? String(curEl.value || '').trim() : '';
          const price = priceEl ? Number(priceEl.value || 0) : 0;
          const monthlyRequestLimit = limitEl && String(limitEl.value || '').trim() !== ''
            ? Number(limitEl.value)
            : null;
          const description = descEl ? String(descEl.value || '') : '';
          const active = activeEl ? String(activeEl.value) === '1' : true;
          const sortOrder = sortEl ? Number(sortEl.value || 0) : 0;

          if (!name) throw new Error('Nombre requerido');
          if (!currency) throw new Error('Moneda requerida');
          if (!Number.isFinite(price) || price < 0) throw new Error('Precio invalido');
          if (monthlyRequestLimit !== null && (!Number.isFinite(monthlyRequestLimit) || monthlyRequestLimit < 0)) {
            throw new Error('Limite invalido');
          }

          const r = await getJson('/admin/plans/' + encodeURIComponent(id), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, currency, price, monthlyRequestLimit, description, active, sortOrder })
          });

          plans = r && r.result && Array.isArray(r.result.plans) ? r.result.plans : plans;
          // Refresh with counts
          const p2 = await getJson('/admin/plans');
          plans = p2 && p2.result && Array.isArray(p2.result.plans) ? p2.result.plans : plans;
          renderPlansEditor(plansEditor, plans);
          showToast('Plan actualizado', 'success');
          await loadUsers();
        } catch (err) {
          showToast(err && err.message ? err.message : 'Error', 'error');
        }
      });
    }

    loadUsers().catch((e) => {
      showToast(e && e.message ? e.message : 'Error', 'error');
    });
  });
})();
