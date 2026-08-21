'use strict'

const axios = require('axios')
const { normalizePokemon } = require('../../lib/contentProviders')

module.exports = function (app) {
  app.get('/search/pokemon', async (req, res) => {
    const query = String(req.query.q || '').trim().toLowerCase()
    try {
      const pokemonResponse = await axios.get(`https://pokeapi.co/api/v2/pokemon/${encodeURIComponent(query)}`, { timeout: 10_000 })
      let species = {}
      try {
        species = (await axios.get(`https://pokeapi.co/api/v2/pokemon-species/${pokemonResponse.data.id}`, { timeout: 8_000 })).data
      } catch {}
      return res.json({ status: true, result: normalizePokemon(pokemonResponse.data, species) })
    } catch (error) {
      const code = error.response?.status === 404 ? 404 : 502
      return res.status(code).json({ status: false, code, error: code === 404 ? 'Pokémon no encontrado.' : (error.message || 'PokéAPI no disponible.') })
    }
  })
}
