const { z } = require('zod')
const apiKeys = require('../lib/apiKeys')
const billing = require('../lib/billing')
const { createProjects } = require('../lib/projects')
const { createUsageAccounting } = require('../lib/usageAccounting')

module.exports = function registerDevelopers(app, { projects = createProjects(), usage = createUsageAccounting() } = {}) {
  app.get('/v1/projects', async (req, res) => {
    const uid = req.apiAuth?.userId
    if (!uid) return res.status(401).json({ status: false, error: 'Autenticacion requerida' })
    const list = await projects.list(uid)
    return res.json({ result: req.apiAuth.projectId ? list.filter(project => project.id === req.apiAuth.projectId) : list })
  })
  app.post('/v1/projects', async (req, res) => {
    const uid = req.apiAuth?.userId
    if (!uid) return res.status(401).json({ status: false, error: 'Autenticacion requerida' })
    if (req.apiAuth.projectId) return res.status(403).json({ status: false, error: 'Requiere una clave de cuenta o sesion' })
    const parsed = z.object({ name: z.string().trim().min(1).max(80) }).strict().safeParse(req.body)
    if (!parsed.success) return res.status(400).json({ status: false, error: 'Nombre de proyecto invalido' })
    return res.status(201).json({ result: await projects.create(uid, parsed.data.name) })
  })
  app.delete('/v1/projects/:id', async (req, res) => {
    const uid = req.apiAuth?.userId
    if (req.apiAuth?.via !== 'session') return res.status(403).json({ status: false, error: 'Requiere sesion de cuenta' })
    const removed = await projects.archive(uid, req.params.id)
    return res.status(removed ? 200 : 404).json({ status: removed, result: { archived: removed } })
  })
  app.get('/v1/usage', async (req, res) => {
    const uid = req.apiAuth?.userId
    if (!uid) return res.status(401).json({ status: false, error: 'Autenticacion requerida' })
    const projectId = req.apiAuth.projectId || req.query.projectId || null
    if (projectId && !(await projects.list(uid)).some(project => project.id === projectId)) return res.status(404).json({ status: false, error: 'Proyecto no encontrado' })
    return res.json({ result: { monthStart: billing.monthStartDate(), plan: await billing.getEffectivePlan(uid), operations: await usage.summary(uid, projectId) } })
  })
  app.get('/v1/usage/requests', async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store')
    const uid = req.apiAuth?.userId
    if (!uid) return res.status(401).json({ status:false,errorCode:'API_KEY_REQUIRED',error:'Autenticacion requerida' })
    const parsed = z.object({projectId:z.string().uuid().optional(),limit:z.string().regex(/^(?:[1-9]|[1-4][0-9]|50)$/).transform(Number).optional()}).strict().safeParse(req.query)
    if (!parsed.success) return res.status(400).json({status:false,errorCode:'INVALID_PARAMETER',error:'Filtros invalidos'})
    const bound = req.apiAuth.projectId || null
    if (bound && parsed.data.projectId && parsed.data.projectId !== bound) return res.status(404).json({status:false,error:'Proyecto no encontrado'})
    const projectId = bound || parsed.data.projectId || null
    try {
      if (projectId && !(await projects.list(uid)).some(project => project.id === projectId)) return res.status(404).json({status:false,error:'Proyecto no encontrado'})
      const items = await usage.recent(uid, projectId, parsed.data.limit || 25)
      return res.json({result:{coverage:'admitted-reservations',windowDays:30,items}})
    } catch {
      return res.status(503).json({status:false,error:'Historial no disponible'})
    }
  })
  app.get('/v1/keys', async (req, res) => {
    if (req.apiAuth?.via !== 'session' || req.webSession?.role === 'developer') return res.status(403).json({ status: false, error: 'Requiere una cuenta con permiso de gestionar claves' })
    return res.json({ result: await apiKeys.listKeys(req.apiAuth.userId) })
  })
  app.post('/v1/keys', async (req, res) => {
    if (req.apiAuth?.via !== 'session' || req.webSession?.role === 'developer') return res.status(403).json({ status: false, error: 'Requiere una cuenta con permiso de gestionar claves' })
    const parsed = z.object({ label: z.string().max(60).optional(), projectId: z.string().uuid().optional(), scopes: z.array(z.string()).min(1).max(20).optional() }).strict().safeParse(req.body)
    if (!parsed.success) return res.status(400).json({ status: false, error: 'Datos de clave invalidos' })
    return res.status(201).json({ result: await apiKeys.createKey(req.apiAuth.userId, parsed.data) })
  })
  app.delete('/v1/keys/:id', async (req, res) => {
    if (req.apiAuth?.via !== 'session' || req.webSession?.role === 'developer') return res.status(403).json({ status: false, error: 'Requiere una cuenta con permiso de gestionar claves' })
    const revoked = await apiKeys.revokeKey(req.apiAuth.userId, req.params.id)
    return res.status(revoked ? 200 : 404).json({ status: revoked, result: { revoked } })
  })
}
