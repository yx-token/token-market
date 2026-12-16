/**
 * node electron/mac-app-usable.test.cjs
 */
const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { isUsableMacApp, resolveLaunchableApp } = require('./auto-install.cjs')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xm-macapp-'))

function makeApp(name, { withPlist = true, withBin = true, binName = 'Demo' } = {}) {
  const app = path.join(tmp, name)
  const contents = path.join(app, 'Contents')
  const macos = path.join(contents, 'MacOS')
  fs.mkdirSync(macos, { recursive: true })
  if (withPlist) {
    fs.writeFileSync(
      path.join(contents, 'Info.plist'),
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleExecutable</key><string>${binName}</string>
</dict></plist>`,
    )
  }
  if (withBin) fs.writeFileSync(path.join(macos, binName), '#!/bin/sh\n', { mode: 0o755 })
  return app
}

const good = makeApp('Good.app')
assert.strictEqual(isUsableMacApp(good), true)
assert.strictEqual(resolveLaunchableApp(good), good)

const noMacOS = path.join(tmp, 'NoMacOS.app')
fs.mkdirSync(path.join(noMacOS, 'Contents', 'Frameworks'), { recursive: true })
assert.strictEqual(isUsableMacApp(noMacOS), false)
assert.strictEqual(resolveLaunchableApp(noMacOS), null)

const missingBin = makeApp('MissingBin.app', { withBin: false })
assert.strictEqual(isUsableMacApp(missingBin), false)
assert.strictEqual(resolveLaunchableApp(missingBin), null)

const noPlistButBin = makeApp('NoPlist.app', { withPlist: false, binName: 'Whatever' })
assert.strictEqual(isUsableMacApp(noPlistButBin), true)

console.log('mac-app-usable.test.cjs ok')
