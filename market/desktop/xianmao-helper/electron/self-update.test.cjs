/**
 * node electron/self-update.test.cjs
 */
const assert = require('assert')
const { compareSemver, resolveDownloadURL, platformDownloadKey } = require('./self-update.cjs')

assert.strictEqual(compareSemver('0.1.25', '0.1.24'), 1)
assert.strictEqual(compareSemver('0.1.24', '0.1.25'), -1)
assert.strictEqual(compareSemver('0.1.25', '0.1.25'), 0)
assert.strictEqual(compareSemver('v0.2.0', '0.1.99'), 1)

const url = resolveDownloadURL('https://idlicat.com', {
  downloads: { macos: { url: '/api/one-click/helper/download/macos' } },
})
assert.ok(url.includes('/api/one-click/helper/download/'))
assert.ok(['macos', 'windows', 'linux'].includes(platformDownloadKey()))

console.log('self-update.test.cjs ok')
