(function () {
  async function loadTargets() {
    const res = await fetch('/monitor/targets');
    if (res.status === 401) throw new Error('Unauthorized');
    if (!res.ok) throw new Error('No se pudo cargar targets');
    const data = await res.json().catch(() => null);
    const list = data && data.result && data.result.targets ? data.result.targets : [];
    return Array.isArray(list) ? list : [];
  }

  async function saveTargets(targets) {
    const res = await fetch('/monitor/targets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targets }),
      credentials: 'same-origin'
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error((data && data.error) ? data.error : 'No se pudo guardar');
    return data && data.result && data.result.targets ? data.result.targets : [];
  }

  async function sendBroadcast(payload) {
    const res = await fetch('/owner/broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      credentials: 'same-origin'
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error((data && data.error) ? data.error : 'No se pudo enviar');
    return data && data.result ? data.result : null;
  }

  async function loadPlans() {
    const res = await fetch('/billing/plans', { credentials: 'same-origin' });
    if (res.status === 401) throw new Error('Unauthorized');
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error((data && data.error) ? data.error : 'No se pudo cargar planes');
    const plans = data && data.result && data.result.plans ? data.result.plans : [];
    return Array.isArray(plans) ? plans : [];
  }

  async function setUserPlan(payload) {
    const res = await fetch('/owner/billing/set-plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      credentials: 'same-origin'
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error((data && data.error) ? data.error : 'No se pudo guardar');
    return data && data.result ? data.result : null;
  }

  function isOwner(me) {
    return !!(me && me.role && String(me.role).toLowerCase() === 'owner');
  }


  function escapeHtml(s) {
    return (window.MelodiaApp && window.MelodiaApp.escapeHtml)
      ? window.MelodiaApp.escapeHtml(s)
      : String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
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
    if (!res.ok) throw new Error((data && data.error) ? data.error : ('HTTP ' + res.status));
    return data;
  }

  function renderOwnerKeys(listEl, keys) {
    if (!listEl) return;
    const arr = Array.isArray(keys) ? keys : [];
    if (!arr.length) {
      listEl.innerHTML = '<div class="notif-empty">No tienes API keys aun.</div>';
      return;
    }

    listEl.innerHTML = arr.map((k) => {
      const revoked = !!k.revokedAt;
      const label = k.label ? escapeHtml(k.label) : '<span style="color: var(--text-muted);">(sin label)</span>';
      const prefix = escapeHtml(k.prefix || '');
      const created = k.createdAt ? escapeHtml(fmtTime(k.createdAt)) : '-';
      const last = k.lastUsedAt ? escapeHtml(fmtTime(k.lastUsedAt)) : '<span style="color: var(--text-muted);">Nunca</span>';

      const monthUsed = typeof k.monthUsed === 'number' ? Number(k.monthUsed || 0) : 0;
       const pct = Math.round(activityPct(monthUsed) * 100);
      const barBg = revoked
        ? 'linear-gradient(90deg, rgba(148,163,184,0.70), rgba(148,163,184,0.35))'
        : 'linear-gradient(90deg, var(--primary-color), var(--accent-color))';
      const status = revoked
        ? '<span class="badge-pill" style="background: rgba(220,38,38,0.12); border-color: rgba(220,38,38,0.25);">Revocada</span>'
        : '<span class="badge-pill" style="background: rgba(34,197,94,0.12); border-color: rgba(34,197,94,0.25);">Activa</span>';
      const actions = revoked ? '' : `
        <div class="owner-row" style="margin-top: 10px;">
          <div class="owner-col">
            <button class="btn btn-outline-secondary owner-key-rotate" type="button" data-id="${escapeHtml(k.id)}"><i class="fas fa-rotate"></i> Rotar</button>
          </div>
          <div class="owner-col">
            <button class="btn btn-outline-danger owner-key-revoke" type="button" data-id="${escapeHtml(k.id)}"><i class="fas fa-ban"></i> Revocar</button>
          </div>
        </div>`;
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
            Uso este mes: <strong class="key-month-used" data-key-used="${escapeHtml(k.id)}" style="color: var(--text-color);">${monthUsed}</strong>
            <span style="color: var(--text-muted);">(sin limite)</span>
          </div>
          <div class="progress key-usage-progress" style="height: 8px; border-radius: 999px; overflow: hidden; margin-top: 8px;">
            <div class="progress-bar key-usage-bar" data-key-bar="${escapeHtml(k.id)}" role="progressbar" style="width: ${pct}%; background: ${barBg};"></div>
          </div>
          ${actions}
        </article>`;
    }).join('');
  }

  async function refreshOwnerKeys(listEl) {
    const data = await getJson('/me/api-keys');
    const keys = data && data.result ? data.result.keys : [];
    renderOwnerKeys(listEl, keys);
    return Array.isArray(keys) ? keys : [];
  }

  function setText(el, text) {
    if (!el) return;
    el.textContent = String(text || '-');
  }

  window.MelodiaApp.ready.then(async () => {
    const gate = document.getElementById('ownerGate');
    const tools = document.getElementById('ownerTools');
    if (!gate || !tools) return;

    let me = null;
    try {
      me = await window.MelodiaApp.whenMe();
    } catch {
      me = null;
    }

    if (!isOwner(me)) {
      gate.style.display = 'block';
      tools.style.display = 'none';
      return;
    }

    gate.style.display = 'none';
    tools.style.display = '';

    const inTitle = document.getElementById('broadcastTitle');
    const inBody = document.getElementById('broadcastBody');
    const inType = document.getElementById('broadcastType');
    const inAudience = document.getElementById('broadcastAudience');
    const inHref = document.getElementById('broadcastHref');
    const btnSend = document.getElementById('broadcastSend');

    const taTargets = document.getElementById('monitorTargets');
    const btnSaveTargets = document.getElementById('monitorSave');

    const inBillEmail = document.getElementById('billingEmail');
    const inBillPlan = document.getElementById('billingPlan');
    const inBillEnd = document.getElementById('billingPeriodEnd');
    const btnBillSave = document.getElementById('billingSetPlan');

    const ownerKeysList = document.getElementById('ownerKeysList');
    const ownerKeyLabel = document.getElementById('ownerKeyLabel');
    const ownerKeyLength = document.getElementById('ownerKeyLength');
    const ownerCustomKey = document.getElementById('ownerCustomKey');
    const ownerCreateKeyBtn = document.getElementById('ownerCreateKeyBtn');
    const ownerNewKeyBox = document.getElementById('ownerNewKeyBox');
    const ownerNewKeyValue = document.getElementById('ownerNewKeyValue');
    const ownerCopyNewKey = document.getElementById('ownerCopyNewKey');
    const ownerRevokeKeyValue = document.getElementById('ownerRevokeKeyValue');
    const ownerRevokeKeyBtn = document.getElementById('ownerRevokeKeyBtn');
    const kpiTargets = document.getElementById('ownerTargetsKpi');
    const kpiPlans = document.getElementById('ownerPlansKpi');
    const kpiKeys = document.getElementById('ownerKeysKpi');
    const kpiAction = document.getElementById('ownerLastActionKpi');

    const markAction = (label) => {
      setText(kpiAction, `${label} · ${new Date().toLocaleTimeString()}`);
    };

    try {
      const list = await loadTargets();
      if (taTargets) taTargets.value = list.join('\n');
      setText(kpiTargets, String(list.length));
    } catch {
      // ignore
    }

    if (btnSaveTargets) {
      btnSaveTargets.addEventListener('click', async () => {
        try {
          const raw = taTargets ? taTargets.value : '';
          const targets = String(raw)
            .split(/\r?\n/)
            .map((s) => s.trim())
            .filter(Boolean);
          const saved = await saveTargets(targets);
          if (taTargets) taTargets.value = Array.isArray(saved) ? saved.join('\n') : '';
          setText(kpiTargets, String(Array.isArray(saved) ? saved.length : 0));
          markAction('Targets guardados');
          window.MelodiaApp.showToast('Targets guardados', 'success');
        } catch (e) {
          window.MelodiaApp.showToast(e && e.message ? e.message : 'Error', 'error');
        }
      });
    }

    if (btnSend) {
      btnSend.addEventListener('click', async () => {
        try {
          const payload = {
            type: inType ? inType.value : 'info',
            title: inTitle ? inTitle.value : '',
            body: inBody ? inBody.value : '',
            href: inHref ? inHref.value : null,
            audience: inAudience ? inAudience.value : 'global'
          };
          await sendBroadcast(payload);
          markAction('Broadcast enviado');
          window.MelodiaApp.showToast('Broadcast enviado', 'success');
          if (inTitle) inTitle.value = '';
          if (inBody) inBody.value = '';
          if (inHref) inHref.value = '';
        } catch (e) {
          window.MelodiaApp.showToast(e && e.message ? e.message : 'Error', 'error');
        }
      });
    }

    // Billing controls
    try {
      const plans = await loadPlans();
      if (inBillPlan) {
        const active = plans.filter((p) => !p || p.active !== false).length;
        const archived = Math.max(0, plans.length - active);
        setText(kpiPlans, `${active}${archived ? ` / ${archived}` : ''}`);
        inBillPlan.innerHTML = plans
          .map((p) => {
            const price = (p && typeof p.priceCents === 'number') ? p.priceCents : 0;
            const cur = p && p.currency ? String(p.currency) : 'USD';
            const lim = (p && typeof p.monthlyRequestLimit === 'number') ? ` / ${p.monthlyRequestLimit} req/mo` : ' / sin limite';
            const label = `${p.id} - ${p.name} (${cur} ${price / 100}${lim})`;
            return `<option value="${String(p.id)}">${window.MelodiaApp.escapeHtml(label)}</option>`;
          })
          .join('');
      }
    } catch {
      // ignore
    }

    try {
      const keys = await refreshOwnerKeys(ownerKeysList);
      const active = keys.filter((k) => !(k && k.revokedAt)).length;
      setText(kpiKeys, `${active}/${keys.length}`);
    } catch (e) {
      window.MelodiaApp.showToast(e && e.message ? e.message : 'No se pudieron cargar las API keys', 'error');
    }

    // Live per-key usage updates
    try {
      if (window.MelodiaApp && typeof window.MelodiaApp.on === 'function') {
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
              const pct = Math.round(activityPct(count) * 100);
              barEl.style.width = pct + '%';
              barEl.classList.remove('usage-bump');
              void barEl.offsetWidth;
              barEl.classList.add('usage-bump');
              setTimeout(() => {
                try { barEl.classList.remove('usage-bump'); } catch {}
              }, 900);
            }
          } catch {
            // ignore
          }
        });
      }
    } catch {
      // ignore
    }

    if (ownerCreateKeyBtn) {
      ownerCreateKeyBtn.addEventListener('click', async () => {
        try {
          const label = ownerKeyLabel ? String(ownerKeyLabel.value || '').trim() : '';
          const customKey = ownerCustomKey ? String(ownerCustomKey.value || '').trim() : '';
          const lengthRaw = ownerKeyLength ? String(ownerKeyLength.value || '').trim() : '';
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

          if (ownerNewKeyValue) ownerNewKeyValue.value = String(r.apiKey);
          if (ownerNewKeyBox) ownerNewKeyBox.classList.remove('d-none');
          if (ownerKeyLabel) ownerKeyLabel.value = '';
          if (ownerCustomKey) ownerCustomKey.value = '';

          const arr = await refreshOwnerKeys(ownerKeysList);
          const active = arr.filter((k) => !(k && k.revokedAt)).length;
          setText(kpiKeys, `${active}/${arr.length}`);
          markAction('API key creada');
          window.MelodiaApp.showToast('API key creada', 'success');
        } catch (e) {
          window.MelodiaApp.showToast(e && e.message ? e.message : 'Error', 'error');
        }
      });
    }

    if (ownerCopyNewKey) {
      ownerCopyNewKey.addEventListener('click', async () => {
        try {
          const v = ownerNewKeyValue ? String(ownerNewKeyValue.value || '') : '';
          if (!v) throw new Error('Nada para copiar');
          await navigator.clipboard.writeText(v);
          window.MelodiaApp.showToast('Copiado', 'success');
        } catch {
          window.MelodiaApp.showToast('No se pudo copiar', 'error');
        }
      });
    }

    if (ownerRevokeKeyBtn) {
      ownerRevokeKeyBtn.addEventListener('click', async () => {
        try {
          const v = ownerRevokeKeyValue ? String(ownerRevokeKeyValue.value || '').trim() : '';
          if (!v) throw new Error('Pega una API key');
          const ok = window.confirm('Revocar esta API key? Dejara de funcionar al instante.');
          if (!ok) return;

          await getJson('/me/api-keys/revoke-by-key', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ apiKey: v })
          });

          if (ownerRevokeKeyValue) ownerRevokeKeyValue.value = '';
          const arr = await refreshOwnerKeys(ownerKeysList);
          const active = arr.filter((k) => !(k && k.revokedAt)).length;
          setText(kpiKeys, `${active}/${arr.length}`);
          markAction('Key revocada');
          window.MelodiaApp.showToast('Key revocada', 'success');
        } catch (e) {
          window.MelodiaApp.showToast(e && e.message ? e.message : 'Error', 'error');
        }
      });
    }

    if (ownerKeysList) {
      ownerKeysList.addEventListener('click', async (e) => {
        const revokeBtn = e.target.closest('.owner-key-revoke');
        const rotateBtn = e.target.closest('.owner-key-rotate');
        try {
          if (revokeBtn) {
            const id = revokeBtn.getAttribute('data-id');
            const ok = window.confirm('Revocar esta API key? Dejara de funcionar al instante.');
            if (!ok) return;
            await getJson('/me/api-keys/' + encodeURIComponent(id) + '/revoke', { method: 'POST' });
            const arr = await refreshOwnerKeys(ownerKeysList);
            const active = arr.filter((k) => !(k && k.revokedAt)).length;
            setText(kpiKeys, `${active}/${arr.length}`);
            markAction('Key revocada');
            window.MelodiaApp.showToast('Key revocada', 'success');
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
            if (ownerNewKeyValue) ownerNewKeyValue.value = String(r.apiKey);
            if (ownerNewKeyBox) ownerNewKeyBox.classList.remove('d-none');
            const arr = await refreshOwnerKeys(ownerKeysList);
            const active = arr.filter((k) => !(k && k.revokedAt)).length;
            setText(kpiKeys, `${active}/${arr.length}`);
            markAction('Key rotada');
            window.MelodiaApp.showToast('Key rotada', 'success');
          }
        } catch (err) {
          window.MelodiaApp.showToast(err && err.message ? err.message : 'Error', 'error');
        }
      });
    }

    if (btnBillSave) {
      btnBillSave.addEventListener('click', async () => {
        try {
          const email = inBillEmail ? String(inBillEmail.value || '').trim() : '';
          const planId = inBillPlan ? String(inBillPlan.value || '').trim() : '';
          const endRaw = inBillEnd ? String(inBillEnd.value || '').trim() : '';
          if (!email) throw new Error('Email requerido');
          if (!planId) throw new Error('Plan requerido');

          let periodEnd = null;
          if (endRaw) {
            const d = new Date(endRaw);
            if (Number.isNaN(d.getTime())) throw new Error('Fecha invalida');
            periodEnd = d.toISOString();
          }

          await setUserPlan({ email, planId, periodEnd });
          markAction('Plan actualizado');
          window.MelodiaApp.showToast('Plan actualizado', 'success');
        } catch (e) {
          window.MelodiaApp.showToast(e && e.message ? e.message : 'Error', 'error');
        }
      });
    }
  });
})();
