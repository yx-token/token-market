/**
 * 助手内可操作的 Agent 清单。配置只能写入闲猫（由换票得到的密钥），不允许自定义上游。
 */
const fs = require('fs')
const path = require('path')

const { preferredVendor, isMultiVendor, AGENT_VENDORS, platformLabel } = require('./vendors.cjs')

const LOGO_DIR = path.join(__dirname, '..', 'ui', 'assets', 'agents')

function isUsableLogoFile(file) {
  try {
    const fd = fs.openSync(file, 'r')
    const buf = Buffer.alloc(64)
    const n = fs.readSync(fd, buf, 0, 64, 0)
    fs.closeSync(fd)
    if (n <= 0) return false
    const head = buf.slice(0, n).toString('utf8').trimStart()
    // 之前有误把官网 HTML 存成 .svg 的情况，这里直接跳过
    if (head.startsWith('<!DOCTYPE') || head.startsWith('<html') || head.startsWith('<!doctype')) return false
    if (head.startsWith('<svg') || head.startsWith('<?xml')) return true
    if (buf[0] === 0x89 && buf[1] === 0x50) return true // PNG
    if (buf[0] === 0xff && buf[1] === 0xd8) return true // JPEG
    if (buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00) return true // ICO
    if (head.startsWith('RIFF')) return true // WEBP
    return false
  } catch {
    return false
  }
}

const logoCache = new Map()

function resolveAgentLogo(id) {
  if (logoCache.has(id)) return logoCache.get(id)
  let logo = null
  for (const ext of ['.svg', '.png', '.webp', '.ico']) {
    const file = path.join(LOGO_DIR, `${id}${ext}`)
    if (isUsableLogoFile(file)) {
      logo = `./assets/agents/${id}${ext}`
      break
    }
  }
  logoCache.set(id, logo)
  return logo
}

/**
 * thirdParty: 客户端是否能配置第三方 API 地址（自定义 base URL）。
 * 闲猫是第三方网关——不能配第三方地址的客户端不要取闲猫密钥（取了也没用）。
 */
const AGENTS = [
  // 专属客户端（桌面 / IDE / Web UI）
  { id: 'codex', name: 'Codex', blurb: '写代码 · 图形/终端', open: 'app', openWhich: 'codex', thirdParty: true },
  { id: 'workbuddy', name: 'WorkBuddy', blurb: '腾讯 Agent 办公', open: 'app', openWhich: 'workbuddy', thirdParty: true },
  { id: 'zcode', name: 'ZCode', blurb: '图形编程', open: 'app', openWhich: 'zcode', thirdParty: true },
  { id: 'deepseek-harness', name: 'DeepSeek Harness', blurb: '浏览器里用 · 可配第三方', open: 'web', openWhich: 'deepseek-harness', thirdParty: true },
  { id: 'cherry-studio', name: 'Cherry Studio', blurb: '图形聊天', open: 'app', openWhich: 'cherry', thirdParty: true },
  { id: 'chatbox', name: 'Chatbox', blurb: '桌面聊天', open: 'app', openWhich: 'chatbox', thirdParty: true },
  { id: 'claude-desktop', name: 'Claude Desktop', blurb: '官方桌面窗口', open: 'app', openWhich: 'claude-desktop', thirdParty: true },
  { id: 'codebuddy', name: 'CodeBuddy', blurb: '腾讯编程助手', open: 'app', openWhich: 'codebuddy', thirdParty: true },
  // Trae：免费版自定义模型仍走 Trae 云、且无稳定本地配置可写，不能可靠使用闲猫网关
  { id: 'trae', name: 'Trae', blurb: '字节 AI IDE · 不支持闲猫', open: 'app', openWhich: 'trae', thirdParty: false },
  { id: 'paseo', name: 'Paseo', blurb: '桌面调度', open: 'app', openWhich: 'paseo', thirdParty: true },
  { id: 'obsidian', name: 'Obsidian', blurb: '笔记桌面', open: 'app', openWhich: 'obsidian', thirdParty: true },
  // 仅 CLI
  { id: 'claude-code', name: 'Claude Code', blurb: '仅终端 · 无窗口', open: 'cli', openWhich: 'claude-code', thirdParty: true },
  { id: 'pi', name: 'Pi', blurb: '仅终端 · 无窗口', open: 'cli', openWhich: 'pi', thirdParty: true },
  { id: 'hermes', name: 'Hermes', blurb: '仅终端 · 无窗口', open: 'cli', openWhich: 'hermes', thirdParty: true },
  { id: 'openclaw', name: 'OpenClaw', blurb: '仅终端 · 无窗口', open: 'cli', openWhich: 'openclaw', thirdParty: true },
  { id: 'opencode', name: 'OpenCode', blurb: '终端编程', open: 'cli', openWhich: 'opencode', thirdParty: true },
  { id: 'cline', name: 'Cline', blurb: 'IDE / 终端 Agent', open: 'cli', openWhich: 'cline', thirdParty: true },
  { id: 'aider', name: 'Aider', blurb: '结对编程 · 终端', open: 'cli', openWhich: 'aider', thirdParty: true },
  { id: 'kimi-code', name: 'Kimi Code', blurb: 'Kimi 编程 CLI', open: 'cli', openWhich: 'kimi-code', thirdParty: true },
  { id: 'qwen-code', name: 'Qwen Code', blurb: '通义 / Qoder CLI', open: 'cli', openWhich: 'qwen-code', thirdParty: true },
  { id: 'gemini', name: 'Gemini CLI', blurb: '仅终端 · 无窗口', open: 'cli', openWhich: 'gemini', thirdParty: true },
  { id: 'goose', name: 'Goose', blurb: 'Block 本地 Agent', open: 'cli', openWhich: 'goose', thirdParty: true },
  { id: 'crush', name: 'Crush', blurb: 'Charm 终端 Agent', open: 'cli', openWhich: 'crush', thirdParty: true },
  { id: 'kilo-code', name: 'Kilo Code', blurb: '终端编程 Agent', open: 'cli', openWhich: 'kilo-code', thirdParty: true },
]

