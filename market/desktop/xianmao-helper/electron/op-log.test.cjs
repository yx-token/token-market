/**
 * node electron/op-log.test.cjs
 */
const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const opLog = require('./op-log.cjs')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xm-oplog-'))
opLog.setRoot(tmp)

// redact secrets
const redacted = opLog._redact({ api_key: 'secret', account: 'a@b.com', nested: { token: 'x' } })
assert.strictEqual(redacted.api_key, '[redacted]')
assert.strictEqual(redacted.nested.token, '[redacted]')
assert.strictEqual(redacted.account, 'a@b.com')

// append + recent
assert.ok(opLog.append('test.action', { n: 1 }))
assert.ok(opLog.append('test.action', { n: 2, key: 'should-hide' }))
const items = opLog.recent(10)
assert.ok(items.length >= 2)
assert.strictEqual(items[0].detail.key, '[redacted]')

// day file exists
const today = opLog._dayKey()
const dayFile = path.join(tmp, 'op-logs', `${today}.jsonl`)
assert.ok(fs.existsSync(dayFile))

// expired day dropped
const old = path.join(tmp, 'op-logs', '2020-01-01.jsonl')
fs.writeFileSync(old, `${JSON.stringify({ t: '2020-01-01T00:00:00.000Z', action: 'old', detail: {} })}\n`)
opLog._dropExpired(3)
assert.ok(!fs.existsSync(old))

// trim oversized day file（用较小上限验证裁剪逻辑，避免测试里真写满 4MB）
const fat = path.join(tmp, 'op-logs', `${today}.jsonl`)
const trimCap = 64 * 1024
const lines = []
for (let i = 0; i < 2000; i += 1) {
  lines.push(JSON.stringify({ t: new Date().toISOString(), action: 'bulk', detail: { i, pad: 'x'.repeat(80) } }))
}
fs.writeFileSync(fat, `${lines.join('\n')}\n`)
assert.ok(fs.statSync(fat).size > trimCap)
opLog._trimFileHead(fat, trimCap)
assert.ok(fs.statSync(fat).size <= trimCap)

opLog.prune(true)
const st = opLog.stats()
assert.ok(st.total_bytes <= opLog.MAX_TOTAL_BYTES)
assert.strictEqual(st.retain_days, 3)

fs.rmSync(tmp, { recursive: true, force: true })
console.log('op-log.test.cjs OK')
