(function () {
  const el = id => document.getElementById(id)
  const notice = message => { el('notice').textContent = message }
  let checkoutIntent = null
  let pendingCheckout = null
  async function api(url, options = {}) {
    const response = await fetch(url, { credentials: 'same-origin', ...options })
    const data = await response.json()
    if (!response.ok || data.success === false || data.status === false) throw new Error(data.error?.message || data.error || 'No se pudo completar la solicitud')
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
      const body = { label: el('key-label').value, scopes: [el('key-scope').value] }
      if (el('key-project').value) body.projectId = el('key-project').value
      const key = await api('/v1/keys', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      el('secret').value = key.secret; el('new-secret').hidden = false; el('secret').focus(); notice('Clave creada. Guárdala antes de ocultarla.'); await load()
    })
  })
  el('copy-secret').addEventListener('click', () => run(el('copy-secret'), async () => { await navigator.clipboard.writeText(el('secret').value); notice('Clave copiada.') }))
  el('hide-secret').addEventListener('click', () => { el('secret').value = ''; el('new-secret').hidden = true; notice('Clave ocultada. Si no la guardaste, revócala y crea otra.'); el('key-label').focus() })
  el('refresh').addEventListener('click', () => run(el('refresh'), load))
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
  load(); loadPayments()
})()
