const modal = document.getElementById('modal')
const modalTitle = document.getElementById('modalTitle')
const modalPreflight = document.getElementById('modalPreflight')
const modalRunning = document.getElementById('modalRunning')
const modalDone = document.getElementById('modalDone')
const modalError = document.getElementById('modalError')
const modalRecharge = document.getElementById('modalRecharge')
const preflightLead = document.getElementById('preflightLead')
const preflightChecks = document.getElementById('preflightChecks')
const preflightActions = document.getElementById('preflightActions')
const preflightContinueBtn = document.getElementById('preflightContinueBtn')
const statusEl = document.getElementById('status')
const doneMsg = document.getElementById('doneMsg')
const errMsg = document.getElementById('errMsg')
const errHint = document.getElementById('errHint')
const errLoginBtn = document.getElementById('errLoginBtn')
const accountBar = document.getElementById('accountBar')
const idleLead = document.getElementById('idleLead')
const idleHint = document.getElementById('idleHint')
const credHint = document.getElementById('credHint')
const agentList = document.getElementById('agentList')
const donePrimaryBtn = document.getElementById('donePrimaryBtn')
const doneHelpBtn = document.getElementById('doneHelpBtn')
const errHelpBtn = document.getElementById('errHelpBtn')
const doneHint = document.getElementById('doneHint')
const doneGuide = document.getElementById('doneGuide')

let SITE = ''
let LOGIN = ''
const WALLET_POLL_MS = 30000
const RECHARGE_POLL_MS = 2000

async function refreshSiteLinks() {
  try {
    const s = await window.xianmaoHelper?.site?.()
    if (s?.api) {
      const api = String(s.api).replace(/\/$/, '')
      SITE = `${api}/`
      LOGIN = s.login || `${api}/login`
    } else {
      SITE = ''
      LOGIN = ''
    }
    return s
  } catch {
    return null
  }
}


const CHANNEL_LABEL = {
  alipay_page: '支付宝网页',
  alipay_f2f: '支付宝扫码',
  wechat_native: '微信扫码',
}
const CHANNEL_HINT = {
  alipay_page: '打开支付宝收银台付款（网页）',
  alipay_f2f: '用支付宝 App 扫码，留在助手内完成',
  wechat_native: '用微信扫码，留在助手内完成',
}

let lastClient = ''
let lastOpenCli = ''
let lastHelpUrl = ''
let agentsState = { bound: false, hasCredentials: false, agents: [] }
/** @type {Record<string, string>} agentId → platform */
const vendorSelection = Object.create(null)
/** @type {Record<string, Array<{platform:string,label:string,default?:boolean}>>} */
const vendorCache = Object.create(null)
/** @type {Array<{id:number,name:string,platform:string,role:string,role_label:string,key_prefix:string}>} */
let helperKeys = []
/** @type {Record<string, number>} agentId → key_id；0 = 按厂商自动 */
const keySelection = Object.create(null)
let modalMode = ''
let pendingPreflightClient = ''
let walletTimer = null
let lastWallet = null
let lastAccount = null
let rechargePollTimer = null
let rechargeClockTimer = null
let rechargeOrder = null
let rechargeOptions = { channels: [], recharge_min: 1, recharge_max: 50000 }
let selectedChannel = ''

function money(v) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—'
  const n = Number(v)
  const abs = Math.abs(n)
  const d = abs > 0 && abs < 0.01 ? 4 : 2
  return `¥${n.toFixed(d)}`
}

function renderWallet(wallet) {
  const row = document.getElementById('walletRow')
  const bal = document.getElementById('walletBalance')
  if (!row || !bal) return
  if (!wallet || wallet.ok === false) {
    row.hidden = true
    lastWallet = null
    return
  }
  lastWallet = wallet
  row.hidden = false
  const label =
    wallet.balance === null || wallet.balance === undefined
      ? '余额 —'
      : `余额 ${money(wallet.balance)}`
  bal.textContent = label
  bal.title = wallet.account ? `${wallet.account} · 实时余额` : '实时余额'
}

async function refreshWallet() {
  if (!window.xianmaoHelper?.wallet) {
    renderWallet(null)
    return null
  }
  try {
    const w = await window.xianmaoHelper.wallet()
    if (w?.ok) {
      renderWallet(w)
      return w
    }
    renderWallet(null)
    return null
  } catch {
    renderWallet(null)
    return null
  }
}

function stopWalletPoll() {
  if (walletTimer) {
    clearInterval(walletTimer)
    walletTimer = null
  }
}

function startWalletPoll() {
  stopWalletPoll()
  void refreshWallet()
  walletTimer = setInterval(() => {
    void refreshWallet()
  }, WALLET_POLL_MS)
}

function setHelpVisible(url) {
  lastHelpUrl = url || ''
  const show = !!lastHelpUrl
  if (doneHelpBtn) {
    doneHelpBtn.classList.toggle('hidden', !show)
    doneHelpBtn.textContent = '打开安装说明'
    doneHelpBtn.dataset.action = 'open-help'
  }
  if (errHelpBtn) {
    errHelpBtn.classList.toggle('hidden', !show)
    errHelpBtn.textContent = '打开安装说明'
    errHelpBtn.dataset.action = 'open-help'
  }
}

function resetSteps() {
  document.querySelectorAll('#steps [data-step]').forEach((li) => {
    li.classList.remove('is-active', 'is-done', 'is-error')
  })
}

function syncErrorLoginBtn() {
  const loggedIn = isLoggedIn(lastAccount)
  if (errLoginBtn) errLoginBtn.classList.toggle('hidden', loggedIn)
  if (errHint) {
    errHint.textContent = loggedIn
      ? '可点下方按钮继续，或关闭后重试。'
      : '可以再试一次登录，或点「打开安装说明」。'
  }
}

function stopRechargePoll() {
  if (rechargePollTimer) {
    clearInterval(rechargePollTimer)
    rechargePollTimer = null
  }
  if (rechargeClockTimer) {
    clearInterval(rechargeClockTimer)
    rechargeClockTimer = null
  }
}

function openModal(mode, title) {
  if (mode !== 'recharge') stopRechargePoll()
  modalMode = mode
  if (modalTitle) {
    modalTitle.textContent =
      title ||
      (mode === 'preflight'
        ? '安装前检测'
        : mode === 'running'
          ? '处理中'
          : mode === 'done'
            ? '完成'
            : mode === 'recharge'
              ? '充值'
              : '提示')
  }
  modalPreflight?.classList.toggle('hidden', mode !== 'preflight')
  modalRunning?.classList.toggle('hidden', mode !== 'running')
  modalDone?.classList.toggle('hidden', mode !== 'done')
  modalError?.classList.toggle('hidden', mode !== 'error')
  modalRecharge?.classList.toggle('hidden', mode !== 'recharge')
  if (mode !== 'done') renderDoneGuide(null)
  if (mode === 'error') syncErrorLoginBtn()
  modal?.classList.remove('hidden')
  document.body.classList.add('modal-open')
}

