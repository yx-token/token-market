/**
 * 闲猫助手自更新：拉站点 latest → 下载安装包 → 替换本机 App。
 * 用户数据在 Application Support，替换 App 不会丢登录 / 绑定。
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const https = require('https')
const http = require('http')
const { spawn, execFileSync } = require('child_process')

function parseSemver(v) {
  const core = String(v || '')
    .trim()
    .replace(/^v/i, '')
    .split(/[+-]/)[0]
  return core.split('.').map((n) => {
    const x = parseInt(n, 10)
    return Number.isFinite(x) ? x : 0
  })
}

/** @returns {-1|0|1} a<b → -1 */
function compareSemver(a, b) {
  const A = parseSemver(a)
  const B = parseSemver(b)
  const n = Math.max(A.length, B.length)
  for (let i = 0; i < n; i += 1) {
    const d = (A[i] || 0) - (B[i] || 0)
    if (d > 0) return 1
    if (d < 0) return -1
  }
  return 0
}

function platformDownloadKey() {
  if (process.platform === 'darwin') return 'macos'
  if (process.platform === 'win32') return 'windows'
  return 'linux'
}

function resolveDownloadURL(apiBase, manifest) {
  const key = platformDownloadKey()
  const downloads = manifest?.downloads || {}
  const entry = downloads[key] || {}
  let url = String(entry.url || '').trim()
  if (!url) {
    url = `/api/one-click/helper/download/${key}`
  }
  if (/^https?:\/\//i.test(url)) return url
  const base = String(apiBase || '').replace(/\/$/, '')
  return `${base}${url.startsWith('/') ? url : `/${url}`}`
}

function fetchJSON(url, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const lib = String(url).startsWith('https') ? https : http
    const req = lib.get(url, { timeout: timeoutMs, headers: { Accept: 'application/json', 'User-Agent': 'xianmao-helper' } }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8')
        if (res.statusCode && res.statusCode >= 400) {
          reject(new Error(`HTTP ${res.statusCode}`))
          return
        }
        try {
          const body = JSON.parse(raw)
          resolve(body?.data && typeof body.data === 'object' ? { ...body, ...body.data } : body)
        } catch (err) {
          reject(err)
        }
      })
    })
    req.on('error', reject)
    req.on('timeout', () => {
      req.destroy()
      reject(new Error('timeout'))
    })
  })
}

function downloadFile(url, dest, onProgress) {
  return new Promise((resolve, reject) => {
    const follow = (u, redirects = 0) => {
      if (redirects > 8) {
        reject(new Error('too many redirects'))
        return
      }
      const lib = String(u).startsWith('https') ? https : http
      const req = lib.get(u, { timeout: 120000, headers: { 'User-Agent': 'xianmao-helper' } }, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          const next = new URL(res.headers.location, u).toString()
          res.resume()
          follow(next, redirects + 1)
          return
        }
        if (!res.statusCode || res.statusCode >= 400) {
          res.resume()
          reject(new Error(`下载失败 HTTP ${res.statusCode || 0}`))
          return
        }
        const total = Number(res.headers['content-length'] || 0) || 0
        let got = 0
        const out = fs.createWriteStream(dest)
        res.on('data', (chunk) => {
          got += chunk.length
          if (typeof onProgress === 'function' && total > 0) {
            onProgress({ percent: Math.min(99, Math.round((got / total) * 100)), got, total })
          }
        })
        res.pipe(out)
        out.on('finish', () => {
          out.close(() => resolve(dest))
        })
        out.on('error', reject)
      })
      req.on('error', reject)
      req.on('timeout', () => {
        req.destroy()
        reject(new Error('下载超时'))
      })
    }
    follow(url)
  })
}

function currentAppBundlePath(app) {
  try {
    const exe = app.getPath('exe')
    if (process.platform === 'darwin') {
      // …/闲猫助手.app/Contents/MacOS/<bin>
      return path.resolve(exe, '..', '..', '..')
    }
    return path.dirname(exe)
  } catch {
    return ''
  }
}

function writeRelaunchScriptMac(targetApp, newApp) {
  const script = path.join(os.tmpdir(), `xianmao-helper-relaunch-${Date.now()}.sh`)
  const body = `#!/bin/bash
set -e
sleep 1.5
# 替换安装目录（保留 Application Support）
/usr/bin/ditto --rsrc "${newApp}" "${targetApp}"
/usr/bin/xattr -dr com.apple.quarantine "${targetApp}" 2>/dev/null || true
/usr/bin/open -n -a "${targetApp}"
rm -f "$0"
`
  fs.writeFileSync(script, body, { mode: 0o755 })
  return script
}

function writeRelaunchScriptWin(setupPath) {
  const script = path.join(os.tmpdir(), `xianmao-helper-relaunch-${Date.now()}.cmd`)
  const body = `@echo off
timeout /t 2 /nobreak >nul
start "" "${setupPath}"
del "%~f0"
`
  fs.writeFileSync(script, body, 'utf8')
  return script
}

