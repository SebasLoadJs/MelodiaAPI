(function () {
  async function loadSettings() {
    const res = await fetch('/owner/settings', { credentials: 'same-origin' });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error((data && data.error) ? data.error : 'No se pudo cargar settings');
    const s = data && data.result && data.result.settings ? data.result.settings : null;
    if (!s) throw new Error('Settings vacios');
    return s;
  }

  async function saveSettings(settingsJson) {
    const res = await fetch('/owner/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settingsJson }),
      credentials: 'same-origin'
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error((data && data.error) ? data.error : 'No se pudo guardar');
    const s = data && data.result && data.result.settings ? data.result.settings : null;
    if (!s) throw new Error('Settings vacios');
    return s;
  }

  function isOwner(me) {
    return !!(me && me.role && String(me.role).toLowerCase() === 'owner');
  }

  function formatJson(raw) {
    const obj = JSON.parse(String(raw || ''));
    return JSON.stringify(obj, null, 2) + '\n';
  }

  function setMeta(el, text) {
    if (!el) return;
    el.textContent = String(text || '-');
  }

  function updateEditorKpis(nodes, raw, stateText) {
    const text = String(raw || '');
    const lines = text ? text.split(/\r?\n/).length : 0;
    const bytes = new Blob([text]).size;
    const kb = bytes / 1024;

    if (nodes.lines) nodes.lines.textContent = String(lines);
    if (nodes.size) nodes.size.textContent = kb >= 1 ? `${kb.toFixed(1)} KB` : `${bytes} B`;
    if (nodes.state && stateText) nodes.state.textContent = String(stateText);
  }

  window.MelodiaApp.ready.then(async () => {
    const gate = document.getElementById('settingsGate');
    const tools = document.getElementById('settingsTools');

    const ta = document.getElementById('settingsJson');
    const meta = document.getElementById('settingsMeta');
    const btnReload = document.getElementById('settingsReload');
    const btnFormat = document.getElementById('settingsFormat');
    const btnValidate = document.getElementById('settingsValidate');
    const btnSave = document.getElementById('settingsSave');
    const btnHardReload = document.getElementById('settingsHardReload');
    const kpiNodes = {
      lines: document.getElementById('settingsLinesKpi'),
      size: document.getElementById('settingsSizeKpi'),
      state: document.getElementById('settingsStateKpi')
    };

    let me = null;
    try {
      me = await window.MelodiaApp.whenMe();
    } catch {
      me = null;
    }

    if (!isOwner(me)) {
      if (gate) gate.style.display = 'block';
      if (tools) tools.style.display = 'none';
      return;
    }

    if (gate) gate.style.display = 'none';
    if (tools) tools.style.display = '';

    const refreshFromServer = async () => {
      const s = await loadSettings();
      if (ta) ta.value = JSON.stringify(s, null, 2) + '\n';
      setMeta(meta, 'Cargado: ' + new Date().toLocaleString());
      updateEditorKpis(kpiNodes, ta ? ta.value : '', 'Sin cambios');
    };

    try {
      await refreshFromServer();
    } catch (e) {
      window.MelodiaApp.showToast(e && e.message ? e.message : 'Error', 'error');
    }

    if (btnReload) {
      btnReload.addEventListener('click', async () => {
        try {
          await refreshFromServer();
          window.MelodiaApp.showToast('Settings recargados', 'success');
        } catch (e) {
          window.MelodiaApp.showToast(e && e.message ? e.message : 'Error', 'error');
        }
      });
    }

    if (btnFormat) {
      btnFormat.addEventListener('click', () => {
        try {
          if (!ta) return;
          ta.value = formatJson(ta.value);
          updateEditorKpis(kpiNodes, ta.value, 'Formateado');
          window.MelodiaApp.showToast('JSON formateado', 'success');
        } catch (e) {
          updateEditorKpis(kpiNodes, ta ? ta.value : '', 'Error JSON');
          window.MelodiaApp.showToast(e && e.message ? e.message : 'JSON invalido', 'error');
        }
      });
    }

    if (btnValidate) {
      btnValidate.addEventListener('click', () => {
        try {
          if (!ta) return;
          JSON.parse(String(ta.value || ''));
          updateEditorKpis(kpiNodes, ta.value, 'Valido');
          window.MelodiaApp.showToast('OK: JSON valido', 'success');
        } catch (e) {
          updateEditorKpis(kpiNodes, ta ? ta.value : '', 'Error JSON');
          window.MelodiaApp.showToast(e && e.message ? e.message : 'JSON invalido', 'error');
        }
      });
    }

    if (btnSave) {
      btnSave.addEventListener('click', async () => {
        try {
          if (!ta) return;
          const formatted = formatJson(ta.value);
          const saved = await saveSettings(formatted);
          ta.value = JSON.stringify(saved, null, 2) + '\n';
          setMeta(meta, 'Guardado: ' + new Date().toLocaleString());
          updateEditorKpis(kpiNodes, ta.value, 'Guardado');
          window.MelodiaApp.showToast('Settings guardados', 'success');
        } catch (e) {
          updateEditorKpis(kpiNodes, ta ? ta.value : '', 'Error al guardar');
          window.MelodiaApp.showToast(e && e.message ? e.message : 'Error', 'error');
        }
      });
    }

    if (ta) {
      ta.addEventListener('input', () => {
        updateEditorKpis(kpiNodes, ta.value, 'Editando');
      });
    }

    if (btnHardReload) {
      btnHardReload.addEventListener('click', () => {
        try {
          location.reload();
        } catch {
          // ignore
        }
      });
    }
  });
})();
