const test = require('node:test')
const assert = require('node:assert/strict')
const Stripe = require('stripe')
const { createStripeBilling } = require('../src/lib/stripeBilling')
const { createFixture } = require('./fixture.cjs')

const webhookSecret = 'whsec_integration_only'
const publicBaseUrl = 'https://billing.example.test'

async function setup(t) {
  const fixture = await createFixture(t)
  await fixture.pool.query("UPDATE api_plans SET stripe_price_id = 'price_pro_server', active = TRUE WHERE id = 'pro'")
  const stripe = new Stripe('sk_test_fixture_no_network')
  const state = {
    subscription: {
      id: 'sub_alice', object: 'subscription', customer: 'cus_alice', status: 'active',
      metadata: { userId: fixture.userId, planId: 'pro' },
      current_period_start: Math.floor(Date.now() / 1000) - 60,
      current_period_end: Math.floor(Date.now() / 1000) + 86400,
      cancel_at_period_end: false,
      items: { data: [{ id: 'si_alice', price: { id: 'price_pro_server' } }] }
    },
    checkoutRequests: [], retrieveRequests: []
  }
  stripe.subscriptions.retrieve = async (id) => {
    state.retrieveRequests.push(id)
    assert.equal(id, state.subscription.id)
    return structuredClone(state.subscription)
  }
  stripe.checkout.sessions.create = async (params, options) => {
    state.checkoutRequests.push({ params, options })
    return { id: 'cs_fixture', url: 'https://checkout.stripe.com/c/pay/cs_fixture' }
  }
  stripe.billingPortal.sessions.create = async () => { throw new Error('Unexpected portal request') }
  const billing = createStripeBilling({ stripe, transaction: fixture.transaction, read: fixture.read, webhookSecret, publicBaseUrl })
  return { ...fixture, stripe, state, billing }
}

function event(f, { id = 'evt_subscription', created = 100, type = 'customer.subscription.updated', object } = {}) {
  const payload = Buffer.from(JSON.stringify({
    id, object: 'event', type, created,
    data: { object: object || { ...f.state.subscription, status: 'canceled', metadata: { userId: f.otherUserId, planId: 'free' } } }
  }))
  const signature = f.stripe.webhooks.generateTestHeaderString({ payload: payload.toString(), secret: webhookSecret })
  return { payload, signature }
}

async function deliver(f, details) {
  const { payload, signature } = event(f, details)
  return f.billing.webhook(payload, signature)
}

async function subscription(f) {
  const result = await f.pool.query('SELECT * FROM user_subscriptions WHERE user_id = $1', [f.userId])
  return result.rows[0]
}

async function eventCount(f, id) {
  const result = await f.pool.query('SELECT count(*)::integer AS n FROM billing_webhook_events WHERE provider = $1 AND event_id = $2', ['stripe', id])
  return result.rows[0].n
}

test('webhooks reject bad signatures and parsed JSON without recording or granting a subscription', async (t) => {
  const f = await setup(t)
  const signed = event(f)
  await assert.rejects(async () => f.billing.webhook(signed.payload, 't=1,v1=wrong'))
  await assert.rejects(async () => f.billing.webhook(JSON.parse(signed.payload), signed.signature))
  assert.equal(await subscription(f), undefined)
  assert.equal(await eventCount(f, 'evt_subscription'), 0)
})

test('a valid webhook uses the canonical Stripe subscription instead of the event payload user or plan', async (t) => {
  const f = await setup(t)
  await deliver(f)
  const row = await subscription(f)
  assert.equal(row.plan_id, 'pro')
  assert.equal(row.status, 'active')
  assert.equal(row.provider_customer_id, 'cus_alice')
  assert.equal(row.provider_subscription_id, 'sub_alice')
  assert.equal(row.provider_price_id, 'price_pro_server')
  assert.equal(Number(row.provider_event_created), 100)
  assert.equal(new Date(row.current_period_end).getTime(), f.state.subscription.current_period_end * 1000)
  assert.equal((await f.pool.query('SELECT count(*)::integer AS n FROM user_subscriptions WHERE user_id = $1', [f.otherUserId])).rows[0].n, 0)
  assert.equal(await eventCount(f, 'evt_subscription'), 1)
})

test('concurrent and subsequent duplicate deliveries record one event and never reapply it', async (t) => {
  const f = await setup(t)
  await Promise.all(Array.from({ length: 6 }, () => deliver(f, { id: 'evt_duplicate', created: 200 })))
  assert.equal(await eventCount(f, 'evt_duplicate'), 1)
  assert.equal((await subscription(f)).status, 'active')
  f.state.subscription.status = 'canceled'
  await deliver(f, { id: 'evt_duplicate', created: 200 })
  assert.equal((await subscription(f)).status, 'active')
  assert.equal(await eventCount(f, 'evt_duplicate'), 1)
})

