'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const route = require('../src/api/tools/client-tools')

test('GitHub repositories use the client-facing contract', () => {
  const result = route.githubRepo({ full_name: 'owner/repo', name: 'repo', owner: { login: 'owner', avatar_url: 'avatar' }, stargazers_count: 3 })
  assert.equal(result.owner, 'owner')
  assert.equal(result.archive, 'https://api.github.com/repos/owner/repo/zipball')
  assert.equal(result.stars, 3)
})
