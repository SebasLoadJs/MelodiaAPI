const crypto = require('node:crypto')
const { query, tx } = require('../lib/db')
const { jobInput, taskRoutes } = require('../lib/jobInputs')
const commercial = require('../lib/commercialPolicy')
const { createUsageAccounting } = require('../lib/usageAccounting')
const { buildSelfApiUrl } = require('../lib/apiUrlAuth')
const { pipeline } = require('node:stream/promises')
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

module.exports = function registerJobs(app, { queue, storage, read = query, transaction = tx, usage = createUsageAccounting() }) {
  app.post('/v1/jobs', async (req, res) => {
    const parsed = jobInput.safeParse(req.body)
    if (!parsed.success) return res.status(400).json({ status: false, error: 'Trabajo o parametros invalidos' })
    if (!commercial.approved(taskRoutes[parsed.data.kind])) return commercial.blockedResponse(res)
    if (!req.apiAuth?.userId || !req.usageReservation) return res.status(401).json({ status: false, error: 'Autenticacion requerida' })
    if (!queue || !await queue.available()) return res.status(503).json({ status: false, error: 'Workers no disponibles' })
    const id = crypto.randomUUID()
    await transaction(async client => {
      await client.query("SELECT pg_advisory_xact_lock(hashtext('melodia-jobs-admission'))")
      const pending = (await client.query("SELECT count(*)::int AS total,count(*) FILTER(WHERE user_id=$1)::int AS own FROM api_jobs WHERE state IN ('queued','active')", [req.apiAuth.userId])).rows[0]
      if (pending.total >= Number(process.env.JOB_QUEUE_MAX || 128) || pending.own >= Number(process.env.JOB_USER_MAX || 10)) {
        throw Object.assign(new Error('Cola de trabajos llena'), { statusCode: 503 })
      }
      await client.query(`INSERT INTO api_jobs(id,user_id,api_key_id,project_id,reservation_id,kind,input)
      VALUES($1,$2,$3,$4,$5,$6,$7)`, [id, req.apiAuth.userId, req.apiAuth.apiKeyId, req.apiAuth.projectId,
      req.usageReservation.id, parsed.data.kind, parsed.data.input])
    })
    req.deferUsageSettlement = true
    try { await queue.enqueue(id) } catch (error) {
      await read("UPDATE api_jobs SET state='failed',error_code='QUEUE_UNAVAILABLE',completed_at=now() WHERE id=$1", [id])
      await usage.settle(req.usageReservation.id)
      throw error
    }
    return res.status(202).json({ result: { id, kind: parsed.data.kind, state: 'queued' }, meta: { creditsUsed: 0, creditsReserved: req.usageReservation.credits } })
  })
  app.get('/v1/jobs/:id', async (req, res) => {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(404).json({ status: false, error: 'Trabajo no encontrado' })
    const job = (await read(`SELECT id,kind,state,result,file_id,error_code,api_key_id FROM api_jobs
      WHERE id=$1 AND user_id=$2 AND ($3::text IS NULL OR project_id=$3) AND expires_at>now()`, [req.params.id, req.apiAuth?.userId, req.apiAuth?.projectId])).rows[0]
    if (!job) return res.status(404).json({ status: false, error: 'Trabajo no encontrado' })
    const result = { id: job.id, kind: job.kind, state: job.state, result: job.result, error: job.error_code }
    if (job.file_id) result.fileUrl = buildSelfApiUrl(req, '/v1/files/' + job.file_id)
    return res.json({ result })
  })
  app.delete('/v1/jobs/:id', async (req, res) => {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(404).json({ status: false, error: 'Trabajo no encontrado' })
    const job = (await read(`UPDATE api_jobs SET state='canceled',completed_at=now() WHERE id=$1 AND user_id=$2
      AND ($3::text IS NULL OR project_id=$3) AND state IN ('queued','active') RETURNING reservation_id`,
    [req.params.id, req.apiAuth?.userId, req.apiAuth?.projectId])).rows[0]
    if (!job) return res.status(404).json({ status: false, error: 'Trabajo no encontrado o finalizado' })
    await usage.settle(job.reservation_id)
    if (queue) await queue.cancel(req.params.id).catch(() => {})
    return res.json({ result: { canceled: true } })
  })
  app.get('/v1/files/:id', async (req, res) => {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(404).json({ status: false, error: 'Archivo no encontrado' })
    const file = (await read(`SELECT f.object_key,f.mime_type,f.bytes FROM api_job_files f JOIN api_jobs j ON j.id=f.job_id
      WHERE f.id=$1 AND j.user_id=$2 AND f.expires_at>now() AND ($3::text IS NULL OR j.project_id=$3)`,
    [req.params.id, req.apiAuth?.userId, req.apiAuth?.projectId])).rows[0]
    if (!file) return res.status(404).json({ status: false, error: 'Archivo no encontrado o caducado' })
    res.setHeader('Content-Type', file.mime_type)
    res.setHeader('Content-Length', file.bytes)
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('Content-Disposition', 'attachment')
    await pipeline(await storage.read(file.object_key), res)
  })
}