test('an older event cannot overwrite a newer subscription state', async (t) => {
  const f = await setup(t)
  f.state.subscription.status = 'canceled'
  await deliver(f, { id: 'evt_new', created: 300, type: 'customer.subscription.deleted' })
  f.state.subscription.status = 'active'
  await deliver(f, { id: 'evt_old', created: 299 })
  const row = await subscription(f)
  assert.equal(row.status, 'canceled')
  assert.equal(Number(row.provider_event_created), 300)
  assert.equal(await eventCount(f, 'evt_old'), 1)
})

test('checkout completion and invoice payment retrieve canonical subscription state', async (t) => {
  const f = await setup(t)
  await deliver(f, { id: 'evt_checkout', created: 100, type: 'checkout.session.completed', object: { id: 'cs_signed', subscription: 'sub_alice', metadata: { userId: f.otherUserId, planId: 'free' } } })
  assert.equal((await subscription(f)).plan_id, 'pro')
  f.state.subscription.status = 'past_due'
  await deliver(f, { id: 'evt_invoice', created: 101, type: 'invoice.paid', object: { id: 'in_signed', subscription: 'sub_alice', parent: { subscription_details: { subscription: 'sub_alice' } }, paid: true } })
  assert.equal((await subscription(f)).status, 'past_due')
  assert.equal(await eventCount(f, 'evt_invoice'), 1)
})

test('a past due subscription cannot grant an active paid entitlement', async (t) => {
  const f = await setup(t)
  f.state.subscription.status = 'past_due'
  await deliver(f)
  const row = await subscription(f)
  assert.equal(row.status, 'past_due')
  assert.equal(row.status === 'active' && row.plan_id === 'pro', false)
})

test('checkout sends the database price and scoped idempotency key to Stripe', async (t) => {
  const f = await setup(t)
  await f.billing.checkout({ userId: f.userId, planId: 'pro', idempotencyKey: 'purchase-123', priceId: 'price_attacker', successUrl: 'https://attacker.test' })
  assert.equal(f.state.checkoutRequests.length, 1)
  const { params, options } = f.state.checkoutRequests[0]
  assert.equal(params.mode, 'subscription')
  assert.deepEqual(params.line_items, [{ price: 'price_pro_server', quantity: 1 }])
  assert.equal(params.subscription_data.metadata.userId, f.userId)
  assert.equal(params.subscription_data.metadata.planId, 'pro')
  assert.ok(params.success_url.startsWith(publicBaseUrl + '/'))
  assert.ok(params.cancel_url.startsWith(publicBaseUrl + '/'))
  assert.equal(typeof options.idempotencyKey, 'string')
  assert.ok(options.idempotencyKey.includes('purchase-123'))
})

test('checkout rejects a missing idempotency key before creating a Stripe session', async (t) => {
  const f = await setup(t)
  await assert.rejects(async () => f.billing.checkout({ userId: f.userId, planId: 'pro' }))
  assert.equal(f.state.checkoutRequests.length, 0)
})

test('checkout rejects inactive, nonexistent and unconfigured plans', async (t) => {
  const f = await setup(t)
  await f.pool.query("UPDATE api_plans SET active = FALSE WHERE id = 'pro'")
  await assert.rejects(async () => f.billing.checkout({ userId: f.userId, planId: 'pro', idempotencyKey: 'inactive' }))
  await assert.rejects(async () => f.billing.checkout({ userId: f.userId, planId: 'missing', idempotencyKey: 'missing' }))
  await f.pool.query("UPDATE api_plans SET active = TRUE, stripe_price_id = NULL WHERE id = 'pro'")
  await assert.rejects(async () => f.billing.checkout({ userId: f.userId, planId: 'pro', idempotencyKey: 'unconfigured' }))
  assert.equal(f.state.checkoutRequests.length, 0)
})

test('checkout idempotency keys distinguish users and plans', async (t) => {
  const f = await setup(t)
  await f.billing.checkout({ userId: f.userId, planId: 'pro', idempotencyKey: 'same-client-key' })
  await f.billing.checkout({ userId: f.otherUserId, planId: 'pro', idempotencyKey: 'same-client-key' })
  assert.notEqual(f.state.checkoutRequests[0].options.idempotencyKey, f.state.checkoutRequests[1].options.idempotencyKey)
})

test('a failed subscription write rolls back event registration so the same event can be retried', async (t) => {
  const f = await setup(t)
  f.state.subscription.metadata.userId = 'nonexistent-fixture-user'
  await assert.rejects(async () => deliver(f, { id: 'evt_retry' }))
  assert.equal(await eventCount(f, 'evt_retry'), 0)
  assert.equal(await subscription(f), undefined)
  f.state.subscription.metadata.userId = f.userId
  await deliver(f, { id: 'evt_retry' })
  assert.equal((await subscription(f)).status, 'active')
  assert.equal(await eventCount(f, 'evt_retry'), 1)
})

test('reconciliation revokes paid access when canonical Stripe state becomes past due', async (t) => {
  const f = await setup(t)
  await deliver(f)
  f.state.subscription.status = 'past_due'
  await f.billing.reconcile({ userId: f.userId })
  assert.equal((await subscription(f)).status, 'past_due')
})