function closeModal() {
  stopRechargePoll()
  modal?.classList.add('hidden')
  document.body.classList.remove('modal-open')
  modalMode = ''
  pendingPreflightClient = ''
  rechargeOrder = null
}

function setStep(id, status) {
  const li = document.querySelector(`#steps [data-step="${id}"]`)
  if (!li) return
  li.classList.remove('is-active', 'is-done', 'is-error')
  if (status === 'active') li.classList.add('is-active')
  if (status === 'done') li.classList.add('is-done')
  if (status === 'error') li.classList.add('is-error')
}

function clientOpenAction(client, opts = {}) {
  if (!client) return { action: 'open-site', label: '回闲猫网站' }
  if (opts.cli) return { action: `open-agent:${client}`, label: '再开终端' }
  return { action: `open-agent:${client}`, label: '打开客户端' }
}

function renderDonePrimary(client, opts = {}) {
  const cfg = clientOpenAction(client, opts)
  if (!donePrimaryBtn) return
  donePrimaryBtn.classList.remove('hidden')
  donePrimaryBtn.dataset.action = cfg.action
  donePrimaryBtn.textContent = cfg.label
}

function renderDoneGuide(steps) {
  if (!doneGuide) return
  const list = Array.isArray(steps) ? steps.filter((s) => String(s || '').trim()) : []
  doneGuide.innerHTML = ''
  if (!list.length) {
    doneGuide.classList.add('hidden')
    return
  }
  for (let i = 0; i < list.length; i++) {
    const li = document.createElement('li')
    li.textContent = String(list[i])
    doneGuide.appendChild(li)
  }
  doneGuide.classList.remove('hidden')
}

function accountLabel(acc) {
  if (!acc) return ''
  const name = String(acc.account || '').trim()
  if (name) return name
  return ''
}

function isLoggedIn(acc) {
  if (!acc) return false
  if (acc.logged_in === false) return false
  if (Number(acc.user_id) || 0) return true
  if (String(acc.account || '').trim()) return true
  if (acc.logged_in) return true
  return false
}

function loginChrome() {
  return {
    loginBtn: document.getElementById('loginBtn') || document.querySelector('[data-action="open-login"]'),
    cancelBtn: document.getElementById('cancelLoginBtn') || document.querySelector('[data-action="cancel-login"]'),
    logoutBtn: document.getElementById('logoutBtn') || document.querySelector('[data-action="logout-account"]'),
  }
}

/** 等待浏览器授权时：隐藏登录、显示「取消授权」，并展示倒计时文案 */
function setLoginPendingUI(pending, message) {
  const { loginBtn, cancelBtn, logoutBtn } = loginChrome()
  if (pending) {
    accountBar.textContent = message || '等待浏览器授权…'
    accountBar.classList.remove('is-bound')
    accountBar.title = '请在浏览器完成授权，超时或取消后可重新登录'
    if (loginBtn) loginBtn.hidden = true
    if (cancelBtn) cancelBtn.hidden = false
    if (logoutBtn) logoutBtn.hidden = true
    return
  }
  if (cancelBtn) cancelBtn.hidden = true
}

function renderAccount(acc) {
  lastAccount = acc || null
  if (modalMode === 'error') syncErrorLoginBtn()
  const { loginBtn, cancelBtn, logoutBtn } = loginChrome()
  if (cancelBtn) cancelBtn.hidden = true
  if (isLoggedIn(acc)) {
    const label = accountLabel(acc)
    let text = label ? `已登录 · ${label}` : '已登录'
    if (!acc.has_credentials) text += '（待同步密钥）'
    accountBar.textContent = text
    accountBar.classList.add('is-bound')
    accountBar.title = label || '已登录闲猫'
    idleLead.textContent = acc.has_credentials
      ? '已登录闲猫。在下方选择客户端，点「一键使用」或「打开」。'
      : '已登录闲猫，但本地还没有密钥。请回网站再点一次「一键使用」任意客户端。'
    idleHint.textContent = ''
    if (logoutBtn) logoutBtn.hidden = false
    if (loginBtn) loginBtn.hidden = true
    if (acc.has_credentials) startWalletPoll()
    else {
      stopWalletPoll()
      renderWallet(null)
    }
  } else {
    accountBar.textContent = '未登录'
    accountBar.classList.remove('is-bound')
    accountBar.title = '请先登录闲猫'
    idleLead.textContent = '点右上角「浏览器登录」，在网页完成授权；或在网站已登录时点「一键使用」把账号带过来。'
    idleHint.textContent = '登录方式与 Cursor / Claude Code 类似：助手打开浏览器，网页确认后自动回到助手。授权最长等待 2 分钟。'
    if (logoutBtn) logoutBtn.hidden = true
    if (loginBtn) loginBtn.hidden = false
    stopWalletPoll()
    renderWallet(null)
  }
}

function renderPreflight(result) {
  if (!preflightChecks) return
  preflightChecks.innerHTML = ''
  const checks = result?.checks || []
  for (const c of checks) {
    const li = document.createElement('li')
    li.className = `check-item ${c.ok ? 'is-ok' : c.required ? 'is-bad' : 'is-warn'}`
    const mark = document.createElement('span')
    mark.className = 'check-mark'
    mark.textContent = c.ok ? '✓' : c.required ? '✕' : '!'
    const body = document.createElement('div')
    const title = document.createElement('p')
    title.className = 'check-title'
    title.textContent = c.label
    const detail = document.createElement('p')
    detail.className = 'check-detail'
    detail.textContent = c.detail
    body.appendChild(title)
    body.appendChild(detail)
    li.appendChild(mark)
    li.appendChild(body)
    preflightChecks.appendChild(li)
  }

  if (preflightLead) {
    if (result?.ok) {
      preflightLead.textContent = result.installed
        ? `${result.name} 已安装，本机资源满足写入闲猫配置的要求。`
        : `${result.name} 本机资源检测通过，可以开始安装并配置闲猫。`
    } else {
      preflightLead.textContent = `${result?.name || '该客户端'} 本机资源不满足安装要求，请先处理标红项。`
    }
  }

  if (preflightActions) preflightActions.hidden = false
  if (preflightContinueBtn) {
    preflightContinueBtn.disabled = !result?.ok
    preflightContinueBtn.textContent = result?.installed ? '重新配置' : '一键使用'
    preflightContinueBtn.title = result?.ok
      ? result?.installed
        ? '只写入闲猫密钥，不再重复安装'
        : ''
      : '请先满足必需要求'
  }
}

