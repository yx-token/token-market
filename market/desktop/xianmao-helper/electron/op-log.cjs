/**
 * 本机操作日志：按日 JSONL 落盘，保留近 3 天，总上限 10MB，超体积自动裁剪。
 * 不常驻内存；密钥类字段一律打码。
 */
const fs = require('fs')
const path = require('path')

const RETAIN_DAYS = 3
/** 全部日志目录上限（10MB） */
const MAX_TOTAL_BYTES = 10 * 1024 * 1024
/** 单日文件上限（约 4MB，避免单日吃满三天预算） */
const MAX_DAY_BYTES = 4 * 1024 * 1024
/** 单行上限，防止 detail 撑爆 */
const MAX_LINE_BYTES = 1536
const DAY_RE = /^\d{4}-\d{2}-\d{2}\.jsonl$/

const SENSITIVE_KEY =
  /^(api[_-]?key|access[_-]?token|refresh[_-]?token|helper[_-]?session|authorization|password|passwd|secret|token|cookie|bearer|key|qr[_-]?code|pay[_-]?payload|private)$/i

let rootDir = ''
let writesSincePrune = 0
let lastPruneAt = 0

function setRoot(dir) {
  rootDir = String(dir || '').trim()
}

function logDir() {
  return rootDir ? path.join(rootDir, 'op-logs') : ''
}

function dayKey(d = new Date()) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function dayFile(key) {
  return path.join(logDir(), `${key}.jsonl`)
}

function redact(value, depth = 0) {
  if (depth > 4) return '[…]'
  if (value == null) return value
  if (typeof value === 'string') {
    if (value.length > 240) return `${value.slice(0, 240)}…`
    return value
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1))
  if (typeof value === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY.test(k)) {
        out[k] = '[redacted]'
        continue
      }
      out[k] = redact(v, depth + 1)
    }
    return out
  }
  return String(value).slice(0, 120)
}

function safeStatSize(file) {
  try {
    return fs.statSync(file).size
  } catch {
    return 0
  }
}

function listDayFiles() {
  const dir = logDir()
  if (!dir) return []
  let names = []
  try {
    names = fs.readdirSync(dir)
  } catch {
    return []
  }
  return names
    .filter((n) => DAY_RE.test(n))
    .map((n) => ({
      key: n.slice(0, 10),
      file: path.join(dir, n),
      size: safeStatSize(path.join(dir, n)),
    }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
}

/** 丢掉早于 retainDays 的日期文件 */
function dropExpired(retainDays = RETAIN_DAYS) {
  const cutoff = new Date()
  cutoff.setHours(0, 0, 0, 0)
  cutoff.setDate(cutoff.getDate() - (retainDays - 1))
  const minKey = dayKey(cutoff)
  for (const item of listDayFiles()) {
    if (item.key < minKey) {
      try {
        fs.unlinkSync(item.file)
      } catch {
        /* ignore */
      }
    }
  }
}

/** 从文件头丢掉旧行，直到体积 ≤ maxBytes */
function trimFileHead(file, maxBytes) {
  let raw = ''
  try {
    raw = fs.readFileSync(file, 'utf8')
  } catch {
    return
  }
  if (Buffer.byteLength(raw, 'utf8') <= maxBytes) return
  const lines = raw.split('\n').filter((l) => l.length > 0)
  while (lines.length > 1) {
    lines.shift()
    const next = `${lines.join('\n')}\n`
    if (Buffer.byteLength(next, 'utf8') <= maxBytes) {
      try {
        fs.writeFileSync(file, next, 'utf8')
      } catch {
        /* ignore */
      }
      return
    }
  }
  try {
    fs.writeFileSync(file, lines.length ? `${lines[0].slice(0, Math.max(64, maxBytes - 8))}\n` : '', 'utf8')
  } catch {
    /* ignore */
  }
}

function enforceSizeLimits() {
  // 先保证单日不超标
  for (const item of listDayFiles()) {
    if (item.size > MAX_DAY_BYTES) trimFileHead(item.file, MAX_DAY_BYTES)
  }
  // 再保证总量：从最旧日期删/裁
  let files = listDayFiles()
  let total = files.reduce((s, f) => s + f.size, 0)
  while (files.length > 1 && total > MAX_TOTAL_BYTES) {
    const oldest = files[0]
    try {
      fs.unlinkSync(oldest.file)
    } catch {
      /* ignore */
    }
    total -= oldest.size
    files = files.slice(1)
  }
  if (files.length === 1 && total > MAX_TOTAL_BYTES) {
    trimFileHead(files[0].file, Math.min(MAX_DAY_BYTES, MAX_TOTAL_BYTES))
  }
}

function prune(force = false) {
  if (!logDir()) return
  const now = Date.now()
  if (!force && now - lastPruneAt < 60_000 && writesSincePrune < 25) return
  lastPruneAt = now
  writesSincePrune = 0
  try {
    dropExpired(RETAIN_DAYS)
    enforceSizeLimits()
  } catch {
    /* ignore */
  }
}

function append(action, detail) {
  const dir = logDir()
  if (!dir || !action) return false
  try {
    fs.mkdirSync(dir, { recursive: true })
  } catch {
    return false
  }
  const entry = {
    t: new Date().toISOString(),
    action: String(action).slice(0, 64),
    detail: redact(detail && typeof detail === 'object' ? detail : detail == null ? {} : { value: detail }),
  }
  let line = `${JSON.stringify(entry)}\n`
  if (Buffer.byteLength(line, 'utf8') > MAX_LINE_BYTES) {
    entry.detail = { truncated: true, note: String(action) }
    line = `${JSON.stringify(entry)}\n`
  }
  const file = dayFile(dayKey())
  try {
    fs.appendFileSync(file, line, 'utf8')
  } catch {
    return false
  }
  writesSincePrune += 1
  if (safeStatSize(file) > MAX_DAY_BYTES) prune(true)
  else prune(false)
  return true
}

/** 只读最近若干行（排障用）；不把整库载入常驻内存 */
function recent(limit = 50) {
  const n = Math.max(1, Math.min(200, Number(limit) || 50))
  const files = listDayFiles().reverse()
  const out = []
  for (const item of files) {
    let raw = ''
    try {
      raw = fs.readFileSync(item.file, 'utf8')
    } catch {
      continue
    }
    const lines = raw.split('\n').filter(Boolean)
    for (let i = lines.length - 1; i >= 0 && out.length < n; i -= 1) {
      try {
        out.push(JSON.parse(lines[i]))
      } catch {
        /* skip bad line */
      }
    }
    if (out.length >= n) break
  }
  return out
}

function stats() {
  const files = listDayFiles()
  return {
    retain_days: RETAIN_DAYS,
    max_total_bytes: MAX_TOTAL_BYTES,
    max_day_bytes: MAX_DAY_BYTES,
    days: files.map((f) => ({ date: f.key, bytes: f.size })),
    total_bytes: files.reduce((s, f) => s + f.size, 0),
  }
}

module.exports = {
  RETAIN_DAYS,
  MAX_TOTAL_BYTES,
  MAX_DAY_BYTES,
  setRoot,
  append,
  prune,
  recent,
  stats,
  // 测试用
  _dayKey: dayKey,
  _redact: redact,
  _dropExpired: dropExpired,
  _trimFileHead: trimFileHead,
}
