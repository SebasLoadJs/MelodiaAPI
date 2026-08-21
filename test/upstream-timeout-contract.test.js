'use strict'

const fs = require('fs')
const path = require('path')
const test = require('node:test')
const assert = require('node:assert/strict')

test('every route using axios declares a bounded timeout', () => {
  const apiRoot = path.join(__dirname, '..', 'src', 'api')
  const violations = []
  for (const category of fs.readdirSync(apiRoot)) {
    const directory = path.join(apiRoot, category)
    if (!fs.statSync(directory).isDirectory()) continue
    for (const file of fs.readdirSync(directory).filter(name => name.endsWith('.js'))) {
      const source = fs.readFileSync(path.join(directory, file), 'utf8')
      if (/axios\.(?:get|post|request)\s*\(/.test(source) && !/timeout\s*:/.test(source)) {
        violations.push(`${category}/${file}`)
      }
    }
  }
  assert.deepEqual(violations, [])
})