function renderAgents(state) {
  agentsState = state || agentsState
  if (!agentList) return
  const { bound, loggedIn, hasCredentials, agents = [], account, userId } = agentsState
  // 登录态以账号关联为准，不能单凭本地密钥（退出后密钥可能残留/被迁移写回）
  const isBound = !!(loggedIn || bound || Number(userId) || String(account || '').trim())
  renderAccount(
    isBound
      ? {
          account: account || '',
          user_id: Number(userId) || 0,
          has_credentials: !!hasCredentials,
          logged_in: true,
        }
      : null,
  )
  if (credHint) {
    credHint.textContent = '配置仅限闲猫，不支持自定义上游'
  }
  agentList.innerHTML = ''
  for (const a of agents) {
    const card = document.createElement('article')
    card.className = `agent-card${a.installed ? '' : ' is-off'}`
    card.dataset.client = a.id

    const top = document.createElement('div')
    top.className = 'agent-top'

    const mark = document.createElement('div')
    mark.className = 'agent-mark'
    mark.setAttribute('aria-hidden', 'true')
    if (a.logo) {
      mark.classList.add('has-logo')
      const img = document.createElement('img')
      img.className = 'agent-logo'
      img.src = a.logo
      img.alt = ''
      img.loading = 'lazy'
      img.onerror = () => {
        img.remove()
        mark.classList.remove('has-logo')
        mark.textContent = String(a.name || '?')
          .replace(/\s+/g, '')
          .slice(0, 2)
          .toUpperCase()
      }
      mark.appendChild(img)
    } else {
      mark.textContent = String(a.name || '?')
        .replace(/\s+/g, '')
        .slice(0, 2)
        .toUpperCase()
    }

    const meta = document.createElement('div')
    meta.className = 'agent-meta'
    const name = document.createElement('p')
    name.className = 'agent-name'
    name.textContent = a.name
    const blurb = document.createElement('p')
    blurb.className = 'agent-blurb'
    blurb.textContent = a.blurb || ''
    meta.appendChild(name)
    meta.appendChild(blurb)

    const badges = document.createElement('div')
    badges.className = 'agent-badges'

    if (a.save_label) {
      const save = document.createElement('span')
      save.className = 'badge badge-save'
      save.textContent = a.save_label
      save.title =
        a.best_mult != null
          ? `当前市场最低约 ${Number(a.best_mult).toFixed(2)}× 官网价`
          : '相对官网价的优惠'
      badges.appendChild(save)
    }

    if (a.open === 'cli') {
      const cliBadge = document.createElement('span')
      cliBadge.className = 'badge badge-cli'
      cliBadge.textContent = '终端版'
      cliBadge.title = '没有图形窗口，会打开黑色终端；配置已由助手写好'
      badges.appendChild(cliBadge)
    }
    const badge = document.createElement('span')
    badge.className = `badge ${a.installed ? 'badge-on' : 'badge-off'}`
    badge.textContent = a.installed ? '已装' : '未装'
    badges.appendChild(badge)

    top.appendChild(mark)
    top.appendChild(meta)
    top.appendChild(badges)

    const actions = document.createElement('div')
    actions.className = 'agent-actions'

    const acceptsThirdParty = a.third_party !== false
    if (!acceptsThirdParty) {
      const note = document.createElement('span')
      note.className = 'badge badge-off'
      note.textContent = '不支持闲猫'
      note.title = '此客户端无法配置第三方 API 地址，闲猫网关用不了'
      badges.appendChild(note)
    }

    const vendorWrap = document.createElement('label')
    vendorWrap.className = 'agent-vendor'
    vendorWrap.title = acceptsThirdParty
      ? '按厂商从保障池取密钥；Codex 只能用 ChatGPT'
      : '此客户端不能配第三方地址，无法使用闲猫'
    const vendorLab = document.createElement('span')
    vendorLab.textContent = '密钥厂商'
    const vendorSel = document.createElement('select')
    vendorSel.dataset.vendorFor = a.id
    const cached = vendorCache[a.id]
    // 只展示服务端返回的「已上架保障池 ∩ 客户端支持」；没有池就不要假装可选
    const opts = acceptsThirdParty && cached && cached.length ? cached : []
    const hasVendor = opts.length > 0
    if (hasVendor && !vendorSelection[a.id]) {
      const d = opts.find((o) => o.default) || opts[0]
      vendorSelection[a.id] = d?.platform || ''
    }
    if (!acceptsThirdParty) {
      const opt = document.createElement('option')
      opt.value = ''
      opt.textContent = '不支持第三方地址'
      vendorSel.appendChild(opt)
      vendorSelection[a.id] = ''
    } else if (!hasVendor) {
      const opt = document.createElement('option')
      opt.value = ''
      opt.textContent = '暂无可用保障池'
      vendorSel.appendChild(opt)
      vendorSelection[a.id] = ''
    } else {
      for (const o of opts) {
        const opt = document.createElement('option')
        opt.value = o.platform
        opt.textContent = o.label || o.platform
        if (o.platform === vendorSelection[a.id]) opt.selected = true
        vendorSel.appendChild(opt)
      }
    }
    vendorSel.disabled = !isBound || !hasCredentials || !acceptsThirdParty || !hasVendor
    vendorSel.addEventListener('change', () => {
      vendorSelection[a.id] = vendorSel.value
      keySelection[a.id] = 0
      renderAgents(agentsState)
    })
    vendorWrap.appendChild(vendorLab)
    vendorWrap.appendChild(vendorSel)

    const keyWrap = document.createElement('label')
    keyWrap.className = 'agent-vendor agent-key'
    keyWrap.title = '显示网站里给 Key 起的自定义名称；到「API Key」页可重命名'
    const keyLab = document.createElement('span')
    keyLab.textContent = '选用 Key'
    const keySel = document.createElement('select')
    keySel.dataset.keyFor = a.id
    const plat = String(vendorSelection[a.id] || '').toLowerCase()
    const matchingKeys = acceptsThirdParty
      ? helperKeys.filter((k) => {
          const kp = String(k.platform || '').toLowerCase()
          return !plat || !kp || kp === plat || kp === 'composite'
        })
      : []
    if (keySelection[a.id] == null) keySelection[a.id] = 0
    if (keySelection[a.id] > 0 && !matchingKeys.some((k) => Number(k.id) === Number(keySelection[a.id]))) {
      keySelection[a.id] = 0
    }
    const autoOpt = document.createElement('option')
    autoOpt.value = '0'
    autoOpt.textContent = matchingKeys.length ? '自动（按厂商）' : '暂无可用 Key'
    keySel.appendChild(autoOpt)
    for (const k of matchingKeys) {
      const opt = document.createElement('option')
      opt.value = String(k.id)
      const role = k.role_label || ''
      const name = String(k.name || '').trim() || k.key_prefix || `Key ${k.id}`
      const prefix = k.key_prefix ? `${k.key_prefix}…` : ''
      // 自命名在前，角色 / 前缀在后，方便辨认
      opt.textContent = [name, role, prefix].filter(Boolean).join(' · ')
      if (Number(k.id) === Number(keySelection[a.id])) opt.selected = true
      keySel.appendChild(opt)
    }
    if (Number(keySelection[a.id]) === 0) autoOpt.selected = true
    keySel.disabled = !isBound || !hasCredentials || !acceptsThirdParty || !matchingKeys.length
    keySel.addEventListener('change', () => {
      keySelection[a.id] = Number(keySel.value) || 0
    })
    keyWrap.appendChild(keyLab)
    keyWrap.appendChild(keySel)

    const setupBtn = document.createElement('button')
    setupBtn.type = 'button'
    setupBtn.className = 'btn btn-accent'
    setupBtn.dataset.action = `setup-agent:${a.id}`
    setupBtn.textContent = a.installed ? '重新配置' : '安装'
    setupBtn.disabled = !isBound || !hasCredentials || !acceptsThirdParty || !hasVendor
    setupBtn.title = !acceptsThirdParty
      ? '此客户端无法配置第三方 API 地址，不能使用闲猫'
      : !isBound
        ? '请先登录闲猫'
        : !hasCredentials
          ? '请先在网站点一次「一键使用」'
          : !hasVendor
            ? '没有对应厂商的保障池，无法取密钥配置'
            : a.installed
              ? '按上方厂商 / 所选 Key 重新写入客户端'
              : '自动安装、按厂商或所选 Key 取密钥并打开'

    const openBtn = document.createElement('button')
    openBtn.type = 'button'
    openBtn.className = 'btn'
    openBtn.dataset.action = `open-agent:${a.id}`
    openBtn.textContent = '打开'
    // 未安装也可点：弹出提示引导「一键使用」，避免灰按钮点了没反应
    openBtn.disabled = !isBound
    openBtn.title = !isBound ? '请先登录闲猫' : a.installed ? '打开客户端' : '尚未安装，点此查看安装提示'

    actions.appendChild(vendorWrap)
    actions.appendChild(keyWrap)
    actions.appendChild(setupBtn)
    actions.appendChild(openBtn)

    if (a.installed) {
      const uninstallBtn = document.createElement('button')
      uninstallBtn.type = 'button'
      uninstallBtn.className = 'btn btn-danger btn-uninstall'
      uninstallBtn.dataset.action = `uninstall-agent:${a.id}`
      uninstallBtn.textContent = '卸载'
      uninstallBtn.disabled = !isBound
      uninstallBtn.title = '卸载本机客户端并清除助手写入的闲猫配置'
      actions.classList.add('has-uninstall')
      actions.appendChild(uninstallBtn)
    }

    card.appendChild(top)
    card.appendChild(actions)
    agentList.appendChild(card)
  }
  if (!agents.length) {
    const empty = document.createElement('p')
    empty.className = 'muted'
    empty.textContent = '暂无可用客户端列表'
    agentList.appendChild(empty)
  }
}

