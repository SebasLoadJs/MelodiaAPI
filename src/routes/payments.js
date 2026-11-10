const { z } = require('zod')
const { query } = require('../lib/db')
module.exports = function registerPayments(app, billing) {
  const authenticated = (req, res, next) => req.webSession?.uid ? next() : res.status(401).json({ status: false, error: 'Sesión de cuenta requerida' })
  app.get('/me/billing/availability', authenticated, async (req, res) => {
    const plans = (await query('SELECT id,name FROM api_plans WHERE active=TRUE AND stripe_price_id IS NOT NULL ORDER BY sort_order')).rows
    const subscription = (await query("SELECT 1 FROM user_subscriptions WHERE user_id=$1 AND provider='stripe'", [req.webSession.uid])).rowCount > 0
    const pending = (await query('SELECT session_url FROM billing_checkout_intents WHERE user_id=$1 AND closed_at IS NULL AND session_url IS NOT NULL LIMIT 1', [req.webSession.uid])).rows[0]
    return res.json({ status: true, result: { enabled: process.env.STRIPE_ENABLED === '1' && !!process.env.STRIPE_SECRET_KEY && !!process.env.STRIPE_WEBHOOK_SECRET, plans, hasSubscription: subscription, pendingCheckout: pending?.session_url || null } })
  })
  app.post('/me/billing/checkout', authenticated, async (req, res) => {
    const parsed = z.object({ planId: z.string().min(1).max(80) }).strict().safeParse(req.body)
    if (!parsed.success) return res.status(400).json({ status: false, error: 'Plan invalido' })
    return res.json({ status: true, result: await billing.checkout({ userId: req.webSession.uid, planId: parsed.data.planId, idempotencyKey: req.get('Idempotency-Key') }) })
  })
  app.post('/me/billing/portal', authenticated, async (req, res) => res.json({ status: true, result: await billing.portal({ userId: req.webSession.uid }) }))
}
