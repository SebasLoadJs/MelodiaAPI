const { query } = require('./db')

function positiveNumber(value, fallback, min = 1, max = Number.MAX_SAFE_INTEGER) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, Math.floor(parsed)))
}

const planCache = new Map()
const effectivePlanCache = new Map()
const PLAN_CACHE_TTL_MS = positiveNumber(process.env.PLAN_CACHE_TTL_MS, 30_000, 1000)
const EFFECTIVE_PLAN_CACHE_TTL_MS = positiveNumber(process.env.EFFECTIVE_PLAN_CACHE_TTL_MS, 10_000, 1000)
const PLAN_CACHE_MAX = positiveNumber(process.env.PLAN_CACHE_MAX, 5000, 100, 100_000)

function invalidatePlanCaches({ planId = null, userId = null, all = false } = {}) {
  if (all) {
    planCache.clear()
    effectivePlanCache.clear()
    return
  }

  if (planId !== null && typeof planId !== 'undefined') {
    planCache.delete(String(planId))
    // We do not keep a reverse index from plans to subscribers. Clearing this
    // small, short-lived cache makes quota/price changes effective immediately.
    effectivePlanCache.clear()
  }
  if (userId !== null && typeof userId !== 'undefined') {
    effectivePlanCache.delete(String(userId))
  }
}

async function cached(map, key, ttlMs, fn) {
  const now = Date.now()
  const hit = map.get(key)
  if (hit && hit.expiresAt > now) return await hit.value
  if (hit) map.delete(key)

  if (map.size >= PLAN_CACHE_MAX && !map.has(key)) {
    const oldest = map.keys().next().value
    if (typeof oldest !== 'undefined') map.delete(oldest)
  }

  const promise = Promise.resolve().then(fn)
  map.set(key, { value: promise, expiresAt: now + ttlMs })
  try {
    return await promise
  } catch (error) {
    const current = map.get(key)
    if (current && current.value === promise) map.delete(key)
    throw error
  }
}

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
  return await cached(planCache, pid, PLAN_CACHE_TTL_MS, async () => {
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
  })
}

async function getEffectivePlan(userId) {
  const uid = String(userId || '')
  if (!uid) return await getPlanById('free')

  return await cached(effectivePlanCache, uid, EFFECTIVE_PLAN_CACHE_TTL_MS, async () => {
    const s = await getUserSubscription(uid)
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
  })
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

  invalidatePlanCaches({ userId: uid })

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

  const kid = apiKeyId ? String(apiKeyId) : ''
  const usage = await query(
    `WITH user_usage AS (
       INSERT INTO api_usage_monthly_user (month_start, user_id, count, updated_at)
       VALUES ($1::date, $2, 1, now())
       ON CONFLICT (month_start, user_id)
       DO UPDATE SET count = api_usage_monthly_user.count + 1,
                     updated_at = now()
       RETURNING count
     ), key_usage AS (
       INSERT INTO api_usage_monthly_key (month_start, user_id, api_key_id, count, updated_at)
       SELECT $1::date, $2, $3, 1, now()
        WHERE NULLIF($3, '') IS NOT NULL
       ON CONFLICT (month_start, user_id, api_key_id)
       DO UPDATE SET count = api_usage_monthly_key.count + 1,
                     updated_at = now()
       RETURNING count
     )
     SELECT (SELECT count FROM user_usage) AS user_count,
            (SELECT count FROM key_usage) AS key_count`,
    [ms, uid, kid]
  )

  const row = usage.rows[0] || {}
  const count = Number(row.user_count || 0)
  const keyCount = row.key_count === null || typeof row.key_count === 'undefined'
    ? null
    : Number(row.key_count || 0)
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
  bumpMonthlyUsage,
  invalidatePlanCaches
}