function agentAcceptsThirdParty(id) {
  const a = getAgent(id)
  return !a || a.thirdParty !== false
}

/** 终端版完成后的零基础提示（短句） */
function cliGuideFor(clientId) {
  const commonTail = ['已自动连上闲猫', '关掉黑窗口即退出']
  const map = {
    'claude-code': ['已打开黑色终端窗口', '直接打字提问即可', ...commonTail],
    pi: ['已打开黑色终端窗口', '直接打字提问即可', ...commonTail],
    hermes: ['已打开黑色终端窗口', '按提示输入命令或提问', ...commonTail],
    openclaw: ['已打开黑色终端窗口', '按屏幕提示操作', ...commonTail],
    codex: ['当前是终端版 Codex', '在黑窗口里打字提问', ...commonTail],
    opencode: ['已打开黑色终端窗口', '直接打字提问即可', ...commonTail],
    cline: ['已打开黑色终端窗口', '按提示操作即可', ...commonTail],
    aider: ['已打开黑色终端窗口', '在仓库目录里提问改代码', ...commonTail],
    'kimi-code': ['已打开黑色终端窗口', '直接打字提问即可', ...commonTail],
    'qwen-code': ['已打开黑色终端窗口', '直接打字提问即可', ...commonTail],
    gemini: ['已打开黑色终端窗口', '直接打字提问即可', ...commonTail],
    goose: ['已打开黑色终端窗口', '按屏幕提示操作', ...commonTail],
    crush: ['已打开黑色终端窗口', '按屏幕提示操作', ...commonTail],
    'kilo-code': ['已打开黑色终端窗口', '直接打字提问即可', ...commonTail],
  }
  return map[clientId] || ['已打开黑色终端窗口', '在窗口里输入问题即可', ...commonTail]
}

/** 图形端配完后的操作提示（不会自动切模型的客户端） */
function guiGuideFor(clientId) {
  const map = {
    codex: [
      '助手已尽量重启 ChatGPT / Codex；若仍开着，请完全退出后再打开',
      '必须新开一条对话（旧会话不会换 Key / 模型）',
      '在新对话里选用保障池支持的模型，不要沿用旧会话里的模型名',
      '若在 Cursor 里用 Codex：重载窗口或新开 Agent 对话后再试',
    ],
    workbuddy: [
      '请先完全退出 WorkBuddy（托盘也退出）再打开',
      '点对话底部「快速 / Fast」打开模型列表',
      '在「自定义模型」里点「闲猫 · …」（官方不会自动切，必须手选一次）',
      '也可：左下角头像 → 系统设置 → 模型',
    ],
    codebuddy: [
      '请完全退出 CodeBuddy 后重开',
      '在对话模型下拉里选带 custom 标签的「闲猫 · …」',
    ],
    trae: [
      'Trae 无法可靠使用闲猫（免费版自定义模型仍走官方云，且不能静默写入）',
      '请改用 Cherry Studio / WorkBuddy / Codex 等支持第三方地址的客户端',
    ],
    zcode: [
      '已写入 ~/.zcode/v2/provider_config.json 并设为默认',
      '若列表没有闲猫：完全退出 ZCode 后重开，或点模型设置里的刷新',
    ],
    obsidian: [
      '在仓库启用社区插件 Claudian',
      'Claudian → Claude → 打开「加载用户 Claude 设置」',
      '密钥已写入 ~/.claude/settings.json',
    ],
  }
  return map[clientId] || null
}

function isKnownAgent(id) {
  return AGENTS.some((a) => a.id === id)
}

function getAgent(id) {
  return AGENTS.find((a) => a.id === id) || null
}

function localVendorsFor(agentId) {
  const def = preferredVendor(agentId)
  const raw = Object.prototype.hasOwnProperty.call(AGENT_VENDORS, agentId) ? AGENT_VENDORS[agentId] : null
  const list = Array.isArray(raw)
    ? raw
    : raw === null
      ? ['openai', 'anthropic', 'gemini', 'deepseek', 'kimi', 'composite']
      : [def]
  return list.map((p) => ({
    platform: p,
    label: platformLabel(p),
    default: p === def,
  }))
}

