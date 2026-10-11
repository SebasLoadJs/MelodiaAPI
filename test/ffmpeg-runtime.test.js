const test = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')

test('FFmpeg resolves the bundled executable when no system binary is available', () => {
  const { resolveFfmpeg } = require('../src/lib/ffmpeg')
  const executable = resolveFfmpeg({ env: { PATH: '' } })
  assert.match(execFileSync(executable, ['-version'], { encoding: 'utf8' }), /ffmpeg version/)
})

test('an explicitly configured unavailable FFmpeg fails with a useful configuration error', () => {
  const { resolveFfmpeg } = require('../src/lib/ffmpeg')
  assert.throws(() => resolveFfmpeg({ env: { FFMPEG_BIN: '/missing-ffmpeg', PATH: '' } }), /FFMPEG_BIN/)
})