async function refreshAccount() {
  if (!window.xianmaoHelper?.account) {
    renderAccount(null)
    return null
  }
  const acc = await window.xianmaoHelper.account()
  renderAccount(acc)
  return acc
}

async function refreshAgents() {
  await refreshAccount()
  if (!window.xianmaoHelper?.agents) {
    renderAgents({ bound: false, hasCredentials: false, agents: [] })
    return
  }
  const state = await window.xianmaoHelper.agents()
  if (state?.hasCredentials) {
    await Promise.all([loadVendorsForAgents(state.agents || []), loadHelperKeys()])
  } else {
    helperKeys = []
  }
  renderAgents(state)
}

async function startSetupAfterPreflight(client) {
  resetSteps()
  openModal('running', '正在配置')
  statusEl.textContent = '已排队：安装并写入闲猫配置…'
  const platform = vendorSelection[client] || ''
  const keyId = Number(keySelection[client] || 0) || 0
  const r = await window.xianmaoHelper.setupAgent?.(client, {
    skipPreflight: true,
    platform,
    key_id: keyId,
  })
  if (!r?.ok) {
    openModal('error', '无法开始')
    errMsg.textContent = r?.error || '无法开始配置'
    setHelpVisible('')
  }
}

async function loadHelperKeys() {
  if (!window.xianmaoHelper?.listKeys) {
    helperKeys = []
    return
  }
  try {
    const r = await window.xianmaoHelper.listKeys()
    helperKeys = r?.ok && Array.isArray(r.keys) ? r.keys : []
  } catch {
    helperKeys = []
  }
}

async function loadVendorsForAgents(agents) {
  const list = Array.isArray(agents) ? agents : []
  // 优先用 agents 接口带回的本地厂商清单，避免一打开就打 N 个 HTTP 把界面卡死
  for (const a of list) {
    if (!a?.id || vendorCache[a.id]) continue
    if (Array.isArray(a.vendors) && a.vendors.length) {
      vendorCache[a.id] = a.vendors
      if (!vendorSelection[a.id]) {
        const d = a.vendors.find((v) => v.default) || a.vendors[0]
        vendorSelection[a.id] = d.platform
      }
    }
  }
  // 仅对还没有缓存、且支持多厂商的 Agent 按需补一次远程（串行，避免打爆主进程）
  if (!window.xianmaoHelper?.vendors) return
  for (const a of list) {
    if (!a?.id || !a.multi_vendor || vendorCache[a.id]) continue
    try {
      const r = await window.xianmaoHelper.vendors(a.id)
      if (r?.ok && Array.isArray(r.vendors) && r.vendors.length) {
        vendorCache[a.id] = r.vendors
        if (!vendorSelection[a.id]) {
          const d = r.vendors.find((v) => v.default) || r.vendors[0]
          vendorSelection[a.id] = d.platform
        }
      }
    } catch {
      /* ignore */
    }
  }
}

function preferChannels(channels) {
  const list = Array.isArray(channels) ? channels.slice() : []
  const rank = (c) => (c === 'alipay_f2f' || c === 'wechat_native' ? 0 : 1)
  return list.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
}

function showRechargeForm() {
  const form = document.getElementById('rechargeForm')
  const pay = document.getElementById('rechargePay')
  if (form) form.classList.remove('hidden')
  if (pay) pay.classList.add('hidden')
  const formErr = document.getElementById('rechargeFormErr')
  if (formErr) {
    formErr.textContent = ''
    formErr.classList.add('hidden')
  }
}

