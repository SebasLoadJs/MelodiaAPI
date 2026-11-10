const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
function check(filename) {
  const result = spawnSync(process.execPath, ['--check', filename], { encoding: 'utf8' })
  if (result.status !== 0) { process.stderr.write(result.stderr); process.exitCode = 1 }
}
function visit(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name)
    if (entry.isDirectory()) visit(filename)
    else if (/\.(?:js|cjs|mjs)$/.test(filename)) check(filename)
  }
}
for (const directory of ['src', 'scripts', 'api-page/js', 'packages/sdk']) visit(path.resolve(__dirname, '..', directory))
check(path.resolve(__dirname, '../index.js'))
if (!process.exitCode) console.log('JavaScript syntax checks passed')