function probeAgentInstalled(id, opts = {}) {
  const { findInstalledApp, whichBin, refreshUserPath } = require('./auto-install.cjs')
  // 列表批量探测时由调用方统一 refresh，避免每个 Agent 都扫一遍 PATH
  if (!opts.skipPathRefresh) {
    try {
      refreshUserPath()
    } catch {
      /* ignore */
    }
  }
  const whichOpts = { skipPathRefresh: true }
  const win = process.platform === 'win32'
  switch (id) {
    case 'codex': {
      const { isChatGPTWinPackageInstalled, CHATGPT_WIN_APPPATH } = require('./auto-install.cjs')
      const app = findInstalledApp(
        win
          ? [
              path.join('ChatGPT', 'ChatGPT.exe'),
              'ChatGPT',
              path.join('Programs', 'ChatGPT', 'ChatGPT.exe'),
              path.join('Programs', 'ChatGPT'),
              path.join('OpenAI', 'ChatGPT', 'ChatGPT.exe'),
            ]
          : ['ChatGPT.app', 'Codex.app', 'ChatGPT Codex.app'],
      )
      const msixApp = win && isChatGPTWinPackageInstalled() ? CHATGPT_WIN_APPPATH : null
      const cli = whichBin('codex', whichOpts) || whichBin('codex.cmd', whichOpts) || whichBin('codex.exe', whichOpts)
      const appPath = app || msixApp || null
      return { installed: !!(appPath || cli), appPath, cliBin: cli || null }
    }
    case 'claude-code': {
      const cli = whichBin('claude', whichOpts) || whichBin('claude.cmd', whichOpts)
      return { installed: !!cli, cliBin: cli || null }
    }
    case 'claude-desktop': {
      const app = findInstalledApp(win ? ['Claude', path.join('Claude', 'Claude.exe')] : ['Claude.app'])
      return { installed: !!app, appPath: app || null }
    }
    case 'pi': {
      const cli = whichBin('pi', whichOpts) || whichBin('pi.cmd', whichOpts)
      return { installed: !!cli, cliBin: cli || null }
    }
    case 'hermes': {
      const cli = whichBin('hermes', whichOpts) || whichBin('hermes.cmd', whichOpts)
      return { installed: !!cli, cliBin: cli || null }
    }
    case 'openclaw': {
      const cli = whichBin('openclaw', whichOpts) || whichBin('openclaw.cmd', whichOpts)
      return { installed: !!cli, cliBin: cli || null }
    }
    case 'paseo': {
      const app = findInstalledApp(win ? ['Paseo', path.join('Paseo', 'Paseo.exe')] : ['Paseo.app'])
      return { installed: !!app, appPath: app || null }
    }
    case 'zcode': {
      const app = findInstalledApp(win ? ['ZCode', path.join('ZCode', 'ZCode.exe')] : ['ZCode.app'])
      return { installed: !!app, appPath: app || null }
    }
    case 'deepseek-harness': {
      const cli = whichBin('dsh', whichOpts) || whichBin('dsh.cmd', whichOpts)
      return { installed: !!cli, cliBin: cli || null }
    }
    case 'obsidian': {
      const app = findInstalledApp(win ? ['Obsidian', path.join('Obsidian', 'Obsidian.exe')] : ['Obsidian.app'])
      return { installed: !!app, appPath: app || null }
    }
    case 'cherry-studio': {
      const app = findInstalledApp(
        win
          ? ['Cherry Studio', path.join('Cherry Studio', 'Cherry Studio.exe')]
          : ['Cherry Studio.app', 'CherryStudio.app'],
      )
      return { installed: !!app, appPath: app || null }
    }
    case 'chatbox': {
      const app = findInstalledApp(
        win ? ['Chatbox', path.join('Chatbox', 'Chatbox.exe')] : ['Chatbox.app', 'chatbox.app'],
      )
      return { installed: !!app, appPath: app || null }
    }
    default: {
      const { probeExtraInstalled } = require('./extra-agents.cjs')
      const extra = probeExtraInstalled(id)
      if (extra) return extra
      return { installed: false }
    }
  }
}

function listAgentsStatus() {
  const { refreshUserPath } = require('./auto-install.cjs')
  try {
    refreshUserPath()
  } catch {
    /* ignore */
  }
  return AGENTS.map((a) => {
    const st = probeAgentInstalled(a.id, { skipPathRefresh: true })
    const multi = isMultiVendor(a.id)
    return {
      ...a,
      installed: !!st.installed,
      appPath: st.appPath || null,
      cliBin: st.cliBin || null,
      multi_vendor: multi,
      default_vendor: preferredVendor(a.id),
      // 本地厂商清单，避免一打开就对每个 Agent 打 HTTP
      vendors: localVendorsFor(a.id),
      third_party: a.thirdParty !== false,
      logo: resolveAgentLogo(a.id),
    }
  })
}

module.exports = {
  AGENTS,
  isKnownAgent,
  getAgent,
  agentAcceptsThirdParty,
  probeAgentInstalled,
  listAgentsStatus,
  cliGuideFor,
  guiGuideFor,
}
