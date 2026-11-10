const test = require('node:test')
const assert = require('node:assert/strict')
const { createRedisServices } = require('../src/lib/redisServices')

test('multiple instances cannot silently use independent in-memory limits', () => {
  assert.throws(() => createRedisServices({ instances: 2, url: '' }), /REDIS_URL/)
  assert.equal(createRedisServices({ instances: 1, url: '' }).client, null)
})