function showRechargePay() {
  const form = document.getElementById('rechargeForm')
  const pay = document.getElementById('rechargePay')
  if (form) form.classList.add('hidden')
  if (pay) pay.classList.remove('hidden')
}

function renderChannelList(channels) {
  const box = document.getElementById('rechargeChannels')
  if (!box) return
  box.innerHTML = ''
  const list = preferChannels(channels)
  if (!list.length) {
    box.innerHTML = '<p class="muted">暂无可用的支付方式，请联系平台。</p>'
    selectedChannel = ''
    return
  }
  if (!list.includes(selectedChannel)) selectedChannel = list[0]
  for (const c of list) {
    const label = document.createElement('label')
    label.className = `channel-option${c === selectedChannel ? ' is-on' : ''}`
    label.innerHTML = `<input type="radio" name="rechargeChannel" value="${c}" ${
      c === selectedChannel ? 'checked' : ''
    } /><span><strong>${CHANNEL_LABEL[c] || c}</strong><span>${CHANNEL_HINT[c] || ''}</span></span>`
    const input = label.querySelector('input')
    input.addEventListener('change', () => {
      selectedChannel = c
      box.querySelectorAll('.channel-option').forEach((el) => el.classList.remove('is-on'))
      label.classList.add('is-on')
      const submit = document.getElementById('rechargeSubmitBtn')
      if (submit) submit.textContent = c === 'alipay_page' ? '去支付宝付款' : '下一步'
    })
    box.appendChild(label)
  }
  const submit = document.getElementById('rechargeSubmitBtn')
  if (submit) submit.textContent = selectedChannel === 'alipay_page' ? '去支付宝付款' : '下一步'
}