/**
 * @param {{ app: import('electron').App, apiBase: string, currentVersion: string, onProgress?: Function }} opts
 */
async function checkForUpdate(opts) {
  const api = String(opts.apiBase || '').replace(/\/$/, '')
  if (!api) throw new Error('未配置站点地址')
  const current = String(opts.currentVersion || '').trim() || '0.0.0'
  const manifest = await fetchJSON(`${api}/api/one-click/helper/latest`)
  const latest = String(manifest.version || '').trim()
  const downloadURL = resolveDownloadURL(api, manifest)
  if (!latest) {
    return {
      ok: true,
      current,
      latest: '',
      updateAvailable: false,
      downloadURL,
      name: manifest.name || '闲猫助手',
      reason: '站点未公布助手版本号',
    }
  }
  return {
    ok: true,
    current,
    latest,
    updateAvailable: compareSemver(latest, current) > 0,
    downloadURL,
    name: manifest.name || '闲猫助手',
  }
}

/**
 * 下载并安装更新；成功后会退出当前进程以便替换。
 * @param {{ app: import('electron').App, apiBase: string, currentVersion: string, onProgress?: Function }} opts
 */
async function applyUpdate(opts) {
  const app = opts.app
  if (!app?.isPackaged) {
    throw new Error('开发版请用源码更新，正式安装包才支持一键升级')
  }
  const info = await checkForUpdate(opts)
  if (!info.updateAvailable) {
    return { ok: true, updated: false, ...info }
  }
  const onProgress = opts.onProgress
  const cacheDir = path.join(app.getPath('userData'), 'updates')
  fs.mkdirSync(cacheDir, { recursive: true })
  const key = platformDownloadKey()
  const filename =
    key === 'macos' ? '闲猫助手.zip' : key === 'windows' ? '闲猫助手.exe' : '闲猫助手.AppImage'
  const dest = path.join(cacheDir, filename)
  try {
    fs.unlinkSync(dest)
  } catch {
    /* ignore */
  }
  if (typeof onProgress === 'function') onProgress({ phase: 'download', message: '正在下载新版本…', percent: 0 })
  await downloadFile(info.downloadURL, dest, (p) => {
    if (typeof onProgress === 'function') {
      onProgress({ phase: 'download', message: `正在下载 ${p.percent || 0}%`, percent: p.percent || 0 })
    }
  })
  if (typeof onProgress === 'function') onProgress({ phase: 'install', message: '正在安装…', percent: 100 })

  if (process.platform === 'darwin') {
    const targetApp = currentAppBundlePath(app)
    if (!targetApp || !targetApp.endsWith('.app')) {
      throw new Error('无法定位当前闲猫助手.app，请手动下载安装包')
    }
    const extractDir = path.join(cacheDir, `extract-${Date.now()}`)
    fs.mkdirSync(extractDir, { recursive: true })
    execFileSync('ditto', ['-x', '-k', dest, extractDir], { stdio: 'ignore', timeout: 120000 })
    let newApp = path.join(extractDir, '闲猫助手.app')
    if (!fs.existsSync(newApp)) {
      const found = fs.readdirSync(extractDir).find((n) => n.endsWith('.app'))
      if (found) newApp = path.join(extractDir, found)
    }
    if (!fs.existsSync(newApp)) {
      throw new Error('安装包里没有找到闲猫助手.app')
    }
    const script = writeRelaunchScriptMac(targetApp, newApp)
    spawn('/bin/bash', [script], { detached: true, stdio: 'ignore' }).unref()
    setTimeout(() => {
      try {
        app.quit()
      } catch {
        process.exit(0)
      }
    }, 400)
    return { ok: true, updated: true, relaunching: true, latest: info.latest }
  }

  if (process.platform === 'win32') {
    const script = writeRelaunchScriptWin(dest)
    spawn(process.env.ComSpec || 'cmd.exe', ['/c', script], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    }).unref()
    setTimeout(() => {
      try {
        app.quit()
      } catch {
        process.exit(0)
      }
    }, 400)
    return { ok: true, updated: true, relaunching: true, latest: info.latest }
  }

  // Linux AppImage：下载后提示用户替换运行中的文件
  const homeBin = path.join(os.homedir(), 'Applications', '闲猫助手.AppImage')
  try {
    fs.mkdirSync(path.dirname(homeBin), { recursive: true })
    fs.copyFileSync(dest, homeBin)
    fs.chmodSync(homeBin, 0o755)
  } catch (err) {
    throw new Error(err instanceof Error ? err.message : '无法写入 AppImage')
  }
  spawn(homeBin, [], { detached: true, stdio: 'ignore' }).unref()
  setTimeout(() => {
    try {
      app.quit()
    } catch {
      process.exit(0)
    }
  }, 400)
  return { ok: true, updated: true, relaunching: true, latest: info.latest }
}

module.exports = {
  compareSemver,
  checkForUpdate,
  applyUpdate,
  platformDownloadKey,
  resolveDownloadURL,
}
