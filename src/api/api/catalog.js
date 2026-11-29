'use strict'

const settings = require('../../settings.json')
const { visibleCategories } = require('../../lib/commercialPolicy')

function categoryId(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

function publicCategory(category) {
  const items = Array.isArray(category.items) ? category.items : []
  return {
    id: categoryId(category.name),
    name: String(category.name || ''),
    items: items.map(item => ({
      name: String(item.name || ''),
      description: String(item.desc || ''),
      path: String(item.path || ''),
      ...(item.method ? { method: item.method } : {}),
      status: String(item.status || 'unknown').toLowerCase(),
      params: item.params && typeof item.params === 'object' ? { ...item.params } : {}
    }))
  }
}

module.exports = function (app) {
  app.get('/api/categories', (req, res) => {
    const result = visibleCategories(settings.categories).map(category => {
      const value = publicCategory(category)
      return { id: value.id, name: value.name, endpoints: value.items.length }
    })
    return res.json({ status: true, result })
  })

  app.get('/api/catalog', (req, res) => {
    const requested = categoryId(req.query && req.query.category)
    const categories = visibleCategories(settings.categories)
      .map(publicCategory)
      .filter(category => !requested || category.id === requested)
    const endpoints = categories.reduce((total, category) => total + category.items.length, 0)
    return res.json({
      status: true,
      result: {
        name: settings.name,
        version: settings.version,
        endpoints,
        categories
      }
    })
  })
}

module.exports.categoryId = categoryId
