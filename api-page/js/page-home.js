(function(){
 const el=id=>document.getElementById(id)
 const text=(tag,value)=>{const n=document.createElement(tag);n.textContent=String(value??'');return n}
 async function load(path){
  const response=await fetch(path,{credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(8000)})
  if(!response.ok)throw Error('HTTP '+response.status)
  return response.json()
 }
 async function catalog(){
  try{
   const response=await load('/v1/api/catalog'),data=response.data
   if(!response.success||!Array.isArray(data?.products)||!Array.isArray(data.categories))throw Error('Invalid catalog')
   const operations=data.categories.flatMap(c=>c.items||[])
   el('home-products').textContent=String(data.products.length)
   el('home-operations').textContent=String(operations.length)
   el('home-contracts').textContent=String(operations.filter(i=>i.schemaStatus==='specific').length)
   el('catalog-notice').textContent='Configurado no significa verificado en vivo. Consulta la disponibilidad de cada operación.'
   const grid=el('home-product-grid');grid.replaceChildren()
   for(const p of data.products){
    const article=document.createElement('article')
    const detail=text('span',p.endpoints+' operaciones · '+(p.credits.min===p.credits.max?p.credits.min:p.credits.min+'–'+p.credits.max)+' crédito(s)')
    detail.className='product-detail'
    const anchor=text('a','Explorar producto →');anchor.href='/apis#product-'+encodeURIComponent(p.id)
    article.append(text('h3',p.name),text('p',p.description),detail,anchor)
    grid.append(article)
   }
   if(!data.products.length)grid.append(text('p','No hay productos configurados.'))
  }catch{
   el('catalog-notice').textContent='No se pudo consultar el catálogo. No hay cifras verificadas.'
   el('home-product-grid').replaceChildren(text('p','Catálogo temporalmente no disponible.'))
  }finally{el('catalog-metrics').setAttribute('aria-busy','false')}
 }
 function safeLink(value){try{const url=new URL(value,location.origin);return url.origin===location.origin||url.protocol==='https:'&&!url.username&&!url.password?url.href:null}catch{return null}}
 async function status(){
  const box=el('homeBroadcasts')
  try{
   const response=await load('/status.json'),data=response.result
   if(!data)throw Error('No status')
   const checked=Object.values(data.services||{}).filter(s=>s&&s.lastCheckedAt)
   el('home-status-note').textContent=checked.length?checked.length+' servicios con comprobaciones registradas. Consulta el monitor para detalles.':'Sin comprobaciones registradas. Consulta el monitor.'
   box.replaceChildren()
   for(const b of (Array.isArray(data.broadcasts)?data.broadcasts:[]).slice(0,6)){
    const a=document.createElement('article')
    a.append(text('h3',b.title||'Anuncio'),text('p',b.body||''))
    const url=b.href&&safeLink(b.href)
    if(url){const link=text('a','Más información');link.href=url;a.append(link)}
    box.append(a)
   }
   if(!box.children.length)box.append(text('p','No hay anuncios.'))
  }catch{box.replaceChildren(text('p','Anuncios temporalmente no disponibles.'))}
 }
 async function account(){
  try{const r=await load('/me');const role=r.result?.role||r.user?.role||r.role||r.data?.role
   if(role==='owner'||role==='developer')el('staff-links').hidden=false
   if(role!=='owner'){for(const a of el('staff-links').querySelectorAll('a[href="/owner"],a[href="/settings"]'))a.hidden=true}
  }catch{}
 }
 el('copy-example').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(el('quickstart-code').textContent);el('copy-notice').textContent='Ejemplo copiado. Configura tus variables de entorno.'}catch{el('copy-notice').textContent='Selecciona el código para copiarlo manualmente.'}})
 catalog();status();account()
})()