function formatRemain(expiresAt) {
  if (!expiresAt) return ''
  const s = Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000))
  return `剩余支付时间 ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function renderRechargeOrder(order) {
  rechargeOrder = order || null
  if (!order) return
  showRechargePay()
  const meta = document.getElementById('rechargePayMeta')
  const status = document.getElementById('rechargePayStatus')
  const qrWrap = document.getElementById('rechargeQrWrap')
  const qrImg = document.getElementById('rechargeQrImg')
  const qrHint = document.getElementById('rechargeQrHint')
  const redirectWrap = document.getElementById('rechargeRedirectWrap')
  const success = document.getElementById('rechargeSuccess')
  const payErr = document.getElementById('rechargePayErr')
  const remain = document.getElementById('rechargeRemain')
  const backBtn = document.getElementById('rechargeBackBtn')
  const ch = CHANNEL_LABEL[order.channel] || order.channel || ''
  if (meta) meta.innerHTML = `${ch} · <b>${money(order.amount)}</b>`
  if (status) status.textContent = order.status || 'pending'
  if (payErr) {
    payErr.textContent = ''
    payErr.classList.add('hidden')
  }
  if (success) success.classList.add('hidden')
  if (qrWrap) qrWrap.classList.add('hidden')
  if (redirectWrap) redirectWrap.classList.add('hidden')
  if (remain) remain.textContent = order.status === 'pending' ? formatRemain(order.expires_at) : ''
  if (backBtn) backBtn.classList.toggle('hidden', order.status === 'credited' || order.status === 'crediting')

  if (order.status === 'credited' || order.status === 'crediting') {
    if (success) {
      success.textContent =
        order.status === 'credited' ? '支付成功，余额已到账。' : '支付成功，余额正在到账…'
      success.classList.remove('hidden')
    }
    stopRechargePoll()
    void refreshWallet()
    return
  }
  if (order.status !== 'pending') {
    if (payErr) {
      payErr.textContent = `订单${order.status}${order.close_reason ? `（${order.close_reason}）` : ''}。请重新下单。`
      payErr.classList.remove('hidden')
    }
    stopRechargePoll()
    return
  }

  const payment = order.payment || {}
  if (payment.kind === 'qrcode' && (payment.qr_data_url || payment.qr_code)) {
    if (qrWrap) qrWrap.classList.remove('hidden')
    if (qrImg && payment.qr_data_url) qrImg.src = payment.qr_data_url
    if (qrHint) {
      qrHint.textContent =
        order.channel === 'wechat_native'
          ? '请用微信扫码付款，到账后助手会自动更新余额。'
          : '请用支付宝扫码付款，到账后助手会自动更新余额。'
    }
  } else if (payment.kind === 'redirect' && payment.url) {
    if (redirectWrap) redirectWrap.classList.remove('hidden')
  } else if (payErr) {
    payErr.textContent = '当前支付方式暂无法在助手内展示，请换扫码支付或稍后再试。'
    payErr.classList.remove('hidden')
  }
}

function startRechargePoll() {
  stopRechargePoll()
  rechargeClockTimer = setInterval(() => {
    const remain = document.getElementById('rechargeRemain')
    if (remain && rechargeOrder?.status === 'pending') {
      remain.textContent = formatRemain(rechargeOrder.expires_at)
    }
  }, 1000)
  rechargePollTimer = setInterval(() => {
    void refreshRechargeOrder()
  }, RECHARGE_POLL_MS)
  void refreshRechargeOrder()
}

async function refreshRechargeOrder() {
  if (!rechargeOrder?.id || !window.xianmaoHelper?.getRecharge) return
  try {
    const r = await window.xianmaoHelper.getRecharge(rechargeOrder.id)
    if (r?.ok && r.order) renderRechargeOrder(r.order)
  } catch {
    // 下次再查
  }
}

async function openRechargeModal() {
  if (!isLoggedIn(lastAccount)) {
    openModal('error', '请先登录')
    errMsg.textContent = '登录闲猫后才能充值。'
    setHelpVisible('')
    return
  }
  if (!lastAccount?.has_credentials && !agentsState.hasCredentials) {
    openModal('error', '尚未同步密钥')
    errMsg.textContent = '请回网站再点一次「一键使用」，把密钥同步到助手后再充值。'
    setHelpVisible('')
    return
  }
  openModal('recharge', '充值')
  showRechargeForm()
  rechargeOrder = null
  const amountEl = document.getElementById('rechargeAmount')
  if (amountEl && !amountEl.value) amountEl.value = '100'
  const limitHint = document.getElementById('rechargeLimitHint')
  if (limitHint) limitHint.textContent = '正在加载支付方式…'
  const box = document.getElementById('rechargeChannels')
  if (box) box.innerHTML = ''
  const opts = await window.xianmaoHelper.rechargeOptions?.()
  if (!opts?.ok) {
    if (limitHint) limitHint.textContent = opts?.error || '无法加载支付方式'
    return
  }
  rechargeOptions = {
    channels: opts.channels || [],
    recharge_min: Number(opts.recharge_min) || 1,
    recharge_max: Number(opts.recharge_max) || 50000,
  }
  if (limitHint) {
    limitHint.textContent = `单笔 ${money(rechargeOptions.recharge_min)} – ${money(
      rechargeOptions.recharge_max,
    )}，1 元 = 1 个余额单位。`
  }
  renderChannelList(rechargeOptions.channels)
}

/** 用户可见错误：过滤英文/技术原文。 */
function userFacingError(msg, fallback = '操作失败，请稍后再试') {
  const raw = String(msg || '').trim()
  if (!raw) return fallback
  if (/[\u4e00-\u9fff]/.test(raw)) return raw
  if (/payment channel|temporarily unavailable|try another channel/i.test(raw)) {
    return '当前支付方式暂时不可用，请换一种再试'
  }
  if (/fetch failed|network|timeout|econnrefused|enotfound/i.test(raw)) {
    return '网络异常，请稍后再试'
  }
  return fallback
}

async function submitRecharge() {
  const formErr = document.getElementById('rechargeFormErr')
  const amountEl = document.getElementById('rechargeAmount')
  const raw = String(amountEl?.value || '').trim()
  const amount = Number(raw)
  if (!raw || !Number.isFinite(amount) || amount <= 0) {
    if (formErr) {
      formErr.textContent = '请输入正确的金额（最多两位小数）'
      formErr.classList.remove('hidden')
    }
    return
  }
  if (amount < rechargeOptions.recharge_min || amount > rechargeOptions.recharge_max) {
    if (formErr) {
      formErr.textContent = `单笔充值金额需在 ${money(rechargeOptions.recharge_min)} 到 ${money(
        rechargeOptions.recharge_max,
      )} 之间`
      formErr.classList.remove('hidden')
    }
    return
  }
  if (!selectedChannel) {
    if (formErr) {
      formErr.textContent = '请选择支付方式'
      formErr.classList.remove('hidden')
    }
    return
  }
  const submitBtn = document.getElementById('rechargeSubmitBtn')
  if (submitBtn) submitBtn.disabled = true
  try {
    const r = await window.xianmaoHelper.createRecharge?.(amount, selectedChannel)
    if (!r?.ok) {
      if (formErr) {
        formErr.textContent = userFacingError(r?.error, '创建订单失败，请换一种支付方式或稍后再试')
        formErr.classList.remove('hidden')
      }
      return
    }
    renderRechargeOrder(r.order)
    startRechargePoll()
    const payURL = r.order?.payment?.url
    if (r.order?.payment?.kind === 'redirect' && payURL) {
      await window.xianmaoHelper.openPayURL?.(payURL)
    }
  } finally {
    if (submitBtn) submitBtn.disabled = false
  }
}

async function onAction(action) {
  if (!window.xianmaoHelper) return
  if (action === 'modal-dismiss') {
    if (modalMode === 'running') return
    closeModal()
    await refreshAgents()
    return
  }
  if (action === 'cancel') {
    await window.xianmaoHelper.cancel?.()
    return
  }
  if (action === 'refresh-agents') {
    await refreshAgents()
    return
  }
  if (action === 'open-help') {
    if (lastHelpUrl) await window.xianmaoHelper.openExternal(lastHelpUrl)
    return
  }
  if (action === 'open-windows-apps') {
    await window.xianmaoHelper.openExternal?.('ms-settings:appsfeatures')
    closeModal()
    return
  }
  if (action === 'open-site') {
    await refreshSiteLinks()
    await window.xianmaoHelper.openExternal(SITE || 'https://idlicat.com/')
    return
  }
  if (action === 'open-recharge') {
    await openRechargeModal()
    return
  }
  if (action.startsWith('recharge-preset:')) {
    const v = action.slice('recharge-preset:'.length)
    const amountEl = document.getElementById('rechargeAmount')
    if (amountEl) amountEl.value = v
    return
  }
  if (action === 'recharge-submit') {
    await submitRecharge()
    return
  }
  if (action === 'recharge-back') {
    stopRechargePoll()
    rechargeOrder = null
    showRechargeForm()
    if (modalTitle) modalTitle.textContent = '充值'
    return
  }
  if (action === 'recharge-open-pay') {
    const url = rechargeOrder?.payment?.url
    if (url) await window.xianmaoHelper.openPayURL?.(url)
    return
  }
  if (action === 'cancel-login') {
    await window.xianmaoHelper.cancelLogin?.()
    setLoginPendingUI(false)
    renderAccount(lastAccount && isLoggedIn(lastAccount) ? lastAccount : null)
    return
  }
  if (action === 'open-login') {
    setLoginPendingUI(true, '等待浏览器授权… 120s')
    const r = await window.xianmaoHelper.loginAccount?.()
    if (!r?.ok) {
      setLoginPendingUI(false)
      renderAccount(null)
      const errText = String(r?.error || '')
      if (/取消/.test(errText)) {
        accountBar.textContent = '未登录'
        return
      }
      if (/超时|过期/.test(errText)) {
        accountBar.textContent = '授权已超时，请重新登录'
        return
      }
      if (errText) {
        openModal('error', '登录失败')
        errMsg.textContent = userFacingError(errText, '登录失败，请稍后再试')
        setHelpVisible('')
        if (errHelpBtn) {
          errHelpBtn.classList.remove('hidden')
          errHelpBtn.textContent = '打开闲猫网站'
          errHelpBtn.dataset.action = 'open-site'
        }
      }
    }
    await refreshAgents()
    return
  }
  if (action === 'logout-account') {
    await window.xianmaoHelper.cancelLogin?.()
    await window.xianmaoHelper.logoutAccount()
    closeModal()
    await refreshAgents()
    return
  }
  if (action === 'check-update') {
    await runCheckUpdate({ interactive: true })
    return
  }
  if (action === 'apply-update') {
    await runApplyUpdate()
    return
  }
  if (action === 'preflight-continue') {
    const client = pendingPreflightClient
    if (!client) return
    await startSetupAfterPreflight(client)
    return
  }
  if (action.startsWith('uninstall-agent:')) {
    const client = action.slice('uninstall-agent:'.length)
    lastClient = client
    const agent = (agentsState.agents || []).find((a) => a.id === client)
    const name = agent?.name || '该客户端'
    const ok = window.confirm(
      `确定卸载 ${name}？\n会尽量卸掉本机软件，并清除助手写入的闲猫配置。\n部分桌面应用可能仍需你在系统里手动卸完。`,
    )
    if (!ok) return
    openModal('running', '正在卸载')
    statusEl.textContent = `正在卸载 ${name}…`
    resetSteps()
    const r = await window.xianmaoHelper.uninstallAgent?.(client)
    await refreshAgents()
    if (!r?.ok) {
      openModal('error', '卸载失败')
      errMsg.textContent = r?.error || '卸载失败'
      setHelpVisible('')
      return
    }
    openModal('done', r.stillInstalled ? '还需手动卸载' : '卸载完成')
    doneMsg.textContent = r.detail || `${name} 已处理`
    if (doneHint) {
      doneHint.textContent = r.stillInstalled
        ? r.manualHint || '软件可能还在，请到系统设置里确认卸载。'
        : '列表状态已刷新。'
    }
    renderDoneGuide(null)
    if (donePrimaryBtn) {
      if (r.stillInstalled && r.openAppsSettings) {
        donePrimaryBtn.classList.remove('hidden')
        donePrimaryBtn.dataset.action = 'open-windows-apps'
        donePrimaryBtn.textContent = '打开系统应用设置'
      } else if (r.stillInstalled) {
        donePrimaryBtn.classList.remove('hidden')
        donePrimaryBtn.dataset.action = 'modal-dismiss'
        donePrimaryBtn.textContent = '知道了'
      } else {
        donePrimaryBtn.classList.add('hidden')
      }
    }
    setHelpVisible('')
    return
  }
  if (action.startsWith('setup-agent:')) {
    const client = action.slice('setup-agent:'.length)
    lastClient = client
    pendingPreflightClient = client

    // 已安装：直接重新配置，不再弹「安装前检测」
    const known = (agentsState.agents || []).find((a) => a.id === client)
    if (known?.installed) {
      await startSetupAfterPreflight(client)
      return
    }

    openModal('preflight', '安装前检测')
    if (preflightLead) preflightLead.textContent = '正在检测本机资源是否满足安装需要…'
    if (preflightChecks) preflightChecks.innerHTML = ''
    if (preflightActions) preflightActions.hidden = true

    const pf = await window.xianmaoHelper.preflight?.(client)
    if (!pf || pf.error) {
      openModal('error', '检测失败')
      errMsg.textContent = pf?.error || '无法检测本机资源'
      setHelpVisible('')
      return
    }
    // 探测到已装（列表偶发滞后）：同样跳过安装检测，直接写配置
    if (pf.installed && pf.ok) {
      await startSetupAfterPreflight(client)
      return
    }
    renderPreflight(pf)
    return
  }
  if (action.startsWith('open-agent:')) {
    const client = action.slice('open-agent:'.length)
    lastClient = client
    const agent = (agentsState.agents || []).find((a) => a.id === client)
    if (agent && !agent.installed) {
      openModal('error', '尚未安装')
      errMsg.textContent = `还没有安装 ${agent.name || '该客户端'}。请点「一键使用」自动安装并配置闲猫。`
      setHelpVisible('')
      // 提供一键跳到安装
      pendingPreflightClient = client
      if (errHelpBtn) {
        errHelpBtn.classList.remove('hidden')
        errHelpBtn.textContent = '去一键使用'
        errHelpBtn.dataset.action = `setup-agent:${client}`
      }
      return
    }
    const r = await window.xianmaoHelper.openAgent?.(client)
    if (!r?.ok) {
      const needInstall = /未安装|请先/.test(String(r?.error || ''))
      openModal('error', needInstall ? '尚未安装' : '无法打开')
      errMsg.textContent =
        r?.error ||
        (needInstall
          ? '还没有安装该客户端。请点「一键使用」自动安装并配置闲猫。'
          : '无法打开')
      setHelpVisible('')
      if (needInstall && errHelpBtn) {
        errHelpBtn.classList.remove('hidden')
        errHelpBtn.textContent = '去一键使用'
        errHelpBtn.dataset.action = `setup-agent:${client}`
      }
    }
  }
}

document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]')
  if (!btn || btn.disabled) return
  void onAction(btn.getAttribute('data-action'))
})

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modalMode && modalMode !== 'running') {
    void onAction('modal-dismiss')
  }
})

if (window.xianmaoHelper) {
  window.xianmaoHelper.onProgress((payload) => {
    if (!payload) return
    // 浏览器授权 / 会话同步：只刷新顶栏，不开安装弹窗
    if (payload.sessionSync || payload.step === 'session') {
      if (payload.loginPending) {
        setLoginPendingUI(true, payload.message || '等待浏览器授权…')
        return
      }
      if (payload.account) {
        renderAccount({
          ...payload.account,
          has_credentials: !!payload.account.has_credentials,
          logged_in: true,
        })
      } else if (payload.status === 'error') {
        setLoginPendingUI(false)
        renderAccount(payload.account && isLoggedIn(payload.account) ? payload.account : null)
        const msg = String(payload.message || '')
        if (/取消|超时|过期/.test(msg)) {
          if (/超时|过期/.test(msg)) accountBar.textContent = '授权已超时，请重新登录'
        } else if (msg) {
          openModal('error', '登录失败')
          errMsg.textContent = userFacingError(msg, '登录失败，请稍后再试')
          setHelpVisible('')
          if (errHelpBtn) {
            errHelpBtn.classList.remove('hidden')
            errHelpBtn.textContent = '打开闲猫网站'
            errHelpBtn.dataset.action = 'open-site'
          }
        }
      } else {
        setLoginPendingUI(false)
        renderAccount(payload.account && isLoggedIn(payload.account) ? payload.account : null)
      }
      void refreshAgents()
      return
    }
    if (payload.account) renderAccount({ ...payload.account, has_credentials: true })
    if (payload.client) lastClient = payload.client
    if (payload.openCli) lastOpenCli = payload.openCli
    const nextHelp =
      payload.helpUrl ||
      (Array.isArray(payload.helpUrls) && payload.helpUrls[0]) ||
      ''
    if (payload.step === 'exchange' && payload.status === 'active') {
      lastHelpUrl = ''
      setHelpVisible('')
      resetSteps()
    }
    if (payload.step === 'error' || payload.status === 'error') {
      if (payload.cancelled) {
        lastHelpUrl = ''
        openModal('error', '已停止')
        errMsg.textContent = payload.message || '已停止'
        setHelpVisible('')
        void refreshAgents()
        return
      }
      lastHelpUrl = nextHelp || lastHelpUrl
      openModal('error', '出错了')
      errMsg.textContent = payload.message || '操作失败'
      setHelpVisible(lastHelpUrl)
      void refreshAgents()
      return
    }
    if (!payload.done) {
      openModal('running', '正在配置')
      if (payload.step) setStep(payload.step, payload.status || 'active')
      if (payload.message) statusEl.textContent = payload.message
      return
    }
    lastHelpUrl = nextHelp || ''
    if (payload.step) setStep(payload.step, 'done')
    const isCliDone = payload.openedKind === 'cli' || payload.openMode === 'cli'
    const guideSteps = Array.isArray(payload.cliGuide) ? payload.cliGuide.filter(Boolean) : []
    openModal('done', isCliDone ? '终端已就绪' : payload.sessionRefreshNeeded ? '请新开会话' : '完成')
    doneMsg.textContent =
      payload.message || (isCliDone ? '已配好，请看黑色终端窗口' : '搞定了，已经配好闲猫。')
    if (doneHint) {
      doneHint.textContent = isCliDone
        ? '这是终端版：没有图形窗口，按下面步骤用即可。'
        : payload.sessionRefreshNeeded
          ? payload.restartedApp
            ? '旧对话不会换 Key。请在客户端里新开一条对话再提问；下面是补充步骤：'
            : '旧对话不会换 Key。请完全退出客户端后重开，并新开一条对话；下面是补充步骤：'
          : guideSteps.length
            ? '配置已写入，还需在客户端里选一次模型：'
            : payload.openedKind
              ? '客户端应该已经打开。如果没有，点下方再打开一次。'
              : lastHelpUrl
                ? '还差一步，点「打开安装说明」继续。'
                : '如果客户端没打开，点下方按钮。'
    }
    renderDoneGuide(guideSteps.length ? guideSteps : null)
    renderDonePrimary(lastClient || payload.client || '', { cli: isCliDone })
    setHelpVisible(lastHelpUrl)
    // 刚装完（尤其 Windows MSIX）探测偶发滞后，稍后再刷一次状态
    void refreshAgents().then(() => {
      setTimeout(() => {
        void refreshAgents()
      }, 1200)
    })
  })
}

let lastUpdateInfo = null
let updateBusy = false

function setUpdateButtons({ checking = false, available = false, latest = '' } = {}) {
  const checkBtn = document.getElementById('checkUpdateBtn')
  const applyBtn = document.getElementById('applyUpdateBtn')
  if (checkBtn) {
    checkBtn.disabled = !!checking || updateBusy
    checkBtn.textContent = checking ? '检查中…' : '检查更新'
  }
  if (applyBtn) {
    if (available) {
      applyBtn.classList.remove('hidden')
      applyBtn.disabled = updateBusy
      applyBtn.textContent = latest ? `更新到 ${latest}` : '立即更新'
    } else {
      applyBtn.classList.add('hidden')
    }
  }
}

async function refreshAppVersion() {
  const el = document.getElementById('appVersion')
  try {
    const info = await window.xianmaoHelper?.appInfo?.()
    if (el) el.textContent = info?.version ? `v${info.version}` : ''
    return info
  } catch {
    if (el) el.textContent = ''
    return null
  }
}

async function runCheckUpdate({ interactive = false } = {}) {
  setUpdateButtons({ checking: true })
  try {
    await refreshSiteLinks()
    const r = await window.xianmaoHelper?.checkUpdate?.()
    if (!r?.ok) {
      if (interactive) {
        openModal('error', '检查更新失败')
        errMsg.textContent = r?.error || '无法联系站点'
        setHelpVisible('')
      }
      setUpdateButtons({ available: false })
      return r
    }
    lastUpdateInfo = r
    if (r.updateAvailable) {
      setUpdateButtons({ available: true, latest: r.latest })
      if (interactive) {
        openModal('done', '发现新版本')
        doneMsg.textContent = `当前 v${r.current}，最新 v${r.latest}。更新只替换助手程序，登录与客户端配置会保留。`
        if (doneHint) doneHint.textContent = '点「立即更新」自动下载安装并重启；无需重新下载客户端或重新登录。'
        renderDoneGuide(null)
        if (donePrimaryBtn) {
          donePrimaryBtn.classList.remove('hidden')
          donePrimaryBtn.dataset.action = 'apply-update'
          donePrimaryBtn.textContent = `更新到 ${r.latest}`
        }
        setHelpVisible('')
      }
    } else {
      setUpdateButtons({ available: false })
      if (interactive) {
        openModal('done', '已是最新')
        doneMsg.textContent = r.latest
          ? `当前已是最新版 v${r.current}`
          : `当前 v${r.current}${r.reason ? `（${r.reason}）` : ''}`
        if (doneHint) doneHint.textContent = '登录状态与客户端配置不受影响。'
        renderDoneGuide(null)
        if (donePrimaryBtn) donePrimaryBtn.classList.add('hidden')
        setHelpVisible('')
      }
    }
    return r
  } catch (err) {
    if (interactive) {
      openModal('error', '检查更新失败')
      errMsg.textContent = err instanceof Error ? err.message : String(err)
      setHelpVisible('')
    }
    setUpdateButtons({ available: false })
    return null
  }
}

async function runApplyUpdate() {
  if (updateBusy) return
  updateBusy = true
  setUpdateButtons({ checking: false, available: true, latest: lastUpdateInfo?.latest || '' })
  const checkBtn = document.getElementById('checkUpdateBtn')
  const applyBtn = document.getElementById('applyUpdateBtn')
  if (applyBtn) applyBtn.disabled = true
  if (checkBtn) checkBtn.disabled = true
  openModal('running', '正在更新')
  statusEl.textContent = '正在下载新版本…'
  const stopProgress = window.xianmaoHelper?.onUpdateProgress?.((p) => {
    if (p?.message) statusEl.textContent = p.message
  })
  try {
    const r = await window.xianmaoHelper?.applyUpdate?.()
    if (!r?.ok) {
      openModal('error', '更新失败')
      errMsg.textContent = r?.error || '安装失败，可稍后重试或到网站重新下载'
      setHelpVisible(SITE || '')
      return
    }
    if (r.updated && r.relaunching) {
      openModal('done', '即将重启')
      doneMsg.textContent = `已下载 v${r.latest || ''}，助手马上重启。登录与配置会保留，无需重装客户端。`
      if (doneHint) doneHint.textContent = '若未自动打开，请从程序坞或开始菜单再点一次闲猫助手。'
      renderDoneGuide(null)
      if (donePrimaryBtn) donePrimaryBtn.classList.add('hidden')
      setHelpVisible('')
      return
    }
    openModal('done', '无需更新')
    doneMsg.textContent = '当前已是最新版。'
    if (doneHint) doneHint.textContent = ''
    renderDoneGuide(null)
    if (donePrimaryBtn) donePrimaryBtn.classList.add('hidden')
  } catch (err) {
    openModal('error', '更新失败')
    errMsg.textContent = err instanceof Error ? err.message : String(err)
    setHelpVisible('')
  } finally {
    try {
      stopProgress?.()
    } catch {
      /* ignore */
    }
    updateBusy = false
    setUpdateButtons({
      available: !!lastUpdateInfo?.updateAvailable,
      latest: lastUpdateInfo?.latest || '',
    })
  }
}

void refreshSiteLinks()
  .then(() => refreshAppVersion())
  .then(() => refreshAgents())
  .then(() => runCheckUpdate({ interactive: false }))
