(function () {
  const el = id => document.getElementById(id)
  const notice = message => { el('notice').textContent = message }
  let checkoutIntent = null
  let pendingCheckout = null
  async function api(url, options = {}) {
    const response = await fetch(url, { credentials: 'same-origin', redirect:'error', ...options })
    const data = await response.json()
    if (!response.ok || data.success === false || data.status === false) throw new Error([data.error?.message || data.error || 'No se pudo completar la solicitud',data.error?.hint,data.meta?.requestId?'Request ID: '+data.meta.requestId:null].filter(Boolean).join(' · '))
    return data.data ?? data.result
  }
  function text(tag, value) { const node = document.createElement(tag); node.textContent = value; return node }
  function action(label, onClick) { const button = text('button', label); button.type = 'button'; button.className = 'secondary'; button.addEventListener('click', () => run(button, onClick)); return button }
  async function run(button, fn) { button.disabled = true; try { await fn() } catch (error) { notice(error.message) } finally { button.disabled = false } }
  async function load() {
    el('overview').setAttribute('aria-busy', 'true')
    try {
      const [projects, keys, usage, billing] = await Promise.all([api('/v1/projects'), api('/v1/keys'), api('/v1/usage'), api('/me/billing')])
      el('plan').textContent = billing.plan?.name || 'Free'
      el('credits').textContent = Number(billing.usage?.count || 0).toLocaleString()
      el('limit').textContent = billing.plan?.monthlyRequestLimit == null ? 'Sin límite' : Number(billing.plan.monthlyRequestLimit).toLocaleString()
      const previousProject=el('history-project').value
      el('history-project').replaceChildren(new Option('Todos mis proyectos',''))
      for(const p of projects)el('history-project').append(new Option(p.name,p.id))
      if(projects.some(p=>p.id===previousProject))el('history-project').value=previousProject
      el('projects').replaceChildren()
      el('key-project').replaceChildren(new Option('Cuenta completa', ''))
      for (const project of projects) {
        const row = document.createElement('li'); row.append(text('span', project.name), action('Archivar', async () => {
          await api('/v1/projects/' + encodeURIComponent(project.id), { method: 'DELETE' }); notice('Proyecto archivado y claves revocadas.'); await load()
        })); el('projects').append(row); el('key-project').append(new Option(project.name, project.id))
      }
      if (!projects.length) el('projects').append(text('li', 'Crea tu primer proyecto para separar sus credenciales.'))
      el('keys').replaceChildren()
      for (const key of keys) {
        const row = document.createElement('li'); const info = text('span', key.label || 'Sin nombre')
        info.append(text('small', (key.prefix || '') + '… · ' + (key.scopes || ['*']).join(', ') + (key.revokedAt ? ' · Revocada' : ' · Activa')))
        row.append(info)
        if (!key.revokedAt) row.append(action('Revocar', async () => { await api('/v1/keys/' + encodeURIComponent(key.id), { method: 'DELETE' }); notice('Clave revocada.'); await load() }))
        el('keys').append(row)
      }
      if (!keys.length) el('keys').append(text('li', 'Todavía no tienes claves.'))
      el('usage').replaceChildren()
      const states = { charged: 'Completada', released: 'Error o cancelación', reserved: 'En curso' }
      for (const operation of usage.operations) {
        const row = document.createElement('tr')
        for (const value of [operation.endpoint, states[operation.state] || operation.state, operation.requests, operation.credits, operation.average_ms + ' ms']) row.append(text('td', String(value)))
        el('usage').append(row)
      }
      if (!usage.operations.length) { const row = document.createElement('tr'); const cell = text('td', 'El consumo aparecerá después de tu primera solicitud.'); cell.colSpan = 5; row.append(cell); el('usage').append(row) }
    } catch (error) { notice(error.message + '. Puedes actualizar para volver a intentarlo.') }
    finally { el('overview').setAttribute('aria-busy', 'false') }
  }
  el('project-form').addEventListener('submit', event => {
    event.preventDefault(); run(event.submitter, async () => { await api('/v1/projects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: el('project-name').value }) }); event.target.reset(); notice('Proyecto creado.'); await load() })
  })
  el('key-form').addEventListener('submit', event => {
    event.preventDefault(); run(event.submitter, async () => {
      const body = { label: el('key-label').value, scopes: Array.from(el('key-scope').selectedOptions,o=>o.value) }
      if(body.scopes.includes('*'))body.scopes=['*']
      if (el('key-project').value) body.projectId = el('key-project').value
      const key = await api('/v1/keys', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      el('secret').value = key.secret; el('new-secret').hidden = false; el('secret').focus(); notice('Clave creada. Guárdala antes de ocultarla.'); await load()
    })
  })
  el('copy-secret').addEventListener('click', () => run(el('copy-secret'), async () => { await navigator.clipboard.writeText(el('secret').value); notice('Clave copiada.') }))
  el('hide-secret').addEventListener('click', () => { el('secret').value = ''; el('new-secret').hidden = true; notice('Clave ocultada. Si no la guardaste, revócala y crea otra.'); el('key-label').focus() })
  let historySequence=0
  async function loadHistory(){
    const seq=++historySequence
    const body=el('history'),msg=el('history-notice')
    body.setAttribute('aria-busy','true')
    msg.textContent='Consultando historial…'
    const query=new URLSearchParams({limit:'25'})
    if(el('history-project').value)query.set('projectId',el('history-project').value)
    try{
      const result=await api('/v1/usage/requests?'+query)
      if(seq!==historySequence)return
      body.replaceChildren()
      const states={charged:'Completada',released:'Liberada',reserved:'Reservada'}
      for(const item of result.items||[]){
        const row=document.createElement('tr')
        const credits=item.creditsReserved?item.creditsReserved+' reservados':String(item.creditsUsed)
        for(const value of [new Date(item.createdAt).toLocaleString(),(item.method?item.method+' ':'')+item.endpoint,states[item.state]||item.state,item.status??'—',item.durationMs==null?'—':item.durationMs+' ms',credits])row.append(text('td',String(value)))
        const requestCell=document.createElement('td')
        if(item.requestId){const code=text('code',item.requestId);requestCell.append(code,action('Copiar',async()=>{await navigator.clipboard.writeText(item.requestId);msg.textContent='Request ID copiado.'}))}
        else requestCell.textContent='—'
        row.append(requestCell);body.append(row)
      }
      if(!result.items?.length){const row=document.createElement('tr'),cell=text('td','No hay reservas en este período.');cell.colSpan=7;row.append(cell);body.append(row)}
      msg.textContent=(result.items?.length||0)+' registros'
    }catch(error){
      if(seq===historySequence){body.replaceChildren();const row=document.createElement('tr'),cell=text('td','Historial no disponible.');cell.colSpan=7;row.append(cell);body.append(row);msg.textContent=error.message}
    }finally{if(seq===historySequence)body.setAttribute('aria-busy','false')}
  }
  el('history-project').addEventListener('change',loadHistory)
  el('refresh-history').addEventListener('click',()=>run(el('refresh-history'),loadHistory))
  el('refresh').addEventListener('click', () => run(el('refresh'), async()=>{await load();await loadHistory()}))
  el('paid-plan').addEventListener('change', () => { checkoutIntent = null })
  el('checkout').addEventListener('click', () => run(el('checkout'), async () => {
    if (pendingCheckout) { location.assign(pendingCheckout); return }
    checkoutIntent ||= crypto.randomUUID()
    const checkout = await api('/me/billing/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': checkoutIntent }, body: JSON.stringify({ planId: el('paid-plan').value }) })
    const target = new URL(checkout.url)
    if (target.hostname !== 'checkout.stripe.com') throw new Error('Enlace de pago invalido')
    location.assign(target.toString())
  }))
  el('billing-portal').addEventListener('click', () => run(el('billing-portal'), async () => {
    const portal = await api('/me/billing/portal', { method: 'POST' }); const target = new URL(portal.url)
    if (target.hostname !== 'billing.stripe.com') throw new Error('Enlace de facturacion invalido')
    location.assign(target.toString())
  }))
  async function loadPayments() {
    try {
      const config = await api('/me/billing/availability')
      if (config.pendingCheckout && new URL(config.pendingCheckout).hostname === 'checkout.stripe.com') {
        pendingCheckout = config.pendingCheckout
        el('checkout').textContent = 'Reanudar pago pendiente'
      }
      el('billing-state').textContent = config.enabled ? 'El pago se completa en Stripe. Tu plan se actualiza al confirmarse la suscripción.' : 'Los pagos todavía no están habilitados. Tu plan actual sigue disponible.'
      el('paid-plan').replaceChildren(...config.plans.map(plan => new Option(plan.name, plan.id)))
      el('checkout').disabled = !config.enabled || !config.plans.length
      el('billing-portal').disabled = !config.enabled || !config.hasSubscription
    } catch { el('billing-state').textContent = 'No se pudo consultar la facturación. Actualiza la página para reintentar.' }
  }
  load().then(loadHistory); loadPayments()
})()
