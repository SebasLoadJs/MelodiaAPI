const { query } = require('./db')

function monthStartDate(d = new Date()) {
  const y = d.getUTCFullYear()
  const m = d.getUTCMonth()
  const dt = new Date(Date.UTC(y, m, 1, 0, 0, 0))
  return dt.toISOString().slice(0, 10) // YYYY-MM-DD
}

async function listPlans() {
  const opts = arguments.length >= 1 && arguments[0] && typeof arguments[0] === 'object' ? arguments[0] : {}
  const activeOnly = !!opts.activeOnly

  const r = await query(
    `SELECT id, name, description, currency, price_cents, monthly_request_limit, active, sort_order
       FROM api_plans
      WHERE ($1::bool IS FALSE OR active = TRUE)
      ORDER BY sort_order ASC, price_cents ASC, id ASC`,
    [activeOnly]
  )
  return r.rows.map((p) => ({
    id: String(p.id),
    name: String(p.name),
    description: p.description ? String(p.description) : null,
    currency: String(p.currency || 'USD'),
    priceCents: Number(p.price_cents || 0),
    monthlyRequestLimit: (p.monthly_request_limit === null || typeof p.monthly_request_limit === 'undefined')
      ? null
      : Number(p.monthly_request_limit),
    active: typeof p.active === 'boolean' ? !!p.active : true,
    sortOrder: Number(p.sort_order || 0)
  }))
}

async function getUserSubscription(userId) {
  const uid = String(userId || '')
  if (!uid) return null
  const r = await query(
    `SELECT user_id, plan_id, status, current_period_start, current_period_end, cancel_at_period_end
       FROM user_subscriptions
      WHERE user_id = $1
      LIMIT 1`,
    [uid]
  )
  if (!r.rowCount) return null
  const s = r.rows[0]
  return {
    userId: String(s.user_id),
    planId: String(s.plan_id),
    status: String(s.status || 'active'),
    currentPeriodStart: s.current_period_start ? new Date(s.current_period_start).toISOString() : null,
    currentPeriodEnd: s.current_period_end ? new Date(s.current_period_end).toISOString() : null,
    cancelAtPeriodEnd: !!s.cancel_at_period_end
  }
}

async function getPlanById(planId) {
  const pid = String(planId || '')
  if (!pid) return null
  const r = await query(
    `SELECT id, name, description, currency, price_cents, monthly_request_limit, active, sort_order
       FROM api_plans
      WHERE id = $1
      LIMIT 1`,
    [pid]
  )
  if (!r.rowCount) return null
  const p = r.rows[0]
  return {
    id: String(p.id),
    name: String(p.name),
    description: p.description ? String(p.description) : null,
    currency: String(p.currency || 'USD'),
    priceCents: Number(p.price_cents || 0),
    monthlyRequestLimit: (p.monthly_request_limit === null || typeof p.monthly_request_limit === 'undefined')
      ? null
      : Number(p.monthly_request_limit),
    active: typeof p.active === 'boolean' ? !!p.active : true,
    sortOrder: Number(p.sort_order || 0)
  }
}

async function getEffectivePlan(userId) {
  const s = await getUserSubscription(userId)
  if (!s) return await getPlanById('free')

  // Expired
  if (s.currentPeriodEnd) {
    const endMs = new Date(s.currentPeriodEnd).getTime()
    if (Number.isFinite(endMs) && Date.now() > endMs) {
      return await getPlanById('free')
    }
  }

  if (String(s.status || '') !== 'active') return await getPlanById('free')
  const p = await getPlanById(s.planId)
  return p || (await getPlanById('free'))
}

async function setUserPlan({ userId, planId, periodEnd }) {
  const uid = String(userId || '')
  const pid = String(planId || '')
  if (!uid || !pid) throw new Error('Bad Request')

  const plan = await getPlanById(pid)
  if (!plan) throw new Error('Plan not found')

  const end = periodEnd ? new Date(periodEnd) : null
  if (end && Number.isNaN(end.getTime())) throw new Error('periodEnd invalido')

  await query(
    `INSERT INTO user_subscriptions (
       user_id, plan_id, status,
       current_period_start, current_period_end,
       cancel_at_period_end,
       updated_at
     )
     VALUES ($1,$2,'active', now(), $3, FALSE, now())
     ON CONFLICT (user_id) DO UPDATE SET
       plan_id = EXCLUDED.plan_id,
       status = 'active',
       current_period_start = EXCLUDED.current_period_start,
       current_period_end = EXCLUDED.current_period_end,
       cancel_at_period_end = FALSE,
       updated_at = now()`,
    [uid, pid, end]
  )

  return { userId: uid, planId: pid, currentPeriodEnd: end ? end.toISOString() : null }
}

async function getMonthlyUsage(userId, opts = {}) {
  const uid = String(userId || '')
  if (!uid) return { monthStart: monthStartDate(), count: 0 }

  const ms = opts.monthStart ? String(opts.monthStart) : monthStartDate()
  const r = await query(
    `SELECT COALESCE(count, 0)::int AS c
       FROM api_usage_monthly_user
      WHERE user_id = $1 AND month_start = $2::date
      LIMIT 1`,
    [uid, ms]
  )
  return { monthStart: ms, count: Number((r.rows[0] && r.rows[0].c) || 0) }
}

async function bumpMonthlyUsage({ userId, apiKeyId }) {
  const uid = String(userId || '')
  if (!uid) return null

  const ms = monthStartDate()

  const u = await query(
    `INSERT INTO api_usage_monthly_user (month_start, user_id, count, updated_at)
     VALUES ($1::date, $2, 1, now())
     ON CONFLICT (month_start, user_id)
     DO UPDATE SET count = api_usage_monthly_user.count + 1,
                   updated_at = now()
     RETURNING count`,
    [ms, uid]
  )

  const kid = apiKeyId ? String(apiKeyId) : ''
  let keyCount = null
  if (kid) {
    const k = await query(
      `INSERT INTO api_usage_monthly_key (month_start, user_id, api_key_id, count, updated_at)
       VALUES ($1::date, $2, $3, 1, now())
       ON CONFLICT (month_start, user_id, api_key_id)
       DO UPDATE SET count = api_usage_monthly_key.count + 1,
                     updated_at = now()
       RETURNING count`,
      [ms, uid, kid]
    ).catch(() => null)

    if (k && k.rowCount) {
      keyCount = Number(k.rows[0].count || 0)
    }
  }

  const count = Number(u.rows[0].count || 0)
  return { monthStart: ms, count, keyCount }
}

module.exports = {
  monthStartDate,
  listPlans,
  getPlanById,
  getUserSubscription,
  getEffectivePlan,
  setUserPlan,
  getMonthlyUsage,
  bumpMonthlyUsage
}
