'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { estimateAudioBytes, retryForbidden } = require('../src/lib/upstream')

test('estimates transcoded MP3 bytes from duration and bitrate', () => {
  assert.equal(estimateAudioBytes(304, '128k'), 4_864_000)
  assert.equal(estimateAudioBytes(null, '128k'), null)
})

test('reopens an upstream once with a refreshed URL after a 403', async () => {
  const opened = []
  let refreshes = 0
  const open = async (url) => {
    opened.push(url)
    if (url === 'https://media.googlevideo.com/stale') {
      const error = new Error('Request failed with status code 403')
      error.response = { status: 403 }
      throw error
    }
    return { status: 206 }
  }

  const result = await retryForbidden(
    open,
    'https://media.googlevideo.com/stale',
    async () => {
      refreshes += 1
      return 'https://media.googlevideo.com/fresh'
    }
  )

  assert.equal(result.status, 206)
  assert.deepEqual(opened, [
    'https://media.googlevideo.com/stale',
    'https://media.googlevideo.com/fresh'
  ])
  assert.equal(refreshes, 1)
})

test('does not refresh for upstream failures other than 403', async () => {
  let refreshes = 0
  const error = new Error('Request failed with status code 500')
  error.response = { status: 500 }

  await assert.rejects(
    retryForbidden(
      async () => { throw error },
      'https://media.googlevideo.com/failing',
      async () => {
        refreshes += 1
        return 'https://media.googlevideo.com/fresh'
      }
    ),
    error
  )
  assert.equal(refreshes, 0)
})
