'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const childProcess = require('node:child_process')

const originalExecFile = childProcess.execFile
const calls = []

childProcess.execFile = function fakeExecFile(file, args, options, callback) {
  const child = new EventEmitter()
  let settled = false
  let onAbort = null

  const finish = (error, stdout = '', stderr = '') => {
    if (settled) return
    settled = true
    if (options.signal && onAbort) options.signal.removeEventListener('abort', onAbort)
    callback(error, stdout, stderr)
    child.emit('close', error ? 1 : 0, error ? 'SIGKILL' : null)
  }

  const call = {
    file,
    args,
    options,
    child,
    succeed: (stdout) => finish(null, stdout, ''),
    fail: (error) => finish(error, '', error && error.message ? error.message : '')
  }

  child.kill = () => {
    call.killed = true
    return true
  }

  if (options.signal) {
    onAbort = () => {
      call.aborted = true
      const error = new Error('mock yt-dlp aborted')
      error.code = 'ABORT_ERR'
      finish(error)
    }
    if (options.signal.aborted) queueMicrotask(onAbort)
    else options.signal.addEventListener('abort', onAbort, { once: true })
  }

  calls.push(call)
  return child
}

const modulePath = require.resolve('../src/lib/ytdlp')
delete require.cache[modulePath]
const ytdlp = require('../src/lib/ytdlp')

async function waitForCalls(count) {
  for (let attempt = 0; attempt < 20 && calls.length < count; attempt += 1) {
    await new Promise((resolve) => setImmediate(resolve))
  }
  assert.equal(calls.length, count)
}

test.after(() => {
  childProcess.execFile = originalExecFile
  delete require.cache[modulePath]
})

test('singleflight keeps shared yt-dlp alive while another waiter remains', async () => {
  const firstController = new AbortController()
  const secondController = new AbortController()
  const url = 'https://youtube.test/watch?v=shared-audio'

  const first = ytdlp.getDirectAudioUrl(url, { signal: firstController.signal })
  const second = ytdlp.getDirectAudioUrl(url, { signal: secondController.signal })
  await waitForCalls(1)

  const firstRejected = assert.rejects(first, (error) => error && error.name === 'AbortError')
  firstController.abort(new Error('first caller disconnected'))
  await firstRejected

  assert.equal(calls[0].options.signal.aborted, false)
  assert.equal(ytdlp.getYtDlpStats().inflight, 1)

  calls[0].succeed('https://media.googlevideo.com/audio.m4a\n')
  assert.equal(await second, 'https://media.googlevideo.com/audio.m4a')
  assert.equal(ytdlp.getYtDlpStats().inflight, 0)

  assert.equal(
    await ytdlp.getDirectAudioUrl(url),
    'https://media.googlevideo.com/audio.m4a'
  )
  assert.equal(calls.length, 1)
})

test('singleflight aborts shared yt-dlp when its last waiter leaves', async () => {
  const controller = new AbortController()
  const before = calls.length
  const pending = ytdlp.getDirectVideoUrl(
    'https://youtube.test/watch?v=last-waiter',
    { signal: controller.signal }
  )
  await waitForCalls(before + 1)

  const rejected = assert.rejects(pending, (error) => error && error.name === 'AbortError')
  controller.abort(new Error('client disconnected'))
  await rejected
  await new Promise((resolve) => setImmediate(resolve))

  const call = calls[before]
  assert.equal(call.options.signal.aborted, true)
  assert.equal(call.aborted, true)
  assert.equal(ytdlp.getYtDlpStats().inflight, 0)
})

test('refresh bypasses a completed direct URL cache entry', async () => {
  const url = 'https://youtube.test/watch?v=refresh-audio'
  const before = calls.length

  const first = ytdlp.getDirectAudioUrl(url)
  await waitForCalls(before + 1)
  calls[before].succeed('https://media.googlevideo.com/stale.m4a\n')
  assert.equal(await first, 'https://media.googlevideo.com/stale.m4a')

  const refreshed = ytdlp.getDirectAudioUrl(url, { refresh: true })
  await waitForCalls(before + 2)
  calls[before + 1].succeed('https://media.googlevideo.com/fresh.m4a\n')

  assert.equal(await refreshed, 'https://media.googlevideo.com/fresh.m4a')
  assert.equal(calls.length, before + 2)
})

test('all public cached helpers reject pre-aborted callers without starting work', async () => {
  const controller = new AbortController()
  controller.abort(new Error('already gone'))
  const before = calls.length
  const options = { signal: controller.signal }

  await assert.rejects(ytdlp.getDirectAudioUrl('https://youtube.test/audio-aborted', options), /already gone/)
  await assert.rejects(ytdlp.getDirectVideoUrl('https://youtube.test/video-aborted', options), /already gone/)
  await assert.rejects(ytdlp.getDirectUrl('https://youtube.test/generic-aborted', 'best', options), /already gone/)
  await assert.rejects(ytdlp.getDirectUrl('https://youtube.test/overload-aborted', options), /already gone/)
  await assert.rejects(ytdlp.getInfo('https://youtube.test/info-aborted', options), /already gone/)

  assert.equal(calls.length, before)
})