test('checkout rejects another purchase while the user has an active subscription', async t => {
  const f = await setup(t)
  await deliver(f)
  await assert.rejects(f.billing.checkout({ userId: f.userId, planId: 'pro', idempotencyKey: 'another-purchase' }), error => error.statusCode === 409)
  assert.equal(f.state.checkoutRequests.length, 0)
  assert.equal((await subscription(f)).provider_subscription_id, 'sub_alice')
})

test('a second pending checkout with a different key is rejected for the same user', async t => {
  const f = await setup(t)
  await f.billing.checkout({ userId: f.userId, planId: 'pro', idempotencyKey: 'first-intent' })
  await assert.rejects(f.billing.checkout({ userId: f.userId, planId: 'pro', idempotencyKey: 'second-intent' }), error => error.statusCode === 409)
  assert.equal(f.state.checkoutRequests.length, 1)
  assert.equal((await f.pool.query('SELECT count(*)::integer AS n FROM billing_checkout_intents WHERE user_id=$1 AND closed_at IS NULL', [f.userId])).rows[0].n, 1)
})

test('concurrent checkout attempts with different keys create only one pending purchase per user', async t => {
  const f = await setup(t)
  const results = await Promise.allSettled(['intent-a', 'intent-b'].map(idempotencyKey => f.billing.checkout({ userId: f.userId, planId: 'pro', idempotencyKey })))
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
  const rejected = results.find(result => result.status === 'rejected')
  assert.equal(rejected.reason.statusCode, 409)
  assert.equal(f.state.checkoutRequests.length, 1)
  assert.equal((await f.pool.query('SELECT count(*)::integer AS n FROM billing_checkout_intents WHERE user_id=$1 AND closed_at IS NULL', [f.userId])).rows[0].n, 1)
})

test('reusing a checkout key with a different plan returns 422 without another Stripe session', async t => {
  const f = await setup(t)
  await f.pool.query("INSERT INTO api_plans(id,name,stripe_price_id,active) VALUES('enterprise','Enterprise','price_enterprise_server',TRUE)")
  await f.billing.checkout({ userId: f.userId, planId: 'pro', idempotencyKey: 'reused-key' })
  await assert.rejects(f.billing.checkout({ userId: f.userId, planId: 'enterprise', idempotencyKey: 'reused-key' }), error => error.statusCode === 422)
  assert.equal(f.state.checkoutRequests.length, 1)
  assert.equal(f.state.checkoutRequests[0].params.line_items[0].price, 'price_pro_server')
})

test('a canceled old subscription cannot overwrite a different current active subscription even with a later event timestamp', async t => {
  const f = await setup(t)
  await deliver(f, { id: 'evt_current_subscription', created: 100 })
  f.state.subscription.id = 'sub_old_alice'
  f.state.subscription.status = 'canceled'
  f.state.subscription.current_period_start -= 86400
  await deliver(f, { id: 'evt_old_subscription_canceled', created: 200, type: 'customer.subscription.deleted' })
  const actual = await subscription(f)
  assert.equal(actual.provider_subscription_id, 'sub_alice')
  assert.equal(actual.status, 'active')
  assert.equal(actual.plan_id, 'pro')
  assert.equal(await eventCount(f, 'evt_old_subscription_canceled'), 1)
})

test('reconciliation paginates past 100 subscriptions and retrieves the identity of every user', async t => {
  const f = await setup(t)
  const count = 121
  await f.pool.query(`INSERT INTO users(id,email,name,password_algo,password_salt,password_hash)
    SELECT 'many-'||lpad(n::text,3,'0'),'many-'||n||'@integration.test','Many '||n,'fixture','salt','hash'
    FROM generate_series(1,$1::integer) n`, [count])
  await f.pool.query(`INSERT INTO user_subscriptions(user_id,plan_id,status,current_period_start,current_period_end,provider,
    provider_customer_id,provider_subscription_id,provider_price_id)
    SELECT id,'pro','active',now()-interval '1 minute',now()+interval '1 day','stripe',
      'cus_'||id,'sub_'||id,'price_pro_server' FROM users WHERE id LIKE 'many-%'`)
  const identities = new Set()
  f.stripe.subscriptions.retrieve = async id => {
    const userId = id.slice(4)
    assert.match(userId, /^many-\d{3}$/)
    assert.equal(identities.has(userId), false)
    identities.add(userId)
    return { ...structuredClone(f.state.subscription), id, customer: 'cus_' + userId, metadata: { userId, planId: 'pro' }, status: 'past_due' }
  }
  const result = await f.billing.reconcile()
  assert.equal(result.updated, count)
  assert.equal(identities.size, count)
  assert.equal((await f.pool.query("SELECT count(*)::integer AS n FROM user_subscriptions WHERE user_id LIKE 'many-%' AND status='past_due'")).rows[0].n, count)
})
