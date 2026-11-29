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
    { id: 'ready', label: 'Configuradas', icon: 'fas fa-circle-check' },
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

    if (m === 'ready') return status === 'configured';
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
    if (status === 'configured') score += 2;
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
    const ready = list.filter((x) => String(x.status || '').toLowerCase() === 'configured').length;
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
          <h3 class="hub-title">Explora las APIs</h3>
          <p class="hub-sub">Filtra por tipo, explora operaciones sugeridas y salta directo al playground.</p>
          <div class="hub-metrics">
            <article class="hub-metric"><span>Endpoints</span><strong>${list.length}</strong></article>
            <article class="hub-metric"><span>Configuradas</span><strong>${ready}</strong></article>
            <article class="hub-metric"><span>Categorias</span><strong>${categories}</strong></article>
            <article class="hub-metric"><span>Con params</span><strong>${withParams}</strong></article>
          </div>
        </div>
        <aside class="hub-board-side">
          <p class="hub-side-title">Sugerencias</p>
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

  let activeRequest = null;
  let previewUrl = null;
  function clearPreview(){
    if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl=null}
  }
  async function readLimited(response,max){
    const size=Number(response.headers.get('content-length'))
    if(size>max){await response.body?.cancel();throw new Error('Respuesta demasiado grande para el playground')}
    if(!response.body)return new Uint8Array()
    const reader=response.body.getReader(),chunks=[]
    let length=0
    try{
      while(true){
        const {done,value}=await reader.read()
        if(done)break
        length+=value.byteLength
        if(length>max){await reader.cancel();throw new Error('Respuesta demasiado grande para el playground')}
        chunks.push(value)
      }
    }finally{reader.releaseLock()}
    const out=new Uint8Array(length);let at=0
    for(const chunk of chunks){out.set(chunk,at);at+=chunk.length}
    return out
  }
  async function handleApiRequest(request, refs, apiName) {
    if(activeRequest)return
    clearPreview()
    const controller=new AbortController()
    activeRequest=controller
    const timeout=setTimeout(()=>controller.abort(),60000)
    const started=performance.now()
    refs.submitBtn.disabled=true
    refs.cancelBtn.disabled=false
    refs.spinner.classList.remove('d-none')
    refs.container.classList.add('d-none')
    refs.content.textContent=''
    setApiValidation(refs,null)
    setPlayTab(refs,'response')
    refs.endpoint.textContent=request.url
    renderHeadersDump(refs,{request:{method:request.method,url:request.url,headers:request.headers},response:{}})
    try{
      const response=await fetch(request.url,{method:request.method,headers:request.headers,body:request.body,credentials:'same-origin',redirect:'error',signal:controller.signal})
      const type=(response.headers.get('content-type')||'').split(';')[0].toLowerCase()
      const bytes=await readLimited(response,20*1024*1024)
      if(controller.signal.aborted)return
      renderHeadersDump(refs,{request:{method:request.method,url:request.url,headers:request.headers},response:{status:response.status,headers:getHeaderMap(response.headers)}})
      const summary='HTTP '+response.status+' · '+Math.round(performance.now()-started)+' ms · '+(response.headers.get('x-credits-used')||'0')+' créditos · '+(response.headers.get('x-request-id')||'sin request ID')
      setApiValidation(refs,response.ok?'info':'error',summary)
      if(type==='application/json'||type.endsWith('+json')){
        const raw=new TextDecoder().decode(bytes)
        let data
        try{data=JSON.parse(raw)}catch{throw new Error('Respuesta JSON inválida')}
        refs.content.textContent=JSON.stringify(data,null,2)
        if(!response.ok||data.success===false||data.status===false){
          const err=data.error||{}
          setApiValidation(refs,'error',summary+' · '+(err.reason||err.code||'Error')+' · '+(err.hint||err.message||String(err)))
        }
      }else if(response.ok){
        const safeImage=['image/png','image/jpeg','image/webp','image/avif','image/gif'].includes(type)
        const safeAudio=['audio/wav','audio/mpeg','audio/ogg','audio/mp4'].includes(type)
        previewUrl=URL.createObjectURL(new Blob([bytes],{type:safeImage||safeAudio?type:'application/octet-stream'}))
        if(safeImage||safeAudio){
          const media=document.createElement(safeImage?'img':'audio')
          media.src=previewUrl;media.className='response-image'
          if(safeImage){media.alt='Resultado de la API';media.style.maxWidth='100%'}
          else media.controls=true
          refs.content.appendChild(media)
        }
        const download=document.createElement('a')
        download.href=previewUrl;download.download='melodia-result.'+({'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/avif':'avif','image/gif':'gif','audio/wav':'wav','audio/mpeg':'mp3','audio/ogg':'ogg','audio/mp4':'m4a','application/pdf':'pdf'}[type]||'bin')
        download.textContent='Descargar resultado ('+bytes.length+' bytes)'
        download.className='btn btn-outline-secondary mt-2'
        refs.content.appendChild(download)
      }else refs.content.textContent='Error HTTP '+response.status+'; consulta las cabeceras y el request ID.'
      refs.container.classList.remove('d-none');refs.content.classList.remove('d-none')
    }catch(error){
      if(activeRequest!==controller)return
      refs.content.textContent=controller.signal.aborted?'Solicitud cancelada o tiempo agotado.':String(error.message||'Error de conexión')
      setApiValidation(refs,'error',refs.content.textContent)
      refs.container.classList.remove('d-none');refs.content.classList.remove('d-none')
    }finally{
      clearTimeout(timeout)
      if(activeRequest===controller){
        activeRequest=null
        refs.submitBtn.disabled=false;refs.cancelBtn.disabled=true
        refs.spinner.classList.add('d-none')
      }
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
      const response=await fetch('/openapi.json',{credentials:'same-origin',redirect:'error'});
      if(!response.ok)throw new Error('No se pudo cargar el contrato API');
      const spec=await response.json();
      settings={...settings,categories:(settings.categories||[]).map(c=>({...c,items:(c.items||[]).flatMap(item=>{
        const method=String(item.method||'GET').toUpperCase();
        const path=item.versionedPath||'/v1'+splitApiPath(item.path).path;
        const operation=spec.paths?.[path]?.[method.toLowerCase()];
        if(!operation)return [];
        return [{...item,method,versionedPath:path,contract:{...operation,path,method},status:item.availability||'unknown'}];
      })})).filter(c=>c.items.length)};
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
        getBtn.textContent = item.method || 'GET';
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
          statusTooltip = 'Configurado; salud no verificada';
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

        const termMatch = !term || meta.name.includes(term) || meta.desc.includes(term) || meta.category.includes(term) || meta.tags.includes(term) || meta.path.includes(term);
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

    // Opening documentation never executes a billable operation.
    const modalEl=document.getElementById('apiResponseModal');
    modalEl.addEventListener('hidden.bs.modal',()=>{
      const old=activeRequest;activeRequest=null;old?.abort();clearPreview();
    });
    document.addEventListener('click',event=>{
      const button=event.target.closest('.get-api-btn');
      if(!button)return;
      const item=settings.categories.flatMap(c=>c.items).find(i=>i.path===button.dataset.apiPath);
      if(!item?.contract)return;
      const modal=bootstrap.Modal.getOrCreateInstance(modalEl);
      const byId=id=>document.getElementById(id);
      const refs={label:byId('apiResponseModalLabel'),desc:byId('apiResponseModalDesc'),content:byId('apiResponseContent'),container:byId('responseContainer'),endpoint:byId('apiEndpoint'),spinner:byId('apiResponseLoading'),queryInputContainer:byId('apiQueryInputContainer'),submitBtn:byId('submitQueryBtn'),cancelBtn:byId('cancelApiBtn'),headers:byId('apiHeadersContent'),tabs:Array.from(document.querySelectorAll('#apiPlayTabs .play-tab')),panes:Array.from(document.querySelectorAll('.playground-pane'))};
      refs.tabs.forEach(btn=>{btn.onclick=()=>setPlayTab(refs,btn.dataset.tab||'request')});
      setPlayTab(refs,'request');
      refs.label.textContent=item.name;
      refs.desc.textContent=item.desc||'';
      refs.endpoint.textContent=item.method+' '+item.versionedPath;
      refs.endpoint.classList.remove('d-none');
      refs.content.textContent='';refs.container.classList.add('d-none');refs.spinner.classList.add('d-none');
      refs.queryInputContainer.replaceChildren();
      refs.submitBtn.classList.remove('d-none');refs.submitBtn.disabled=false;refs.cancelBtn.disabled=true;
      setApiValidation(refs,null);clearPreview();
      const info=document.createElement('p');
      info.className='small text-muted';
      info.textContent='Coste estándar: '+item.credits+' crédito(s) · Permiso: '+item.scope+' · Salud: sin verificar. Usa la sesión actual.';
      refs.queryInputContainer.appendChild(info);
      const fields=new Map();
      function field(labelText,input){
        const group=document.createElement('div');group.className='mb-3';
        const label=document.createElement('label');label.className='form-label';label.textContent=labelText;label.htmlFor=input.id;
        group.append(label,input);refs.queryInputContainer.appendChild(group);
      }
      (item.contract.parameters||[]).filter(p=>p.in==='query'&&!isApiKeyParam(p.name)&&p.name!=='media_token').forEach((p,i)=>{
        const input=document.createElement('input');input.id='play-query-'+i;input.className='form-control';input.required=!!p.required;input.autocomplete='off';input.maxLength=Math.min(p.schema?.maxLength||8192,8192);input.placeholder=String(p.example??p.schema?.default??'');
        field(p.name+(p.required?' *':' (opcional)'),input);fields.set(p.name,input);
      });
      let editor=null,file=null;
      const body=item.contract.requestBody?.content;
      if(body?.['application/json']){
        editor=document.createElement('textarea');editor.id='play-json';editor.className='form-control font-monospace';editor.rows=8;editor.value=JSON.stringify(body['application/json'].example??window.MelodiaPlayground.sample(body['application/json'].schema),null,2);
        field('Cuerpo JSON',editor);
      }else if(body?.['multipart/form-data']){
        file=document.createElement('input');file.type='file';file.id='play-file';file.className='form-control';
        field('Archivo (máximo 8 MiB)',file);
      }
      const error=document.createElement('p');error.className='small text-danger';error.setAttribute('role','alert');refs.queryInputContainer.appendChild(error);
      const build=()=>window.MelodiaPlayground.request(item.contract,Object.fromEntries([...fields].map(([name,input])=>[name,input.value])),editor?.value||'',file?.files?.[0]||null,location.origin);
      const copy=document.createElement('button');copy.type='button';copy.className='btn btn-outline-secondary';copy.textContent='Copiar ejemplo cURL';
      copy.onclick=async()=>{try{await navigator.clipboard.writeText(window.MelodiaPlayground.curl(build()));error.textContent='Ejemplo copiado (sin clave real).'}catch(e){error.textContent=e.message}};
      refs.queryInputContainer.appendChild(copy);
      refs.submitBtn.textContent='Ejecutar solicitud';refs.submitBtn.onclick=()=>{
        try{error.textContent='';handleApiRequest(build(),refs,item.name)}catch(e){error.textContent=e.message;setPlayTab(refs,'request')}
      };
      refs.cancelBtn.onclick=()=>activeRequest?.abort();
      renderHeadersDump(refs,{request:{method:item.method,url:item.versionedPath,headers:{}},response:{}});
      modal.show();
    });

    observeInView();
    window.addEventListener('resize', observeInView);
  });
})();
