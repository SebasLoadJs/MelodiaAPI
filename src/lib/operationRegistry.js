'use strict'
const settings = require('../settings.json')
const commercial = require('./commercialPolicy')
const { creditsFor } = require('./usageAccounting')
const freeDiscovery = new Set(['/api/status','/api/catalog','/api/categories'])
const legacyPost = new Set(['/tools/upload','/tools/whatmusic','/imagecreator/quote'])
function categoryId(name) {
  return String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}
const productRules = [
  ['music-catalog', /^\/search\/(?:local-(?:tracks|artists|albums)|music-(?:recordings|artists|albums|track|artist|album|isrc)|itunes-)/],
  ['anime-catalog', /^\/anime\//],
  ['radio-directory', /^\/search\/radio-/],
  ['open-knowledge', /^\/search\/(?:wikidata|scientific-works|doi)/],
  ['geography', /^\/search\/local-(?:city|cities|country|countries)$/],
  ['entertainment-catalog', /^\/search\/(?:local-(?:films|series|books|entity)|movies?|tv-|books?|book-isbn|games?)/],
  ['document-processing', /^\/tools\/(?:pdf-|office-pdf|ocr)/],
  ['media-processing', /^\/tools\/(?:image-|audio-|video-thumbnail|remove-background)/],
  ['speech', /^\/tools\/(?:tts-|text-to-speech)/],
  ['web-extraction', /^\/tools\/(?:html-|feed-parse|scrape-source)/],
  ['stickers', /^\/imagecreator\/(?:(?:sticker|brat)(?:-animated)?)$/],
  ['image-generation', /^\/imagecreator\//]
]
const catalog = (settings.categories || []).flatMap(category => (category.items || []).map(item => {
  const legacyPath = item.path.split('?')[0]
  const scope = legacyPath.split('/')[1]
  return Object.freeze({
    ...item, category: category.name, categoryId: categoryId(category.name),
    legacyPath, versionedPath: '/v1' + legacyPath,
    operationId: legacyPath.slice(1).replace(/[^a-zA-Z0-9]+/g, '_'),
    productId: productRules.find(([, pattern]) => pattern.test(legacyPath))?.[0] || categoryId(category.name),
    method: String(item.method || (legacyPost.has(legacyPath) ? 'POST' : 'GET')).toUpperCase(),
    scope
  })
}))
const byPath = new Map(catalog.map(item => [item.legacyPath, item]))
function readCreditWeights(env=process.env) {
  const weights = JSON.parse(env.API_CREDIT_WEIGHTS || '{}')
  if (!weights || typeof weights !== 'object' || Array.isArray(weights)) throw new Error('Invalid API_CREDIT_WEIGHTS')
  for (const key of Object.keys(weights)) creditsFor(key, weights)
  return weights
}
function describe(item, { env=process.env, weights=readCreditWeights(env) }={}) {
  const eligible = commercial.approved(item.legacyPath, env)
  return {
    operationId:item.operationId, productId:item.productId, method:item.method,
    versionedPath:item.versionedPath, scope:item.scope,
    credits:freeDiscovery.has(item.legacyPath)?0:creditsFor(item.legacyPath, weights),
    availability:eligible?'configured':'unavailable',
    health:'unknown',
    verification:{kind:'not-probed',checkedAt:null}
  }
}
function queryParameters(item) {
  const secretNames=new Set(['apikey','api_key','api-key','x-api-key','media_token'])
  return [...new Set(new URL(item.path,'https://example.invalid').searchParams.keys())]
    .filter(name=>!secretNames.has(name.toLowerCase()))
    .map(name=>({name,in:'query',required:!!item.params?.[name],schema:{type:'string',maxLength:8192},description:item.params?.[name]||name}))
}
module.exports={catalog,byPath,categoryId,readCreditWeights,describe,queryParameters,freeDiscovery}
