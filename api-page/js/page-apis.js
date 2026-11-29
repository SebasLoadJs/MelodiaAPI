(function(){
'use strict'
const notice=(message)=>{document.getElementById(document.getElementById('apiResponseModal').open?'playground-notice':'catalog-notice').textContent=String(message||'')};
  function setPlayTab(refs, tab) {
    if (!refs || !refs.tabs || !refs.panes) return;
    const next = String(tab || 'request');

    refs.tabs.forEach((btn) => {
      const active = btn.dataset.tab === next;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
      btn.tabIndex=active?0:-1;
    });

    refs.panes.forEach((pane) => {
      const active = pane.dataset.pane === next;
      pane.classList.toggle('active', active);
      pane.hidden=!active;
      pane.setAttribute('aria-hidden', active ? 'false' : 'true');
    });
  }

  function getHeaderMap(headers) {
    const out = {};
    if (!headers || typeof headers.forEach !== 'function') return out;
    try {
      headers.forEach((value, key) => {
        if(!/^(authorization|cookie|set-cookie|x-api-key)$/i.test(key))out[String(key)] = String(value);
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
      if(controller.signal.aborted||activeRequest!==controller)return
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

  function initCopyButtons(){
    for(const [id,target] of [['copyEndpoint','apiEndpoint'],['copyResponse','apiResponseContent'],['copyHeaders','apiHeadersContent']]){
      document.getElementById(id).addEventListener('click',async()=>{try{await navigator.clipboard.writeText(document.getElementById(target).textContent);notice('Copiado.')}catch{notice('No se pudo copiar. Selecciona el texto manualmente.')}})
    }
  }
  async function init(){
    const apiContent = document.getElementById('apiContent');
    if (!apiContent) return;

    initCopyButtons();

    let settings;
    try {
      const [catalogResponse,specResponse]=await Promise.all([
        fetch('/v1/api/catalog',{credentials:'same-origin',redirect:'error'}),
        fetch('/openapi.json',{credentials:'same-origin',redirect:'error'})
      ]);
      if(!catalogResponse.ok||!specResponse.ok)throw new Error('No se pudo cargar el catálogo');
      const envelope=await catalogResponse.json(),spec=await specResponse.json(),catalog=envelope.data;
      if(!envelope.success||!Array.isArray(catalog?.products))throw new Error('Catálogo inválido');
      const items=new Map((catalog.categories||[]).flatMap(c=>c.items).map(i=>[i.operationId,i]));
      settings={categories:catalog.products.map(product=>({
        ...product,items:product.operations.flatMap(id=>{
          const item=items.get(id);
          const operation=item&&spec.paths?.[item.versionedPath]?.[item.method.toLowerCase()];
          return operation?[{...item,desc:item.description,contract:{...operation,path:item.versionedPath,method:item.method},status:item.availability}]:[];
        })
      })).filter(p=>p.items.length)};
    }catch(e){
      apiContent.replaceChildren();
      const message=document.createElement('p');message.textContent='No se pudo cargar el catálogo.';
      const retry=document.createElement('button');retry.type='button';retry.className='portal-button secondary';retry.textContent='Reintentar';retry.onclick=()=>location.reload();
      apiContent.append(message,retry);return;
    }finally{apiContent.setAttribute('aria-busy','false')}
    if(!settings.categories.length){apiContent.textContent='No hay operaciones configuradas.';return}
    apiContent.replaceChildren();
    apiContent.classList.add('melodia-product-catalog');
    const products=settings.categories;
    const operations=products.flatMap(p=>p.items);
    const element=(tag,cls,value)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(value!==undefined)node.textContent=value;return node};
    const intro=element('section','catalog-intro');
    const eyebrow=element('p','catalog-eyebrow','DEVELOPER PLATFORM');
    const heading=element('h1','','Catálogo de APIs');
    const sub=element('p','catalog-muted','Explora operaciones por producto, consulta su contrato y prueba una solicitud cuando estés listo.');
    const metrics=element('div','catalog-metrics');
    for(const [number,label] of [[products.length,'Productos'],[operations.length,'Operaciones configuradas'],[operations.filter(i=>i.schemaStatus==='specific').length,'Contratos específicos']]){
      const metric=element('div','catalog-metric');metric.append(element('strong','',String(number)),element('span','',label));metrics.append(metric);
    }
    intro.append(eyebrow,heading,sub,metrics,element('p','catalog-muted','Configurado no significa verificado en vivo. No se muestran las operaciones retenidas.'));
    const toolbar=element('div','catalog-toolbar');
    function select(label,options){
      const wrap=element('label','catalog-filter');wrap.append(element('span','',label));
      const input=element('select','form-select');for(const [value,title] of options)input.append(new Option(title,value));wrap.append(input);toolbar.append(wrap);return input;
    }
    const productFilter=select('Producto',[['all','Todos'],...products.map(p=>[p.id,p.name])]);
    const methodFilter=select('Método',[['all','Todos'],['GET','GET'],['POST','POST']]);
    const outputFilter=select('Respuesta',[['all','Todos'],['json','JSON'],['binary','Archivo o multimedia']]);
    const counter=element('p','catalog-muted');counter.setAttribute('role','status');counter.setAttribute('aria-live','polite');
    const results=element('div','catalog-results');
    apiContent.append(intro,toolbar,counter,results);
    const searchInput=document.getElementById('searchInput'),clearSearch=document.getElementById('clearSearch');
    const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    function render(){
      const query=norm(searchInput?.value).trim();let count=0;
      results.replaceChildren();
      for(const product of products){
        if(productFilter.value!=='all'&&product.id!==productFilter.value)continue;
        const items=product.items.filter(item=>{
          const types=item.responseTypes||[];
          const output=outputFilter.value;
          return (methodFilter.value==='all'||item.method===methodFilter.value)
            &&(output==='all'||(output==='json'?types.includes('application/json'):types.some(t=>t!=='application/json')))
            &&(!query||norm([product.name,item.name,item.desc,item.versionedPath,item.operationId].join(' ')).includes(query));
        });
        if(!items.length)continue;
        count+=items.length;
        const section=element('section','catalog-product');section.id='product-'+product.id;
        const top=element('div','catalog-product-head'),name=element('h2','',product.name);
        top.append(name,element('span','catalog-muted',items.length+' operaciones'));
        section.append(top,element('p','catalog-muted',product.description));
        const grid=element('div','catalog-operation-grid');
        for(const item of items){
          const card=element('article','catalog-operation');
          const row=element('div','catalog-op-top');row.append(element('span','catalog-method method-'+item.method.toLowerCase(),item.method),element('span','catalog-muted',item.credits===0?'Sin coste':item.credits+' crédito(s)'));
          const path=element('code','catalog-path',item.versionedPath);
          const actions=element('div','catalog-op-actions');
          const open=element('button','btn get-api-btn','Ver y probar');open.type='button';open.dataset.apiPath=item.path;
          const share=element('button','btn catalog-share','Copiar enlace');share.type='button';
          share.onclick=async()=>{try{const url=new URL('/apis',location.origin);url.searchParams.set('operation',item.operationId);await navigator.clipboard.writeText(url.href);notice('Enlace copiado','success')}catch{notice('No se pudo copiar','error')}};
          actions.append(open,share);
          card.append(row,element('h3','',item.name),element('p','catalog-muted',item.desc),path,element('p','catalog-schema',item.schemaStatus==='specific'?'Contrato específico · Salud sin verificar':'Contrato genérico · Salud sin verificar'),actions);
          grid.append(card);
        }
        section.append(grid);results.append(section);
      }
      counter.textContent=count+' de '+operations.length+' operaciones';
      if(!count)results.append(element('p','catalog-empty','No hay resultados. Cambia los filtros o la búsqueda.'));
      if(clearSearch){clearSearch.style.opacity=query?'1':'0';clearSearch.style.pointerEvents=query?'auto':'none'}
    }
    [productFilter,methodFilter,outputFilter].forEach(input=>input.addEventListener('change',render));
    searchInput?.addEventListener('input',render);
    clearSearch?.addEventListener('click',()=>{searchInput.value='';searchInput.focus();render()});
    const hash=location.hash.slice(1);
    if(hash.startsWith('product-')&&products.some(p=>'product-'+p.id===hash))productFilter.value=hash.slice(8);
    render();

    // Opening documentation never executes a billable operation.
    const modalEl=document.getElementById('apiResponseModal');
    document.getElementById('closePlayground').onclick=()=>modalEl.close();
    modalEl.addEventListener('close',()=>{
      const old=activeRequest;activeRequest=null;old?.abort();clearPreview();
    });
    document.addEventListener('click',event=>{
      const button=event.target.closest('.get-api-btn');
      if(!button)return;
      const item=settings.categories.flatMap(c=>c.items).find(i=>i.path===button.dataset.apiPath);
      if(!item?.contract)return;
      const previousFocus=button;modalEl.addEventListener('close',()=>previousFocus.focus(),{once:true});
      const byId=id=>document.getElementById(id);
      const refs={label:byId('apiResponseModalLabel'),desc:byId('apiResponseModalDesc'),content:byId('apiResponseContent'),container:byId('responseContainer'),endpoint:byId('apiEndpoint'),spinner:byId('apiResponseLoading'),queryInputContainer:byId('apiQueryInputContainer'),submitBtn:byId('submitQueryBtn'),cancelBtn:byId('cancelApiBtn'),headers:byId('apiHeadersContent'),tabs:Array.from(document.querySelectorAll('#apiPlayTabs .play-tab')),panes:Array.from(document.querySelectorAll('.playground-pane'))};
      refs.tabs.forEach((btn,i)=>{
        btn.onclick=()=>setPlayTab(refs,btn.dataset.tab||'request');
        btn.onkeydown=e=>{const keys=['ArrowLeft','ArrowRight','Home','End'];if(!keys.includes(e.key))return;e.preventDefault();const n=e.key==='Home'?0:e.key==='End'?refs.tabs.length-1:(i+(e.key==='ArrowRight'?1:-1)+refs.tabs.length)%refs.tabs.length;refs.tabs[n].click();refs.tabs[n].focus()};
      });
      setPlayTab(refs,'request');
      document.getElementById('playground-notice').textContent='';
      refs.label.textContent=item.name;
      refs.desc.textContent=item.desc||'';
      const example=byId('apiExampleContent');
      const data=item.contract.responses?.[200]?.content?.['application/json']?.example;
      example.textContent=data?JSON.stringify(data,null,2):'No hay ejemplo específico publicado. Consulta el esquema de OpenAPI.';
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
        const schema=p.schema||{};
        const input=document.createElement(Array.isArray(schema.enum)?'select':'input');
        input.id='play-query-'+i;input.className=input.tagName==='SELECT'?'form-select':'form-control';input.required=!!p.required;input.autocomplete='off';
        if(input.tagName==='SELECT'){
          input.append(new Option(p.required?'Seleccionar':'Predeterminado',''));
          for(const value of schema.enum)input.append(new Option(String(value),String(value)));
        }else if(schema.type==='integer'||schema.type==='number'){
          input.type='number';input.step=schema.type==='integer'?'1':'any';
          if(schema.minimum!==undefined)input.min=String(schema.minimum);
          if(schema.maximum!==undefined)input.max=String(schema.maximum);
        }else input.maxLength=Math.min(schema.maxLength||8192,8192);
        input.placeholder=String(p.example??schema.default??'');
        if(p.example!==undefined)input.value=String(p.example);
        if(p.description)input.title=String(p.description);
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
      const build=(snippet=false)=>window.MelodiaPlayground.request(item.contract,Object.fromEntries([...fields].map(([name,input])=>[name,input.value])),editor?.value||'',file?.files?.[0]||(snippet&&file?new File([],'input.bin'):null),location.origin);
      const snippetPanel=document.createElement('div');snippetPanel.className='catalog-snippet';
      const language=document.createElement('select');language.className='form-select';language.setAttribute('aria-label','Lenguaje del ejemplo');
      for(const [id,name] of [['curl','cURL'],['node','Node.js'],['python','Python (requests)']])language.append(new Option(name,id));
      const code=document.createElement('pre');code.className='code-block';code.textContent='Completa los parámetros para generar un ejemplo.';
      const update=()=>{try{code.textContent=window.MelodiaPlayground[language.value](build(true))}catch(e){code.textContent=e.message}};
      language.addEventListener('change',update);
      const copy=document.createElement('button');copy.type='button';copy.className='btn btn-outline-secondary';copy.textContent='Copiar código';
      copy.onclick=async()=>{try{await navigator.clipboard.writeText(window.MelodiaPlayground[language.value](build(true)));error.textContent='Ejemplo copiado (sin clave real).'}catch(e){error.textContent=e.message}};
      for(const input of fields.values())input.addEventListener('input',update);
      editor?.addEventListener('input',update);
      file?.addEventListener('change',update);
      snippetPanel.append(language,code,copy);refs.queryInputContainer.appendChild(snippetPanel);update();
      refs.submitBtn.textContent='Ejecutar solicitud';refs.submitBtn.onclick=()=>{
        try{error.textContent='';handleApiRequest(build(),refs,item.name)}catch(e){error.textContent=e.message;setPlayTab(refs,'request')}
      };
      refs.cancelBtn.onclick=()=>activeRequest?.abort();
      renderHeadersDump(refs,{request:{method:item.method,url:item.versionedPath,headers:{}},response:{}});
      modalEl.showModal();
    });

    const initial=new URLSearchParams(location.search).get('operation');
    if(initial){
      productFilter.value='all';render();
      const item=operations.find(i=>i.operationId===initial);
      const button=item&&[...results.querySelectorAll('.get-api-btn')].find(b=>b.dataset.apiPath===item.path);
      if(button)button.click();
      else notice('Operación no disponible en el catálogo actual','error');
    }
  }
  init().catch(()=>notice('No se pudo inicializar el catálogo.'))
})();
