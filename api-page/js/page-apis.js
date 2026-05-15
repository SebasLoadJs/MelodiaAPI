(function () {
  function escapeHtml(s) {
    return window.MelodiaApp.escapeHtml(s);
  }

  function observeInView() {
    if (!('IntersectionObserver' in window)) {
      document
        .querySelectorAll('.api-item, .category-section')
        .forEach((el) => el.classList.add('in-view'));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('in-view');
          observer.unobserve(entry.target);
        });
      },
      { threshold: 0.12 }
    );

    document
      .querySelectorAll('.api-item:not(.in-view), .category-section:not(.in-view)')
      .forEach((el) => observer.observe(el));
  }

  function setPlayTab(refs, tab) {
    if (!refs || !refs.tabs || !refs.panes) return;
    const next = String(tab || 'request');

    refs.tabs.forEach((btn) => {
      const active = btn.dataset.tab === next;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    refs.panes.forEach((pane) => {
      const active = pane.dataset.pane === next;
      pane.classList.toggle('active', active);
      pane.setAttribute('aria-hidden', active ? 'false' : 'true');
    });
  }

  function getHeaderMap(headers) {
    const out = {};
    if (!headers || typeof headers.forEach !== 'function') return out;
    try {
      headers.forEach((value, key) => {
        out[String(key)] = String(value);
      });
    } catch {
      // ignore
    }
    return out;
  }

  function isApiKeyParam(name) {
    const key = String(name || '').trim().toLowerCase();
    return key === 'apikey' || key === 'api_key' || key === 'api-key' || key === 'x-api-key';
  }

  function splitApiPath(apiPath) {
    const raw = String(apiPath || '');
    const idx = raw.indexOf('?');
    if (idx < 0) return { path: raw, search: '' };
    return {
      path: raw.slice(0, idx),
      search: raw.slice(idx + 1)
    };
  }

  function getVisibleParams(apiPath) {
    const parts = splitApiPath(apiPath);
    const params = new URLSearchParams(parts.search || '');
    return Array.from(new Set(Array.from(params.keys()).filter((key) => !isApiKeyParam(key))));
  }

  function buildApiUrl(apiPath, params) {
    const parts = splitApiPath(apiPath);
    const out = new URLSearchParams();

    if (params && typeof params.forEach === 'function') {
      params.forEach((value, key) => {
        if (!isApiKeyParam(key)) out.append(key, value);
      });
    } else {
      const original = new URLSearchParams(parts.search || '');
      original.forEach((value, key) => {
        if (!isApiKeyParam(key)) out.append(key, value);
      });
    }

    const query = out.toString();
    return `${window.location.origin}${parts.path}${query ? `?${query}` : ''}`;
  }

  function renderHeadersDump(refs, payload) {
    if (!refs || !refs.headers) return;

    const req = payload && payload.request ? payload.request : {};
    const res = payload && payload.response ? payload.response : {};

    const text = [
      'REQUEST',
      `Method: ${req.method || 'GET'}`,
      `URL: ${req.url || '-'}`,
      'Headers:',
      JSON.stringify(req.headers || {}, null, 2),
      '',
      'RESPONSE',
      `Status: ${typeof res.status === 'number' ? res.status : '-'}`,
      'Headers:',
      JSON.stringify(res.headers || {}, null, 2)
    ].join('\n');

    refs.headers.textContent = text;
  }

  function toSlug(input) {
    return String(input || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 56);
  }

  function ensureCategoryRail(apiContent) {
    if (!apiContent) return null;
    const section = apiContent.closest('.api-section');
    if (!section) return null;

    let rail = section.querySelector('#apiCategoryRail');
    if (!rail) {
      rail = document.createElement('div');
      rail.id = 'apiCategoryRail';
      rail.className = 'category-rail';
      section.insertBefore(rail, apiContent);
    }
    return rail;
  }

  const HUB_FILTERS = [
    { id: 'all', label: 'Todo', icon: 'fas fa-compass' },
    { id: 'ready', label: 'Ready', icon: 'fas fa-circle-check' },
    { id: 'download', label: 'Download', icon: 'fas fa-download' },
    { id: 'ai', label: 'AI', icon: 'fas fa-brain' },
    { id: 'search', label: 'Search', icon: 'fas fa-magnifying-glass' },
    { id: 'tools', label: 'Tools', icon: 'fas fa-screwdriver-wrench' },
    { id: 'image', label: 'Image', icon: 'fas fa-image' },
    { id: 'random', label: 'Random', icon: 'fas fa-shuffle' }
  ];

  function collectHubItems(categories) {
    const out = [];
    (Array.isArray(categories) ? categories : []).forEach((category, categoryIndex) => {
      const categoryName = String((category && category.name) || `Categoria ${categoryIndex + 1}`);
      const items = Array.isArray(category && category.items) ? category.items : [];
      items.forEach((item, itemIndex) => {
        const path = String((item && item.path) || '').trim();
        const status = String((item && item.status) || 'ready').toLowerCase();
        const name = String((item && item.name) || `Endpoint ${itemIndex + 1}`);
        const desc = String((item && item.desc) || '');
        const hasParams = path.includes('?');
        const tags = `${name} ${desc} ${categoryName} ${path}`.toLowerCase();

        out.push({
          id: `${toSlug(categoryName)}-${toSlug(name)}-${itemIndex + 1}`,
          name,
          desc,
          path,
          status,
          categoryName,
          categoryIndex,
          hasParams,
          tags
        });
      });
    });
    return out;
  }

  function matchesHubFilter(mode, item) {
    const m = String(mode || 'all').toLowerCase();
    if (m === 'all') return true;

    const path = String(item && item.path ? item.path : '').toLowerCase();
    const status = String(item && item.status ? item.status : '').toLowerCase();
    const tags = String(item && item.tags ? item.tags : '').toLowerCase();

    if (m === 'ready') return status === 'ready';
    if (m === 'download') return path.startsWith('/download/') || tags.includes('downloader');
    if (m === 'ai') return path.startsWith('/ai/');
    if (m === 'search') return path.startsWith('/search/');
    if (m === 'tools') return path.startsWith('/tools/');
    if (m === 'image') return path.startsWith('/imagecreator/') || tags.includes('image');
    if (m === 'random') return path.startsWith('/random/');
    return true;
  }

  function endpointTrendScore(item) {
    const path = String(item && item.path ? item.path : '').toLowerCase();
    const name = String(item && item.name ? item.name : '').toLowerCase();
    const status = String(item && item.status ? item.status : '').toLowerCase();

    let score = 0;
    if (status === 'ready') score += 2;
    if (path.startsWith('/download/')) score += 4;
    if (path.startsWith('/ai/')) score += 3;
    if (path.startsWith('/search/')) score += 2;
    if (path.startsWith('/tools/')) score += 1;
    if (name.includes('youtube') || name.includes('tiktok')) score += 3;
    if (name.includes('spotify') || name.includes('gdrive')) score += 2;
    return score;
  }

  function ensureHubBoard(apiContent) {
    if (!apiContent) return null;
    const section = apiContent.closest('.api-section');
    if (!section) return null;

    let board = section.querySelector('#apiHubBoard');
    if (!board) {
      board = document.createElement('section');
      board.id = 'apiHubBoard';
      board.className = 'hub-board';
      const rail = section.querySelector('#apiCategoryRail');
      if (rail && rail.parentNode === section) section.insertBefore(board, rail);
      else section.insertBefore(board, apiContent);
    }
    return board;
  }

  function renderHubBoard(board, hubItems, activeFilter, handlers) {
    if (!board) return;
    const list = Array.isArray(hubItems) ? hubItems : [];
    const categories = new Set(list.map((x) => String(x.categoryName || ''))).size;
    const ready = list.filter((x) => String(x.status || '').toLowerCase() === 'ready').length;
    const withParams = list.filter((x) => !!x.hasParams).length;

    const trending = list
      .slice()
      .sort((a, b) => endpointTrendScore(b) - endpointTrendScore(a) || a.name.localeCompare(b.name))
      .slice(0, 6);

    const chips = HUB_FILTERS.map((chip) => {
      const active = String(activeFilter || 'all') === chip.id;
      return `<button class="hub-filter-chip ${active ? 'active' : ''}" type="button" data-filter="${escapeHtml(chip.id)}"><i class="${escapeHtml(chip.icon)}"></i><span>${escapeHtml(chip.label)}</span></button>`;
    }).join('');

    const trendButtons = trending.length
      ? trending
          .map((item) => `<button class="hub-trend-btn" type="button" data-term="${escapeHtml(item.name)}" title="${escapeHtml(item.path)}"><span>${escapeHtml(item.name)}</span><small>${escapeHtml(item.categoryName)}</small></button>`)
          .join('')
      : '<div class="hub-trend-empty">Sin datos.</div>';

    board.innerHTML = `
      <div class="hub-board-top">
        <div class="hub-board-main">
          <p class="hub-kicker">API Hub</p>
          <h3 class="hub-title">Discover rapido</h3>
          <p class="hub-sub">Filtra por tipo, revisa endpoints en tendencia y salta directo al playground.</p>
          <div class="hub-metrics">
            <article class="hub-metric"><span>Endpoints</span><strong>${list.length}</strong></article>
            <article class="hub-metric"><span>Ready</span><strong>${ready}</strong></article>
            <article class="hub-metric"><span>Categorias</span><strong>${categories}</strong></article>
            <article class="hub-metric"><span>Con params</span><strong>${withParams}</strong></article>
          </div>
        </div>
        <aside class="hub-board-side">
          <p class="hub-side-title">Trending</p>
          <div class="hub-trend-list">${trendButtons}</div>
        </aside>
      </div>
      <div class="hub-filter-row">${chips}</div>
    `;

    board.querySelectorAll('.hub-filter-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const id = chip.getAttribute('data-filter') || 'all';
        if (handlers && typeof handlers.onFilter === 'function') handlers.onFilter(id);
      });
    });

    board.querySelectorAll('.hub-trend-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const term = btn.getAttribute('data-term') || '';
        if (handlers && typeof handlers.onSearch === 'function') handlers.onSearch(term);
      });
    });
  }

  function setupCategoryRail(rail, categories) {
    if (!rail) return;
    const list = Array.isArray(categories) ? categories : [];
    if (!list.length) {
      rail.innerHTML = '';
      return;
    }

    rail.innerHTML = list
      .map((c, idx) => {
        const icon = escapeHtml(c && c.icon ? c.icon : 'fas fa-layer-group');
        const name = escapeHtml(c && c.name ? c.name : `Categoria ${idx + 1}`);
        const id = escapeHtml(c && c.id ? c.id : '');
        return `<button class="category-rail-chip ${idx === 0 ? 'active' : ''}" type="button" data-target="${id}"><i class="${icon}"></i><span>${name}</span></button>`;
      })
      .join('');

    const prefersReduced = !!(
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );

    const chips = Array.from(rail.querySelectorAll('.category-rail-chip'));
    chips.forEach((chip) => {
      chip.addEventListener('click', () => {
        const targetId = chip.dataset.target;
        const target = targetId ? document.getElementById(targetId) : null;
        if (!target) return;
        target.scrollIntoView({
          behavior: prefersReduced ? 'auto' : 'smooth',
          block: 'start',
          inline: 'nearest'
        });
      });
    });

    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(
        (entries) => {
          let activeId = null;
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            activeId = entry.target && entry.target.id ? entry.target.id : null;
          });
          if (!activeId) return;
          chips.forEach((chip) => {
            chip.classList.toggle('active', chip.dataset.target === activeId);
          });
        },
        { root: null, threshold: 0.2, rootMargin: '-24% 0px -58% 0px' }
      );

      list.forEach((c) => {
        try {
          const target = c && c.id ? document.getElementById(c.id) : null;
          if (target) io.observe(target);
        } catch {
          // ignore
        }
      });
    }
  }

  function syntaxHighlight(json) {
    const clean = String(json || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    return clean.replace(
      /("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g,
      function (match) {
        let cls = 'json-number';
        if (/^"/.test(match)) {
          if (/:$/.test(match)) cls = 'json-key';
          else cls = 'json-string';
        } else if (/true|false/.test(match)) cls = 'json-boolean';
        else if (/null/.test(match)) cls = 'json-null';
        return '<span class="' + cls + '">' + match + '</span>';
      }
    );
  }

  function addCodeFolding(container) {
    const lines = container.innerHTML.split('\n');
    if (lines.length < 18) return;

    let out = '';
    let inObject = false;
    let lvl = 0;

    for (const line of lines) {
      if (line.includes('{') && !line.includes('}')) {
        if (!inObject) {
          out += `<div class="code-fold-trigger" data-folded="false">${line}</div>`;
          out += '<div class="code-fold-content">';
          inObject = true;
          lvl = 1;
        } else {
          out += line + '\n';
          lvl += 1;
        }
        continue;
      }

      if (line.includes('}') && !line.includes('{')) {
        lvl -= 1;
        if (lvl === 0 && inObject) {
          out += line + '\n';
          out += '</div>';
          inObject = false;
        } else {
          out += line + '\n';
        }
        continue;
      }

      out += line + '\n';
    }

    container.innerHTML = out;
    container.querySelectorAll('.code-fold-trigger').forEach((trigger) => {
      trigger.addEventListener('click', () => {
        const content = trigger.nextElementSibling;
        if (!content || !content.classList.contains('code-fold-content')) return;

        const folded = trigger.getAttribute('data-folded') === 'true';
        if (folded) {
          content.style.display = 'block';
          content.style.maxHeight = '0';
          setTimeout(() => {
            content.style.maxHeight = content.scrollHeight + 'px';
            trigger.setAttribute('data-folded', 'false');
            trigger.classList.remove('folded');
          }, 10);
          setTimeout(() => {
            content.style.maxHeight = '';
          }, 320);
        } else {
          content.style.maxHeight = content.scrollHeight + 'px';
          setTimeout(() => {
            content.style.maxHeight = '0';
          }, 10);
          setTimeout(() => {
            content.style.display = 'none';
            trigger.setAttribute('data-folded', 'true');
            trigger.classList.add('folded');
          }, 320);
        }
      });

      const content = trigger.nextElementSibling;
      if (content && content.classList.contains('code-fold-content')) {
        const lineCount = content.innerHTML.split('\n').length - 1;
        const ind = document.createElement('span');
        ind.className = 'fold-indicator';
        ind.innerHTML = `<i class="fas fa-chevron-down"></i> ${lineCount} lines`;
        trigger.appendChild(ind);
      }
    });
  }

  function setApiValidation(refs, level, message) {
    if (!refs || !refs.container) return;

    const existing = refs.container.querySelector('.api-validation');
    if (!level) {
      if (existing) existing.remove();
      refs.container.classList.remove('api-response-error', 'api-response-warn');
      return;
    }

    let el = existing;
    if (!el) {
      el = document.createElement('div');
      el.className = 'api-validation';
      const label = refs.container.querySelector('.response-label');
      if (label && label.parentNode) label.parentNode.insertBefore(el, label.nextSibling);
      else refs.container.prepend(el);
    }

    const lvl = String(level || '').toLowerCase();
    el.className = `api-validation ${lvl}`;
    el.textContent = String(message || '');

    refs.container.classList.toggle('api-response-error', lvl === 'error');
    refs.container.classList.toggle('api-response-warn', lvl === 'warn' || lvl === 'warning');
  }

  async function handleApiRequest(apiUrl, refs, apiName) {
    setPlayTab(refs, 'response');
    refs.spinner.classList.remove('d-none');
    refs.container.classList.add('d-none');

    setApiValidation(refs, null);

    refs.endpoint.textContent = '';
    refs.endpoint.classList.remove('d-none');

    const endpointText = String(apiUrl);
    let idx = 0;
    const typeTick = () => {
      if (idx >= endpointText.length) return;
      refs.endpoint.textContent += endpointText.charAt(idx);
      idx += 1;
      setTimeout(typeTick, 10);
    };
    typeTick();

    renderHeadersDump(refs, {
      request: {
        method: 'GET',
        url: String(apiUrl),
        headers: {
          accept: 'application/json'
        }
      },
      response: {
        status: null,
        headers: {}
      }
    });

    try {
      let toastType = 'success';
      let toastText = `OK: ${apiName}`;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15000);
      const response = await fetch(apiUrl, { signal: controller.signal, credentials: 'same-origin' }).catch((error) => {
        if (error && error.name === 'AbortError') throw new Error('Request timed out.');
        throw error;
      });
      clearTimeout(timeoutId);

      const responseHeaders = getHeaderMap(response.headers);
      renderHeadersDump(refs, {
        request: {
          method: 'GET',
          url: String(apiUrl),
          headers: {
            accept: 'application/json'
          }
        },
        response: {
          status: response.status,
          headers: responseHeaders
        }
      });

      if (!response.ok) {
        let detail = '';
        try {
          const ct = String(response.headers.get('Content-Type') || '').toLowerCase();
          if (ct.includes('application/json') || ct.includes('+json')) {
            const data = await response.json().catch(() => null);
            if (data && typeof data === 'object') {
              const errMsg = data.error || data.message || data.msg || '';
              detail = String(errMsg || '').trim();
            }
          } else {
            const text = await response.text().catch(() => '');
            detail = String(text || '').trim().slice(0, 220);
          }
        } catch {
          // ignore
        }

        const base = `HTTP ${response.status}`;
        const msg = detail ? `${base} - ${detail}` : `${base} - ${response.statusText || 'Error'}`;
        throw new Error(msg);
      }

      const contentType = response.headers.get('Content-Type') || '';
      if (contentType.startsWith('image/')) {
        const blob = await response.blob();
        if (!blob || !blob.size) {
          throw new Error('La API devolvio una imagen vacia.');
        }
        const imageUrl = URL.createObjectURL(blob);

        const img = document.createElement('img');
        img.src = imageUrl;
        img.alt = apiName;
        img.className = 'response-image fade-in';
        img.style.maxWidth = '100%';
        img.style.height = 'auto';
        img.style.borderRadius = 'var(--border-radius)';
        img.style.boxShadow = 'var(--shadow)';

        refs.content.innerHTML = '';
        refs.content.appendChild(img);

        const downloadBtn = document.createElement('button');
        downloadBtn.className = 'btn btn-primary mt-3';
        downloadBtn.style.width = '100%';
        downloadBtn.innerHTML = '<i class="fas fa-download"></i> Download Image';
        downloadBtn.onclick = () => {
          const link = document.createElement('a');
          link.href = imageUrl;
          link.download = `${String(apiName || 'image').toLowerCase().replace(/\s+/g, '-')}.${String(blob.type || 'image/png').split('/')[1] || 'png'}`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          window.MelodiaApp.showToast('Image download started', 'success');
        };
        refs.content.appendChild(downloadBtn);
        setApiValidation(refs, 'ok', `OK: ${blob.type || 'image'} (${blob.size} bytes)`);
      } else {
        const data = await response.json();

        const apiStatus = data && typeof data === 'object' ? data.status : undefined;
        const apiError = data && typeof data === 'object'
          ? (data.error || data.message || data.msg || null)
          : null;
        if (apiStatus === false) {
          const msg = String(apiError || 'La API devolvio status=false');
          setApiValidation(refs, 'error', msg);
          toastType = 'error';
          toastText = `${apiName}: ${msg}`;
        }

        const json = JSON.stringify(data, null, 2);
        refs.content.innerHTML = syntaxHighlight(json);
        if (json.split('\n').length > 18) addCodeFolding(refs.content);
      }

      refs.container.classList.remove('d-none');
      refs.content.classList.remove('d-none');
      refs.container.classList.add('slide-in-bottom');

      window.MelodiaApp.showToast(toastText, toastType);
    } catch (error) {
      const err = error && error.message ? error.message : 'Error';
      renderHeadersDump(refs, {
        request: {
          method: 'GET',
          url: String(apiUrl),
          headers: {
            accept: 'application/json'
          }
        },
        response: {
          status: null,
          headers: {
            error: err
          }
        }
      });
      refs.content.innerHTML = `
        <div class="error-container fade-in">
          <div class="error-icon"><i class="fas fa-exclamation-circle"></i></div>
          <div class="error-message">
            <h6>Error</h6>
            <p>${escapeHtml(err)}</p>
            <div class="mt-2">
              <button class="btn btn-sm retry-btn" type="button"><i class="fas fa-sync-alt"></i> Retry</button>
            </div>
          </div>
        </div>
      `;
      refs.container.classList.remove('d-none');
      refs.content.classList.remove('d-none');
      const retry = refs.content.querySelector('.retry-btn');
      if (retry) {
        retry.addEventListener('click', () => {
          refs.content.classList.add('d-none');
          refs.container.classList.add('d-none');
          handleApiRequest(apiUrl, refs, apiName);
        });
      }
      window.MelodiaApp.showToast(`${apiName}: ${err}`, 'error');
    } finally {
      refs.spinner.classList.add('d-none');
    }
  }

  function initCopyButtons() {
    const copyToClipboard = (elementId, buttonId) => {
      const element = document.getElementById(elementId);
      if (!element) return;
      const text = element.textContent || '';
      navigator.clipboard
        .writeText(text)
        .then(() => {
          const btn = buttonId ? document.getElementById(buttonId) : null;
          if (btn) {
            btn.innerHTML = '<i class="fas fa-check"></i>';
            btn.classList.add('copy-success');
            setTimeout(() => {
              btn.innerHTML = '<i class="far fa-copy"></i>';
              btn.classList.remove('copy-success');
            }, 1400);
          }
          window.MelodiaApp.showToast('Copied to clipboard', 'success');
        })
        .catch((err) => {
          window.MelodiaApp.showToast('Copy failed: ' + String(err && err.message ? err.message : err), 'error');
        });
    };

    const btnEndpoint = document.getElementById('copyEndpoint');
    if (btnEndpoint) btnEndpoint.addEventListener('click', () => copyToClipboard('apiEndpoint', 'copyEndpoint'));
    const btnResp = document.getElementById('copyResponse');
    if (btnResp) btnResp.addEventListener('click', () => copyToClipboard('apiResponseContent', 'copyResponse'));
    const btnHeaders = document.getElementById('copyHeaders');
    if (btnHeaders) btnHeaders.addEventListener('click', () => copyToClipboard('apiHeadersContent', 'copyHeaders'));
  }

  window.MelodiaApp.ready.then(async () => {
    const apiContent = document.getElementById('apiContent');
    if (!apiContent) return;

    initCopyButtons();

    let settings;
    try {
      settings = await window.MelodiaApp.whenSettings();
    } catch (e) {
      const msg = e && e.message ? e.message : 'Failed to load settings';
      window.MelodiaApp.showToast(msg, 'error');
      apiContent.innerHTML = `
        <div class="no-results-message">
          <i class="fas fa-triangle-exclamation"></i>
          <p>No se pudo cargar las APIs</p>
          <p class="small" style="color: var(--text-muted);">${escapeHtml(msg)}</p>
          <button class="btn btn-primary" id="retryLoadApis" type="button"><i class="fas fa-sync-alt"></i> Reintentar</button>
        </div>
      `;

      const retry = document.getElementById('retryLoadApis');
      if (retry) retry.addEventListener('click', () => location.reload());
      return;
    }

    if (!settings.categories || !settings.categories.length) {
      apiContent.innerHTML = `
        <div class="no-results-message">
          <i class="fas fa-database"></i>
          <p>No API categories found</p>
          <button class="btn btn-primary" onclick="location.reload()"><i class="fas fa-sync-alt"></i> Refresh</button>
        </div>
      `;
      return;
    }

    apiContent.innerHTML = '';
    const renderedCategories = [];

    settings.categories.forEach((category, categoryIndex) => {
      const items = Array.isArray(category.items) ? category.items.slice() : [];
      items.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));

      const categoryElement = document.createElement('div');
      categoryElement.className = 'category-section';
      categoryElement.style.transitionDelay = `${categoryIndex * 0.08}s`;
      categoryElement.id = `api-cat-${toSlug(category && category.name ? category.name : `cat-${categoryIndex + 1}`) || (categoryIndex + 1)}`;
      categoryElement.dataset.categoryKey = toSlug(category && category.name ? category.name : `cat-${categoryIndex + 1}`);

      renderedCategories.push({
        id: categoryElement.id,
        name: category && category.name ? category.name : `Categoria ${categoryIndex + 1}`,
        icon: category && category.icon ? category.icon : 'fas fa-layer-group'
      });

      const categoryHeader = document.createElement('h3');
      categoryHeader.className = 'category-header';
      categoryHeader.textContent = category.name;
      if (category.icon) {
        const icon = document.createElement('i');
        icon.className = category.icon;
        icon.style.color = 'var(--primary-color)';
        categoryHeader.prepend(icon);
      }
      categoryElement.appendChild(categoryHeader);

      if (category.image) {
        const img = document.createElement('img');
        img.src = category.image;
        img.alt = `${category.name} category`;
        img.className = 'category-image';
        categoryElement.appendChild(img);
      }

      const itemsRow = document.createElement('div');
      itemsRow.className = 'row';

      items.forEach((item, index) => {
        const itemStatus = String(item && item.status ? item.status : 'ready').toLowerCase();
        const itemPath = String(item && item.path ? item.path : '').toLowerCase();
        const itemCategoryName = String(category && category.name ? category.name : '');

        const itemCol = document.createElement('div');
        itemCol.className = 'col-md-6 col-lg-4 api-item stagger-item';
        itemCol.dataset.name = item.name;
        itemCol.dataset.desc = item.desc;
        itemCol.dataset.category = category.name;
        itemCol.dataset.categoryKey = toSlug(itemCategoryName);
        itemCol.dataset.status = itemStatus;
        itemCol.dataset.path = itemPath;
        itemCol.dataset.tags = `${String(item && item.name ? item.name : '')} ${String(item && item.desc ? item.desc : '')} ${itemCategoryName} ${itemPath}`.toLowerCase();
        itemCol.style.transitionDelay = `${index * 0.035}s`;
        itemCol.style.animationDelay = `${index * 0.045}s`;

        const card = document.createElement('div');
        card.className = 'hero-section api-card';

        const info = document.createElement('div');
        const title = document.createElement('h5');
        title.className = 'mb-0';
        title.textContent = item.name;
        const desc = document.createElement('p');
        desc.className = 'text-muted mb-0';
        desc.textContent = item.desc;
        info.appendChild(title);
        info.appendChild(desc);

        const actions = document.createElement('div');
        actions.className = 'api-actions';

        const getBtn = document.createElement('button');
        getBtn.className = 'btn get-api-btn';
        getBtn.type = 'button';
        getBtn.innerHTML = '<i class="fas fa-code"></i> GET';
        getBtn.dataset.apiPath = item.path;
        getBtn.dataset.apiName = item.name;
        getBtn.dataset.apiDesc = item.desc;
        actions.appendChild(getBtn);

        const statusIndicator = document.createElement('div');
        statusIndicator.className = 'api-status';
        const status = itemStatus;
        let statusClass;
        let statusIcon;
        let statusTooltip;

        if (status === 'error') {
          statusClass = 'status-error';
          statusIcon = 'fa-exclamation-triangle';
          statusTooltip = 'API has errors';
        } else if (status === 'update') {
          statusClass = 'status-update';
          statusIcon = 'fa-arrow-up';
          statusTooltip = 'Updates available';
        } else {
          statusClass = 'status-ready';
          statusIcon = 'fa-circle';
          statusTooltip = 'API is ready';
        }

        statusIndicator.classList.add(statusClass);
        statusIndicator.setAttribute('title', statusTooltip);
        statusIndicator.setAttribute('data-bs-toggle', 'tooltip');
        statusIndicator.setAttribute('data-bs-placement', 'left');

        const si = document.createElement('i');
        si.className = `fas ${statusIcon}`;
        const st = document.createElement('span');
        st.textContent = status;
        statusIndicator.appendChild(si);
        statusIndicator.appendChild(st);
        actions.appendChild(statusIndicator);

        card.appendChild(info);
        card.appendChild(actions);
        itemCol.appendChild(card);
        itemsRow.appendChild(itemCol);
      });

      categoryElement.appendChild(itemsRow);
      apiContent.appendChild(categoryElement);
    });

    setupCategoryRail(ensureCategoryRail(apiContent), renderedCategories);
    try { window.MelodiaApp.emit('apis:rendered', { categories: renderedCategories.length }); } catch {}

    // Tooltips
    try {
      const tooltipTriggerList = [].slice.call(
        document.querySelectorAll('[data-bs-toggle="tooltip"]')
      );
      tooltipTriggerList.forEach((el) => new bootstrap.Tooltip(el));
    } catch {
      // ignore
    }

    const hubItems = collectHubItems(settings.categories);
    let activeHubFilter = 'all';

    // Search + Hub filters
    const searchInput = document.getElementById('searchInput');
    const clearSearchBtn = document.getElementById('clearSearch');
    const clearBtn = () => {
      if (!searchInput || !clearSearchBtn) return;
      const has = String(searchInput.value || '').trim().length > 0;
      clearSearchBtn.style.opacity = has ? '1' : '0';
      clearSearchBtn.style.pointerEvents = has ? 'auto' : 'none';
    };

    const applyCatalogFilters = () => {
      const term = String(searchInput && searchInput.value ? searchInput.value : '').toLowerCase().trim();
      clearBtn();

      const apiItems = document.querySelectorAll('.api-item');
      const categoryCount = {};

      apiItems.forEach((item) => {
        const meta = {
          name: String(item.getAttribute('data-name') || '').toLowerCase(),
          desc: String(item.getAttribute('data-desc') || '').toLowerCase(),
          category: String(item.getAttribute('data-category') || '').toLowerCase(),
          status: String(item.getAttribute('data-status') || '').toLowerCase(),
          path: String(item.getAttribute('data-path') || '').toLowerCase(),
          tags: String(item.getAttribute('data-tags') || '').toLowerCase()
        };

        const termMatch = !term || meta.name.includes(term) || meta.desc.includes(term) || meta.category.includes(term) || meta.tags.includes(term);
        const filterMatch = matchesHubFilter(activeHubFilter, meta);
        const match = termMatch && filterMatch;

        if (match) {
          item.style.display = '';
          if (term) {
            item.classList.add('search-match');
            setTimeout(() => item.classList.remove('search-match'), 650);
          }
          const key = String(item.getAttribute('data-category-key') || '').toLowerCase();
          categoryCount[key] = (categoryCount[key] || 0) + 1;
        } else {
          item.style.display = 'none';
        }
      });

      document.querySelectorAll('.category-section').forEach((section) => {
        const key = String(section.getAttribute('data-category-key') || '').toLowerCase();
        section.style.display = (categoryCount[key] || 0) > 0 ? '' : 'none';
      });

      const rail = document.getElementById('apiCategoryRail');
      if (rail) {
        rail.querySelectorAll('.category-rail-chip').forEach((chip) => {
          const target = chip.dataset.target ? document.getElementById(chip.dataset.target) : null;
          const visible = !!(target && target.style.display !== 'none');
          chip.classList.toggle('is-hidden', !visible);
          chip.disabled = !visible;
        });
      }
    };

    const board = ensureHubBoard(apiContent);
    const refreshHubBoard = () => {
      renderHubBoard(board, hubItems, activeHubFilter, {
        onFilter: (id) => {
          activeHubFilter = String(id || 'all');
          refreshHubBoard();
          applyCatalogFilters();
        },
        onSearch: (term) => {
          if (searchInput) {
            searchInput.value = String(term || '');
            searchInput.focus();
          }
          activeHubFilter = 'all';
          refreshHubBoard();
          applyCatalogFilters();
        }
      });
    };

    refreshHubBoard();

    if (searchInput) {
      clearBtn();

      if (clearSearchBtn) {
        clearSearchBtn.addEventListener('click', () => {
          searchInput.value = '';
          searchInput.focus();
          applyCatalogFilters();
        });
      }

      searchInput.addEventListener('input', () => {
        applyCatalogFilters();
      });
    }

    applyCatalogFilters();

    // Modal handler
    document.addEventListener('click', (event) => {
      const getApiBtn = event.target.closest('.get-api-btn');
      if (!getApiBtn) return;

      const { apiPath, apiName, apiDesc } = getApiBtn.dataset;
      const modalEl = document.getElementById('apiResponseModal');
      if (!modalEl) return;

      const modal = new bootstrap.Modal(modalEl);
      const refs = {
        label: document.getElementById('apiResponseModalLabel'),
        desc: document.getElementById('apiResponseModalDesc'),
        content: document.getElementById('apiResponseContent'),
        container: document.getElementById('responseContainer'),
        endpoint: document.getElementById('apiEndpoint'),
        spinner: document.getElementById('apiResponseLoading'),
        queryInputContainer: document.getElementById('apiQueryInputContainer'),
        submitBtn: document.getElementById('submitQueryBtn'),
        headers: document.getElementById('apiHeadersContent'),
        tabs: Array.from(document.querySelectorAll('#apiPlayTabs .play-tab')),
        panes: Array.from(document.querySelectorAll('.playground-pane'))
      };

      if (refs.tabs.length) {
        refs.tabs.forEach((btn) => {
          btn.onclick = () => setPlayTab(refs, btn.dataset.tab || 'request');
        });
      }

      setPlayTab(refs, 'request');

      refs.label.textContent = apiName;
      refs.desc.textContent = apiDesc;
      refs.content.textContent = '';
      refs.endpoint.textContent = '';
      refs.spinner.classList.add('d-none');
      refs.content.classList.add('d-none');
      refs.container.classList.add('d-none');
      refs.endpoint.classList.add('d-none');
      refs.queryInputContainer.innerHTML = '';

      refs.submitBtn.classList.add('d-none');
      refs.submitBtn.disabled = true;

      renderHeadersDump(refs, {
        request: { method: 'GET', url: buildApiUrl(apiPath), headers: { accept: 'application/json' } },
        response: { status: null, headers: {} }
      });

      const visibleParams = getVisibleParams(apiPath);

      if (visibleParams.length > 0) {
        const paramContainer = document.createElement('div');
        paramContainer.className = 'param-container';

        const formTitle = document.createElement('h6');
        formTitle.className = 'param-form-title';
        formTitle.innerHTML = '<i class="fas fa-sliders-h"></i> Parameters';
        paramContainer.appendChild(formTitle);

        visibleParams.forEach((param) => {
          const group = document.createElement('div');
          group.className = 'mb-3 param-group';

          const labelContainer = document.createElement('div');
          labelContainer.className = 'param-label-container';

          const label = document.createElement('label');
          label.className = 'form-label';
          label.textContent = param;
          label.htmlFor = `param-${param}`;
          const req = document.createElement('span');
          req.className = 'required-indicator';
          req.textContent = '*';
          label.appendChild(req);
          labelContainer.appendChild(label);

          const currentItem = settings.categories
            .flatMap((c) => c.items || [])
            .find((it) => it && it.path === apiPath);
          if (currentItem && currentItem.params && currentItem.params[param]) {
            const ti = document.createElement('i');
            ti.className = 'fas fa-info-circle param-info';
            ti.setAttribute('data-bs-toggle', 'tooltip');
            ti.setAttribute('data-bs-placement', 'top');
            ti.title = String(currentItem.params[param]);
            labelContainer.appendChild(ti);
          }

          group.appendChild(labelContainer);

          const inputContainer = document.createElement('div');
          inputContainer.className = 'input-container';

          const inputField = document.createElement('input');
          inputField.type = 'text';
          inputField.className = 'form-control custom-input';
          inputField.id = `param-${param}`;
          inputField.placeholder = `Enter ${param}...`;
          inputField.dataset.param = param;
          inputField.required = true;
          inputField.autocomplete = 'off';
          inputContainer.appendChild(inputField);
          group.appendChild(inputContainer);
          paramContainer.appendChild(group);

          inputField.addEventListener('input', validateInputs);
          inputField.addEventListener('blur', () => {
            if (!inputField.value.trim()) inputField.classList.add('is-invalid');
            else inputField.classList.remove('is-invalid');
          });
        });

        const currentItem = settings.categories
          .flatMap((c) => c.items || [])
          .find((it) => it && it.path === apiPath);
        if (currentItem && currentItem.innerDesc) {
          const inner = document.createElement('div');
          inner.className = 'inner-desc';
          inner.innerHTML = `<i class="fas fa-info-circle"></i> ${String(currentItem.innerDesc).replace(/\n/g, '<br>')}`;
          paramContainer.appendChild(inner);
        }

        refs.queryInputContainer.appendChild(paramContainer);
        refs.submitBtn.classList.remove('d-none');
        refs.submitBtn.disabled = true;

        // tooltips for params
        try {
          refs.queryInputContainer
            .querySelectorAll('[data-bs-toggle="tooltip"]')
            .forEach((t) => new bootstrap.Tooltip(t));
        } catch {
          // ignore
        }

        refs.submitBtn.onclick = async () => {
          const inputs = refs.queryInputContainer.querySelectorAll('input');
          const newParams = new URLSearchParams();
          let ok = true;
          inputs.forEach((input) => {
            if (!input.value.trim()) {
              ok = false;
              input.classList.add('is-invalid');
            } else {
              input.classList.remove('is-invalid');
              newParams.append(input.dataset.param, input.value.trim());
            }
          });

          if (!ok) {
            window.MelodiaApp.showToast('Completa los campos requeridos', 'error');
            return;
          }

          refs.submitBtn.disabled = true;
          refs.submitBtn.innerHTML = '<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Processing...';
          const url = buildApiUrl(apiPath, newParams);
          refs.queryInputContainer.style.opacity = '0';
          setTimeout(() => {
            refs.queryInputContainer.innerHTML = '';
            refs.queryInputContainer.style.opacity = '1';
            refs.submitBtn.classList.add('d-none');
            refs.submitBtn.innerHTML = '<span>Submit</span> <i class="fas fa-paper-plane"></i>';
            handleApiRequest(url, refs, apiName);
          }, 240);
        };
      } else {
        const baseUrl = buildApiUrl(apiPath);
        handleApiRequest(baseUrl, refs, apiName);
      }

      function validateInputs() {
        const inputs = document.querySelectorAll('.param-container input');
        const isValid = Array.from(inputs).every((i) => i.value.trim() !== '');
        refs.submitBtn.disabled = !isValid;
        if (isValid) refs.submitBtn.classList.add('btn-active');
        else refs.submitBtn.classList.remove('btn-active');
        this.classList.remove('is-invalid');
      }

      modal.show();
    });

    observeInView();
    window.addEventListener('resize', observeInView);
  });
})();
