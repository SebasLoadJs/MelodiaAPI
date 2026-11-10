const crypto = require('node:crypto')
const Stripe = require('stripe')
const { query, tx } = require('./db')
const { invalidatePlanCaches } = require('./billing')

function fail(message, statusCode = 400) { return Object.assign(new Error(message), { statusCode }) }
function createStripeBilling({ stripe, transaction = tx, read = query,
  webhookSecret = process.env.STRIPE_WEBHOOK_SECRET, publicBaseUrl = process.env.PUBLIC_BASE_URL,
  enabled = stripe ? true : process.env.STRIPE_ENABLED === '1' } = {}) {
  // Injected clients are for isolated tests; production requires explicit enablement.
  if (!stripe && process.env.STRIPE_SECRET_KEY) stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { maxNetworkRetries: 2, timeout: 15_000 })
  function configured() {
    if (!enabled || !stripe || !webhookSecret || !publicBaseUrl) throw fail('Facturacion no configurada', 503)
    const url = new URL(publicBaseUrl)
    if (url.protocol !== 'https:' && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') throw fail('PUBLIC_BASE_URL requiere HTTPS', 503)
  }

  async function checkout({ userId, planId, idempotencyKey }) {
    configured()
    if (!userId || !planId || typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(idempotencyKey)) throw fail('Idempotency-Key requerida')
    const plan = (await read('SELECT id,stripe_price_id FROM api_plans WHERE id=$1 AND active=TRUE', [planId])).rows[0]
    if (!plan?.stripe_price_id) throw fail('Plan no disponible para pagos', 409)
    const base = publicBaseUrl.replace(/\/$/, '')
    const payload = { mode: 'subscription', line_items: [{ price: plan.stripe_price_id, quantity: 1 }],
      client_reference_id: userId, subscription_data: { metadata: { userId, planId } },
      success_url: base + '/developers?checkout=complete', cancel_url: base + '/developers?checkout=canceled' }
    const intent = await transaction(async client => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['checkout:' + userId])
      const previous = (await client.query('SELECT * FROM billing_checkout_intents WHERE user_id=$1 AND intent_key=$2', [userId, idempotencyKey])).rows[0]
      if (previous) {
        if (previous.plan_id !== planId) throw fail('Idempotency-Key reutilizada con otro plan', 422)
        return previous
      }
      const current = (await client.query("SELECT provider_customer_id,status,provider_status FROM user_subscriptions WHERE user_id=$1 AND provider='stripe'", [userId])).rows[0]
      const terminal = current && (current.provider_status ? ['canceled', 'incomplete_expired'].includes(current.provider_status) : current.status === 'canceled')
      if (current && !terminal) throw fail('Ya tienes una suscripcion. Gestiona los cambios desde el portal de facturacion.', 409)
      const pending = (await client.query('SELECT 1 FROM billing_checkout_intents WHERE user_id=$1 AND closed_at IS NULL', [userId])).rowCount
      if (pending) throw fail('Tienes un pago pendiente. Reanuda ese pago antes de crear otro.', 409)
      if (current?.provider_customer_id) payload.customer = current.provider_customer_id
      await client.query(`INSERT INTO billing_checkout_intents(user_id,intent_key,plan_id,payload)
        VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`, [userId, idempotencyKey, planId, payload])
      const row = (await client.query('SELECT * FROM billing_checkout_intents WHERE user_id=$1 AND intent_key=$2', [userId, idempotencyKey])).rows[0]
      if (row.plan_id !== planId) throw fail('Idempotency-Key reutilizada con otro plan', 422)
      return row
    })
    if (intent.session_url) return { id: intent.session_id, url: intent.session_url }
    const key = `melodia-${crypto.createHash('sha256').update(userId).digest('hex').slice(0, 24)}-${idempotencyKey}`
    const session = await stripe.checkout.sessions.create(intent.payload, { idempotencyKey: key })
    if (!session.id || !/^https:\/\/checkout\.stripe\.com\//.test(session.url || '')) throw fail('Respuesta de pago invalida', 502)
    await read(`UPDATE billing_checkout_intents SET session_id=$3,session_url=$4,completed_at=now()
      WHERE user_id=$1 AND intent_key=$2`, [userId, idempotencyKey, session.id, session.url])
    return { id: session.id, url: session.url }
  }

  async function applySubscription(client, subscription, eventCreated = 0) {
    const userId = subscription.metadata?.userId
    if (userId) {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['subscription:' + userId])
      subscription = await stripe.subscriptions.retrieve(subscription.id)
      if (subscription.metadata?.userId !== userId) throw fail('Identidad de suscripcion inconsistente', 422)
    }
    const priceId = subscription.items?.data?.[0]?.price?.id
    const plan = (await client.query('SELECT id FROM api_plans WHERE stripe_price_id=$1', [priceId])).rows[0]
    if (!userId || !plan) throw fail('Suscripcion sin usuario o precio reconocido', 422)
    const existing = (await client.query('SELECT provider_subscription_id,status,current_period_start FROM user_subscriptions WHERE user_id=$1 FOR UPDATE', [userId])).rows[0]
    if (existing?.provider_subscription_id && existing.provider_subscription_id !== subscription.id) {
      // A notification from an old canceled subscription must not revoke the
      // current subscription. Only a newer active subscription can replace it.
      const incomingStart = subscription.current_period_start ?? subscription.items?.data?.[0]?.current_period_start
      const previousStart = existing.current_period_start ? new Date(existing.current_period_start).getTime() / 1000 : 0
      if (!['active', 'trialing'].includes(subscription.status) || Number(incomingStart || 0) < previousStart) return null
    }
    const start = subscription.current_period_start ?? subscription.items?.data?.[0]?.current_period_start
    const end = subscription.current_period_end ?? subscription.items?.data?.[0]?.current_period_end
    const status = ['active', 'trialing'].includes(subscription.status) ? 'active'
      : subscription.status === 'past_due' ? 'past_due' : subscription.status === 'canceled' ? 'canceled' : 'expired'
    if (status === 'active' && !Number.isSafeInteger(end)) throw fail('Suscripcion activa sin periodo valido', 422)
    const result = await client.query(`INSERT INTO user_subscriptions(user_id,plan_id,status,current_period_start,current_period_end,
      cancel_at_period_end,provider,provider_customer_id,provider_subscription_id,provider_price_id,provider_event_created,provider_status)
      VALUES($1,$2,$3,$4,$5,$6,'stripe',$7,$8,$9,$10,$11)
      ON CONFLICT(user_id) DO UPDATE SET plan_id=EXCLUDED.plan_id,status=EXCLUDED.status,
      current_period_start=EXCLUDED.current_period_start,current_period_end=EXCLUDED.current_period_end,
      cancel_at_period_end=EXCLUDED.cancel_at_period_end,provider='stripe',provider_customer_id=EXCLUDED.provider_customer_id,
      provider_subscription_id=EXCLUDED.provider_subscription_id,provider_price_id=EXCLUDED.provider_price_id,
      provider_event_created=GREATEST(user_subscriptions.provider_event_created,EXCLUDED.provider_event_created),provider_status=EXCLUDED.provider_status,updated_at=now()
      WHERE $10=0 OR user_subscriptions.provider_event_created <= $10 RETURNING user_id`,
    [userId, plan.id, status, start ? new Date(start * 1000) : null, end ? new Date(end * 1000) : null,
      !!subscription.cancel_at_period_end, typeof subscription.customer === 'string' ? subscription.customer : subscription.customer?.id,
      subscription.id, priceId, eventCreated, subscription.status])
    return result.rowCount ? userId : null
  }

  async function webhook(raw, signature) {
    configured()
    if (!Buffer.isBuffer(raw)) throw fail('Se requiere el cuerpo original de Stripe')
    let event
    try { event = stripe.webhooks.constructEvent(raw, signature, webhookSecret) } catch { throw fail('Firma Stripe invalida') }
    const object = event.data?.object
    const subscriptionId = event.type.startsWith('customer.subscription.') ? object?.id
      : object?.subscription || object?.parent?.subscription_details?.subscription
    const supported = ['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted',
      'checkout.session.completed', 'invoice.paid', 'invoice.payment_failed'].includes(event.type)
    const canonical = supported && subscriptionId ? await stripe.subscriptions.retrieve(subscriptionId) : null
    const userId = await transaction(async client => {
      const claimed = await client.query(`INSERT INTO billing_webhook_events(provider,event_id,event_type)
        VALUES('stripe',$1,$2) ON CONFLICT DO NOTHING RETURNING event_id`, [event.id, event.type])
      if (!claimed.rowCount) return null
      if (['checkout.session.completed', 'checkout.session.expired'].includes(event.type)) {
        await client.query('UPDATE billing_checkout_intents SET closed_at=now() WHERE session_id=$1', [object.id])
      }
      return canonical ? applySubscription(client, canonical, event.created) : null
    })
    if (userId) invalidatePlanCaches({ userId })
    return { received: true }
  }

  async function portal({ userId }) {
    configured()
    const subscription = (await read('SELECT provider_customer_id FROM user_subscriptions WHERE user_id=$1 AND provider=\'stripe\'', [userId])).rows[0]
    if (!subscription?.provider_customer_id) throw fail('No tienes una suscripcion Stripe', 404)
    return stripe.billingPortal.sessions.create({ customer: subscription.provider_customer_id, return_url: publicBaseUrl.replace(/\/$/, '') + '/developers' })
  }

  async function reconcile({ userId = null } = {}) {
    configured()
    let cursor = ''
    let updated = 0
    while (true) {
      const subscriptions = (await read(`SELECT user_id,provider_subscription_id FROM user_subscriptions
        WHERE provider='stripe' AND provider_subscription_id IS NOT NULL AND ($1::text IS NULL OR user_id=$1)
        AND user_id>$2 ORDER BY user_id LIMIT 100`, [userId, cursor])).rows
      if (!subscriptions.length) break
      for (const row of subscriptions) {
        await transaction(client => applySubscription(client, { id: row.provider_subscription_id, metadata: { userId: row.user_id } }))
        invalidatePlanCaches({ userId: row.user_id })
        updated += 1
        cursor = row.user_id
      }
    }
    let checkoutUpdated = 0
    let unresolved = 0
    cursor = ''
    while (true) {
      const intents = (await read(`SELECT user_id,intent_key,session_id FROM billing_checkout_intents
        WHERE closed_at IS NULL AND ($1::text IS NULL OR user_id=$1) AND user_id>$2 ORDER BY user_id LIMIT 100`, [userId, cursor])).rows
      if (!intents.length) break
      for (const intent of intents) {
        cursor = intent.user_id
        if (!intent.session_id) { unresolved += 1; continue }
        const session = await stripe.checkout.sessions.retrieve(intent.session_id)
        if (session.status === 'complete' && session.subscription) {
          const subscriptionId = typeof session.subscription === 'string' ? session.subscription : session.subscription.id
          await transaction(async client => {
            await applySubscription(client, { id: subscriptionId, metadata: { userId: intent.user_id } })
            await client.query('UPDATE billing_checkout_intents SET closed_at=now() WHERE user_id=$1 AND intent_key=$2', [intent.user_id, intent.intent_key])
          })
          invalidatePlanCaches({ userId: intent.user_id })
          checkoutUpdated += 1
        } else if (session.status === 'expired') {
          await read('UPDATE billing_checkout_intents SET closed_at=now() WHERE user_id=$1 AND intent_key=$2', [intent.user_id, intent.intent_key])
          checkoutUpdated += 1
        }
      }
    }
    return { updated, checkoutUpdated, unresolved }
  }
  return { checkout, webhook, portal, reconcile }
}

module.exports = { createStripeBilling }
