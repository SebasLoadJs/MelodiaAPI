(function () {
  function el(id) {
    return document.getElementById(id);
  }

  function escapeHtml(s) {
    return (window.MelodiaApp && window.MelodiaApp.escapeHtml)
      ? window.MelodiaApp.escapeHtml(s)
      : String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function showToast(msg, type) {
    if (window.MelodiaApp && window.MelodiaApp.showToast) return window.MelodiaApp.showToast(msg, type);
    try { console.log('[toast]', type || 'info', msg); } catch {}
  }

  function fmtTime(iso) {
    try {
      return new Date(iso).toLocaleString();
    } catch {
      return '';
    }
  }

  function activityPct(used) {
    try {
      if (window.MelodiaApp && typeof window.MelodiaApp.activityPct === 'function') {
        return window.MelodiaApp.activityPct(used);
      }
    } catch {}

    const u = Math.max(0, Number(used) || 0);
    if (!u) return 0;
    const k = 400;
    const p = 1 - Math.exp(-u / k);
    return Math.max(0, Math.min(1, Math.max(0.03, p)));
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

  function renderKeys(listEl, keys, billing) {
    if (!listEl) return;
    const arr = Array.isArray(keys) ? keys : [];
    if (!arr.length) {
      listEl.innerHTML = '<div class="notif-empty">No tienes API keys aun.</div>';
      return;
    }

    const plan = billing && billing.plan ? billing.plan : null;
    const limit = plan && typeof plan.monthlyRequestLimit === 'number' ? plan.monthlyRequestLimit : null;
    const hasLimit = typeof limit === 'number' && limit > 0;

    listEl.innerHTML = arr
      .map((k) => {
        const revoked = !!k.revokedAt;
        const label = k.label ? escapeHtml(k.label) : '<span style="color: var(--text-muted);">(sin label)</span>';
        const prefix = escapeHtml(k.prefix || '');
        const created = k.createdAt ? escapeHtml(fmtTime(k.createdAt)) : '-';
        const last = k.lastUsedAt ? escapeHtml(fmtTime(k.lastUsedAt)) : '<span style="color: var(--text-muted);">Nunca</span>';

        const monthUsed = typeof k.monthUsed === 'number' ? Number(k.monthUsed || 0) : 0;
        const pct = hasLimit
          ? (limit > 0 ? Math.min(100, Math.round((monthUsed / limit) * 100)) : 100)
          : Math.round(activityPct(monthUsed) * 100);

        const barBg = revoked
          ? 'linear-gradient(90deg, rgba(148,163,184,0.70), rgba(148,163,184,0.35))'
          : 'linear-gradient(90deg, var(--primary-color), var(--accent-color))';
        const status = revoked
          ? '<span class="badge-pill" style="background: rgba(220,38,38,0.12); border-color: rgba(220,38,38,0.25);">Revocada</span>'
          : '<span class="badge-pill" style="background: rgba(34,197,94,0.12); border-color: rgba(34,197,94,0.25);">Activa</span>';

        const actions = revoked
          ? ''
          : `
            <div class="owner-row" style="margin-top: 10px;">
              <div class="owner-col">
                <button class="btn btn-outline-secondary key-rotate" type="button" data-id="${escapeHtml(k.id)}"><i class="fas fa-rotate"></i> Rotar</button>
              </div>
              <div class="owner-col">
                <button class="btn btn-outline-danger key-revoke" type="button" data-id="${escapeHtml(k.id)}"><i class="fas fa-ban"></i> Revocar</button>
              </div>
            </div>
          `;

        return `
          <article class="owner-card key-card" data-key-id="${escapeHtml(k.id)}" style="padding: 14px; margin-bottom: 12px;">
            <div style="display:flex; align-items:flex-start; justify-content:space-between; gap: 12px; flex-wrap: wrap;">
              <div>
                <div style="font-weight: 900;">${label}</div>
                <div class="small" style="color: var(--text-muted); margin-top: 4px;">Prefix: <code>${prefix}</code></div>
              </div>
              <div>${status}</div>
            </div>
            <div class="small" style="color: var(--text-muted); margin-top: 10px; display:flex; gap: 14px; flex-wrap: wrap;">
              <span>Creada: <strong style="color: var(--text-color);">${created}</strong></span>
              <span>Ultimo uso: <strong style="color: var(--text-color);">${last}</strong></span>
            </div>

            <div class="small" style="color: var(--text-muted); margin-top: 10px;">
              Uso este mes: <strong class="key-month-used" data-key-used="${escapeHtml(k.id)}" style="color: var(--text-color);">${monthUsed}</strong>${hasLimit ? ` <span style="color: var(--text-muted);">/ ${limit}</span>` : ' <span style="color: var(--text-muted);">(sin limite)</span>'}
            </div>
            <div class="progress key-usage-progress" style="height: 8px; border-radius: 999px; overflow: hidden; margin-top: 8px;">
              <div class="progress-bar key-usage-bar" data-key-bar="${escapeHtml(k.id)}" role="progressbar" style="width: ${pct}%; background: ${barBg};"></div>
            </div>
            ${actions}
          </article>
        `;
      })
      .join('');
  }

  function renderPlan(planSummaryEl, planHintEl, barEl, billing) {
    if (!planSummaryEl || !planHintEl || !barEl) return;

    const plan = billing && billing.plan ? billing.plan : null;
    const usage = billing && billing.usage ? billing.usage : null;
    const name = plan && plan.name ? String(plan.name) : 'Free';
    const pid = plan && plan.id ? String(plan.id) : 'free';
    const limit = plan && typeof plan.monthlyRequestLimit === 'number' ? plan.monthlyRequestLimit : null;
    const used = usage && typeof usage.count === 'number' ? usage.count : 0;
    const monthStart = usage && usage.monthStart ? usage.monthStart : null;

    planSummaryEl.innerHTML = `Plan: <strong>${escapeHtml(name)}</strong> <span style="color: var(--text-muted);">(${escapeHtml(pid)})</span>`;

    if (typeof limit === 'number' && limit > 0) {
      const pct = Math.min(100, Math.round((used / limit) * 100));
      barEl.style.width = pct + '%';
      planHintEl.textContent = `Uso: ${used}/${limit} (mes: ${monthStart || '-'})`;
    } else {
      barEl.style.width = Math.round(activityPct(used) * 100) + '%';
      planHintEl.textContent = `Uso: ${used} (sin limite) (mes: ${monthStart || '-'})`;
    }
  }

  function formatPrice(plan) {
    const priceCents = plan && typeof plan.priceCents === 'number' ? plan.priceCents : 0;
    const cur = plan && plan.currency ? String(plan.currency) : 'USD';
    if (!priceCents) return 'Gratis';
    return `${cur} ${(priceCents / 100).toFixed(2)}`;
  }

  function updateAccountKpis(nodes, billing, keys) {
    const plan = billing && billing.plan ? billing.plan : null;
    const usage = billing && billing.usage ? billing.usage : null;
    const limit = plan && typeof plan.monthlyRequestLimit === 'number' ? plan.monthlyRequestLimit : null;
    const used = usage && typeof usage.count === 'number' ? usage.count : 0;
    const period = usage && usage.monthStart ? String(usage.monthStart) : '-';
    const list = Array.isArray(keys) ? keys : [];
    const activeKeys = list.filter((k) => !(k && k.revokedAt)).length;

    if (nodes.plan) nodes.plan.textContent = plan && plan.name ? String(plan.name) : 'Free';
    if (nodes.usage) nodes.usage.textContent = typeof limit === 'number' && limit > 0 ? `${used}/${limit}` : String(used);
    if (nodes.keys) nodes.keys.textContent = `${activeKeys}/${list.length}`;
    if (nodes.period) nodes.period.textContent = period;
  }

  function renderPlans(listEl, plans, currentPlanId) {
    if (!listEl) return;
    const arr = Array.isArray(plans) ? plans : [];
    if (!arr.length) {
      listEl.innerHTML = '<div class="notif-empty">No hay planes disponibles.</div>';
      return;
    }

    listEl.innerHTML = arr
      .map((p) => {
        const id = escapeHtml(p.id);
        const name = escapeHtml(p.name);
        const desc = p.description ? escapeHtml(p.description) : '';
        const price = escapeHtml(formatPrice(p));
        const limit = (p && typeof p.monthlyRequestLimit === 'number') ? `${p.monthlyRequestLimit} req/mo` : 'sin limite';
        const isCurrent = String(currentPlanId || 'free') === String(p.id);

        const badgeStyle = isCurrent
          ? 'background: rgba(34,197,94,0.12); border-color: rgba(34,197,94,0.25);'
          : 'background: rgba(56,189,248,0.14); border-color: rgba(56,189,248,0.25);';

        const btnText = isCurrent ? 'Plan actual' : 'Solicitar';
        const btnClass = isCurrent ? 'btn btn-outline-secondary' : 'btn btn-primary';
        const disabledAttr = isCurrent ? 'disabled' : '';

        return `
          <article class="owner-card" style="padding: 14px; margin-bottom: 12px;">
            <div style="display:flex; align-items:flex-start; justify-content:space-between; gap: 12px; flex-wrap: wrap;">
              <div>
                <div style="font-weight: 950;">${name}</div>
                <div class="small" style="color: var(--text-muted); margin-top: 2px;">ID: <code>${id}</code></div>
              </div>
              <div>
                <span class="badge-pill" style="${badgeStyle}">${price}</span>
              </div>
            </div>
            ${desc ? `<div class="small" style="color: var(--text-muted); margin-top: 8px;">${desc}</div>` : ''}
            <div class="small" style="color: var(--text-muted); margin-top: 10px; display:flex; gap: 14px; flex-wrap: wrap;">
              <span>Limite: <strong style="color: var(--text-color);">${escapeHtml(limit)}</strong></span>
            </div>

            <div class="owner-row" style="margin-top: 10px;">
              <div class="owner-col">
                <button class="${btnClass} plan-request" type="button" data-plan-id="${id}" ${disabledAttr}><i class="fas fa-paper-plane"></i> ${escapeHtml(btnText)}</button>
              </div>
              <div class="owner-col">
                <button class="btn btn-outline-secondary plan-copy" type="button" data-plan-id="${id}"><i class="fas fa-copy"></i> Copiar mensaje</button>
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function buildManualPurchaseMessage({ me, plan, baseUrl }) {
    const email = me && me.email ? String(me.email) : '';
    const uid = me && me.uid ? String(me.uid) : '';
    const pName = plan && plan.name ? String(plan.name) : (plan && plan.id ? String(plan.id) : 'plan');
    const price = formatPrice(plan);
    const lim = (plan && typeof plan.monthlyRequestLimit === 'number') ? `${plan.monthlyRequestLimit} req/mo` : 'sin limite';

    const lines = [];
    lines.push('Hola! Quiero comprar un plan.');
    lines.push('');
    lines.push(`Plan: ${pName}`);
    lines.push(`Precio: ${price}`);
    lines.push(`Limite: ${lim}`);
    if (baseUrl) lines.push(`Sitio: ${baseUrl}`);
    if (email) lines.push(`Mi email: ${email}`);
    if (uid) lines.push(`Mi userId: ${uid}`);
    lines.push('');
    lines.push('Me pasas los datos para transferencia? Gracias.');
    return lines.join('\n');
  }

  function getContactFromSettings(settings) {
    const def = { label: 'Escribirme', url: 'mailto:melodiaapi@proton.me' };
    const b = settings && settings.billing && typeof settings.billing === 'object' ? settings.billing : null;
    if (b && typeof b.contactUrl === 'string' && b.contactUrl.trim()) {
      return { label: String(b.contactLabel || def.label), url: String(b.contactUrl).trim() };
    }

    // Try links array
    const links = settings && Array.isArray(settings.links) ? settings.links : [];
    const hit = links.find((x) => x && typeof x === 'object' && String(x.name || '').toLowerCase().includes('contact'))
      || links.find((x) => x && typeof x === 'object' && String(x.name || '').toLowerCase().includes('owner'));
    if (hit && hit.url) {
      return { label: String(hit.name || def.label), url: String(hit.url) };
    }

    return def;
  }

  window.MelodiaApp.ready.then(async () => {
    const readOnlyBox = el('accountReadOnly');
    const grid = el('accountGrid');

    const planSummary = el('planSummary');
    const planHint = el('planHint');
    const usageBar = el('usageBar');
    const btnRefresh = el('billingRefresh');

    const plansList = el('plansList');
    const btnCopyPlanMsg = el('copyPlanMsg');
    const contactBtn = el('contactBtn');
    const contactMeta = el('contactMeta');

    const keysList = el('keysList');
    const kpiNodes = {
      plan: el('accPlanKpi'),
      usage: el('accUsageKpi'),
      keys: el('accKeysKpi'),
      period: el('accPeriodKpi')
    };
    const inLabel = el('newKeyLabel');
    const inLen = el('newKeyLength');
    const inCustom = el('newCustomKey');
    const btnCreate = el('createKeyBtn');
    const inRevokeValue = el('revokeKeyValue');
    const btnRevokeByKey = el('revokeKeyBtn');
    const newBox = el('newKeyBox');
    const newVal = el('newKeyValue');
    const btnCopy = el('copyNewKey');

    let me = null;
    try {
      me = await window.MelodiaApp.whenMe();
    } catch {
      me = null;
    }

    const isReadOnly = !!(me && me.readOnly);
    const role = me && me.role ? String(me.role).toLowerCase() : '';
    const canManageKeys = !!(me && (
      typeof me.canManageApiKeys === 'boolean'
        ? me.canManageApiKeys
        : (!isReadOnly || role === 'owner')
    ));
    if (!canManageKeys) {
      if (readOnlyBox) readOnlyBox.style.display = 'block';
    }

    async function refreshBilling() {
      const data = await getJson('/me/billing');
      const result = data && data.result ? data.result : null;
      renderPlan(planSummary, planHint, usageBar, result);
      updateAccountKpis(kpiNodes, result, lastKeys);
      return result;
    }

    async function refreshKeys() {
      if (!canManageKeys) {
        // Hide only key-management UI for internal accounts.
        try {
          const keyBtn = document.getElementById('createKeyBtn');
          if (keyBtn) {
            const card = keyBtn.closest('.owner-card');
            if (card) card.style.display = 'none';
          }
          const keys = document.getElementById('keysList');
          if (keys) {
            const card = keys.closest('.owner-card');
            if (card) card.style.display = 'none';
          }
        } catch {
          // ignore
        }
        return;
      }

      const data = await getJson('/me/api-keys');
      const keys = data && data.result ? data.result.keys : [];
      lastKeys = Array.isArray(keys) ? keys : [];
      renderKeys(keysList, lastKeys, billingInfo);
      updateAccountKpis(kpiNodes, billingInfo, lastKeys);
    }

    let billingInfo = null;
    let lastKeys = [];
    let plans = [];
    let settings = null;
    try {
      settings = await window.MelodiaApp.whenSettings();
    } catch {
      settings = null;
    }

    try {
      billingInfo = await refreshBilling();
    } catch (e) {
      showToast(e && e.message ? e.message : 'No se pudo cargar billing', 'error');
    }

    // Live updates (Socket.IO pushes from server)
    try {
      if (window.MelodiaApp && typeof window.MelodiaApp.on === 'function') {
        window.MelodiaApp.on('billing:update', (b) => {
          try {
            billingInfo = b;
            renderPlan(planSummary, planHint, usageBar, b);
            if (lastKeys && lastKeys.length) {
              renderKeys(keysList, lastKeys, billingInfo);
            }
            updateAccountKpis(kpiNodes, billingInfo, lastKeys);
          } catch {
            // ignore
          }
        });

        window.MelodiaApp.on('apikey:usage', (u) => {
          try {
            if (!u || !u.apiKeyId) return;
            const id = String(u.apiKeyId);
            const count = Number(u.count);
            if (!Number.isFinite(count) || count < 0) return;

            const usedEl = document.querySelector(`[data-key-used="${id}"]`);
            if (usedEl) usedEl.textContent = String(count);

            const barEl = document.querySelector(`[data-key-bar="${id}"]`);
            if (barEl) {
              const plan = billingInfo && billingInfo.plan ? billingInfo.plan : null;
              const limit = plan && typeof plan.monthlyRequestLimit === 'number' ? plan.monthlyRequestLimit : null;
              const hasLimit = typeof limit === 'number' && limit > 0;
              const pct = hasLimit ? Math.min(100, Math.round((count / limit) * 100)) : Math.round(activityPct(count) * 100);
              barEl.style.width = pct + '%';
              barEl.classList.remove('usage-bump');
              void barEl.offsetWidth;
              barEl.classList.add('usage-bump');
              setTimeout(() => {
                try { barEl.classList.remove('usage-bump'); } catch {}
              }, 900);
            }

            // Keep cached list in sync
            if (Array.isArray(lastKeys)) {
              const hit = lastKeys.find((k) => k && String(k.id) === id);
              if (hit) hit.monthUsed = count;
            }
            updateAccountKpis(kpiNodes, billingInfo, lastKeys);
          } catch {
            // ignore
          }
        });
      }
    } catch {
      // ignore
    }

    try {
      const p = await getJson('/billing/plans');
      plans = p && p.result && Array.isArray(p.result.plans) ? p.result.plans : [];
    } catch (e) {
      plans = [];
      showToast(e && e.message ? e.message : 'No se pudieron cargar planes', 'error');
    }

    try {
      const currentPlanId = billingInfo && billingInfo.plan && billingInfo.plan.id ? billingInfo.plan.id : 'free';
      renderPlans(plansList, plans, currentPlanId);
    } catch {
      // ignore
    }

    const contact = getContactFromSettings(settings);
    if (contactBtn) {
      contactBtn.textContent = String(contact.label || 'Escribirme');
      contactBtn.href = String(contact.url || 'mailto:melodiaapi@proton.me');
    }

    try {
      await refreshKeys();
    } catch (e) {
      showToast(e && e.message ? e.message : 'No se pudo cargar keys', 'error');
    }

    if (btnRefresh) {
      btnRefresh.addEventListener('click', async () => {
        try {
          billingInfo = await refreshBilling();
          showToast('Actualizado', 'success');

          const p = await getJson('/billing/plans');
          plans = p && p.result && Array.isArray(p.result.plans) ? p.result.plans : [];
          const currentPlanId = billingInfo && billingInfo.plan && billingInfo.plan.id ? billingInfo.plan.id : 'free';
          renderPlans(plansList, plans, currentPlanId);
        } catch (e) {
          showToast(e && e.message ? e.message : 'Error', 'error');
        }
      });
    }

    let selectedPlanId = 'pro';
    function selectedPlan() {
      const id = String(selectedPlanId || 'pro');
      const p = Array.isArray(plans) ? plans.find((x) => x && String(x.id) === id) : null;
      return p || (Array.isArray(plans) ? plans.find((x) => x && String(x.id) === 'pro') : null) || null;
    }

    async function copyMessageForPlan(planId) {
      selectedPlanId = String(planId || selectedPlanId || 'pro');
      const p = selectedPlan();
      const msg = buildManualPurchaseMessage({ me, plan: p, baseUrl: location.origin });
      await navigator.clipboard.writeText(msg);
      if (contactMeta) {
        contactMeta.textContent = `Mensaje listo para ${p && p.name ? p.name : (p && p.id ? p.id : 'plan')}.`;
      }
      return msg;
    }

    if (btnCopyPlanMsg) {
      btnCopyPlanMsg.addEventListener('click', async () => {
        try {
          await copyMessageForPlan(selectedPlanId);
          showToast('Mensaje copiado', 'success');
        } catch {
          showToast('No se pudo copiar', 'error');
        }
      });
    }

    if (plansList) {
      plansList.addEventListener('click', async (e) => {
        const reqBtn = e.target.closest('.plan-request');
        const copyBtn = e.target.closest('.plan-copy');
        if (!reqBtn && !copyBtn) return;

        const planId = (reqBtn || copyBtn).getAttribute('data-plan-id') || '';
        if (!planId) return;

        try {
          await copyMessageForPlan(planId);
          showToast('Mensaje copiado', 'success');
        } catch {
          // ignore
        }

        if (reqBtn) {
          try {
            const url = String(contact && contact.url ? contact.url : '');
            if (url.startsWith('mailto:')) {
              const p = selectedPlan();
              const subject = encodeURIComponent(`Compra de plan ${p && p.name ? p.name : planId}`);
              const body = encodeURIComponent(buildManualPurchaseMessage({ me, plan: p, baseUrl: location.origin }));
              location.href = url.includes('?') ? `${url}&subject=${subject}&body=${body}` : `${url}?subject=${subject}&body=${body}`;
            } else {
              window.open(url || 'mailto:melodiaapi@proton.me', '_blank');
            }
          } catch {
            // ignore
          }
        }
      });
    }

    if (btnCreate) {
      btnCreate.addEventListener('click', async () => {
        try {
          const label = inLabel ? String(inLabel.value || '').trim() : '';
          const customKey = inCustom ? String(inCustom.value || '').trim() : '';
          const lengthRaw = inLen ? String(inLen.value || '').trim() : '';
          const length = lengthRaw ? Number(lengthRaw) : null;

          const data = await getJson('/me/api-keys', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              label: label || null,
              customKey: customKey || null,
              length: customKey ? null : (Number.isFinite(length) ? length : null)
            })
          });
          const r = data && data.result ? data.result : null;
          if (!r || !r.apiKey) throw new Error('No se pudo crear');

          if (newVal) newVal.value = String(r.apiKey);
          if (newBox) newBox.classList.remove('d-none');
          if (inLabel) inLabel.value = '';
          if (inCustom) inCustom.value = '';

          await refreshKeys();
          showToast('API key creada', 'success');
        } catch (e) {
          showToast(e && e.message ? e.message : 'Error', 'error');
        }
      });
    }

    if (btnCopy) {
      btnCopy.addEventListener('click', async () => {
        try {
          const v = newVal ? String(newVal.value || '') : '';
          if (!v) throw new Error('Nada para copiar');
          await navigator.clipboard.writeText(v);
          showToast('Copiado', 'success');
        } catch {
          showToast('No se pudo copiar', 'error');
        }
      });
    }

    if (btnRevokeByKey) {
      btnRevokeByKey.addEventListener('click', async () => {
        try {
          const v = inRevokeValue ? String(inRevokeValue.value || '').trim() : '';
          if (!v) throw new Error('Pega una API key');
          const ok = window.confirm('Revocar esta API key? Dejara de funcionar al instante.');
          if (!ok) return;

          await getJson('/me/api-keys/revoke-by-key', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ apiKey: v })
          });

          if (inRevokeValue) inRevokeValue.value = '';
          await refreshKeys();
          showToast('Key revocada', 'success');
        } catch (e) {
          showToast(e && e.message ? e.message : 'Error', 'error');
        }
      });
    }

    if (keysList) {
      keysList.addEventListener('click', async (e) => {
        const revokeBtn = e.target.closest('.key-revoke');
        const rotateBtn = e.target.closest('.key-rotate');

        try {
          if (revokeBtn) {
            const id = revokeBtn.getAttribute('data-id');
            const ok = window.confirm('Revocar esta API key? Dejara de funcionar al instante.');
            if (!ok) return;

            await getJson('/me/api-keys/' + encodeURIComponent(id) + '/revoke', { method: 'POST' });
            await refreshKeys();
            showToast('Key revocada', 'success');
          }

          if (rotateBtn) {
            const id = rotateBtn.getAttribute('data-id');
            const raw = window.prompt('Nueva API key (deja vacio para random):', '');
            if (raw === null) return;
            const customKey = String(raw || '').trim();

            const data = await getJson('/me/api-keys/' + encodeURIComponent(id) + '/rotate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(customKey ? { customKey } : {})
            });
            const r = data && data.result ? data.result : null;
            if (!r || !r.apiKey) throw new Error('No se pudo rotar');

            if (newVal) newVal.value = String(r.apiKey);
            if (newBox) newBox.classList.remove('d-none');
            await refreshKeys();
            showToast('Key rotada', 'success');
          }
        } catch (err) {
          showToast(err && err.message ? err.message : 'Error', 'error');
        }
      });
    }
  });
})();
