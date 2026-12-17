<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { buyer, market } from '@/api'
import { merchants } from '@/api/merchants'
import type { BuyerKey, Limits, MarketItem, PoolItem, QuotaPack } from '@/api/types'
import { useAction, useLoader } from '@/composables/useAsync'
import { useProductGuide } from '@/composables/useProductGuide'
import { useConfig } from '@/stores/config'
import { useToast } from '@/stores/toast'
import PageHeader from '@/components/PageHeader.vue'
import ModalDialog from '@/components/ModalDialog.vue'
import ProductGuideCoach from '@/components/ProductGuideCoach.vue'
import UseKeyModal from '@/components/UseKeyModal.vue'
import DateField from '@/components/common/DateField.vue'
import RouteEditor from '@/components/RouteEditor.vue'
import { dateTime, money } from '@/utils/format'
import { label } from '@/utils/labels'
import { toRoute, validateChain, type HopChoice } from '@/utils/route'
import { copyText } from '@/utils/clipboard'
import { sampleRequest } from '@/utils/keySample'
import {
  buildCcSwitchImportDeeplink,
  normalizeCcSwitchPlatform,
  type CcSwitchClientType,
} from '@/utils/ccswitchImport'

const route = useRoute()
const router = useRouter()
const toast = useToast()
const cfg = useConfig()
const productGuide = useProductGuide()
const keys = useLoader(() => buyer.keys(), [] as BuyerKey[] | null)

const BUYER_COACH = [
  {
    title: '复制调用地址',
    body: '把 Base URL 指到闲猫 Edge。Claude Code / Codex / SDK 都用这个地址，不要再用官方默认域名。',
    spotlight: '[data-guide="keys-base"]',
    primary: '已复制，下一步',
  },
  {
    title: '创建或打开 Key',
    body: '还没有 Key 就点「创建 Key」；已有则跳过创建。创建后请立刻复制明文。',
    spotlight: '[data-guide="keys-create"]',
    primary: '打开创建',
    secondary: '已有 Key，跳过',
  },
  {
    title: '使用密钥',
    body: '点「使用密钥」打开配置弹窗：可复制 Claude Code / Codex / curl 环境变量与 settings.json（与引擎一致）。',
    spotlight: '[data-guide="keys-use"]',
    primary: '打开使用密钥',
    secondary: '下一步',
  },
  {
    title: '导入到 CCS',
    body: '若已安装 CC Switch，点「导入到 CCS」一键写入提供商；未安装会提示。也可继续手动配置。',
    spotlight: '[data-guide="keys-ccs"]',
    primary: '试一下导入',
    secondary: '跳过',
  },
  {
    title: '接到客户端里用',
    body: '环境变量或 settings.json 填好后即可调用。需要对照模板可回帮助中心。',
    spotlight: '[data-guide="keys-card"]',
    primary: '结束引导',
    secondary: '回帮助中心',
  },
] as const

const coachOpen = computed(() => productGuide.active.value && productGuide.kind.value === 'buyer-key')
const coachIdx = computed(() => productGuide.subStep.value)
const coachTip = computed(() => BUYER_COACH[Math.min(coachIdx.value, BUYER_COACH.length - 1)]!)

function endBuyerCoach() {
  productGuide.stop()
}

function firstKey(): BuyerKey | undefined {
  return (keys.data.value ?? [])[0]
}

async function buyerCoachPrimary() {
  const i = coachIdx.value
  if (i === 0) {
    void copy(baseURL.value)
    productGuide.setSubStep(1)
    return
  }
  if (i === 1) {
    openCreate()
    productGuide.setSubStep(2)
    return
  }
  if (i === 2) {
    const k = firstKey()
    if (k) await openUseKey(k)
    productGuide.setSubStep(3)
    return
  }
  if (i === 3) {
    const k = firstKey()
    if (k) await importToCcs(k)
    productGuide.setSubStep(4)
    return
  }
  endBuyerCoach()
}

function buyerCoachSecondary() {
  const i = coachIdx.value
  if (i === 1) {
    productGuide.setSubStep(2)
    return
  }
  if (i === 2 || i === 3) {
    productGuide.setSubStep(i + 1)
    return
  }
  if (i === 4) {
    endBuyerCoach()
    router.push({ path: '/', hash: '#guide' })
  }
}

watch(
  () => [coachOpen.value, coachIdx.value, keys.data.value?.length] as const,
  () => {
    if (!coachOpen.value) return
    // 没有 Key 时使用密钥 / CCS 步退回创建
    if ((coachIdx.value === 2 || coachIdx.value === 3) && !(keys.data.value?.length)) {
      productGuide.setSubStep(1)
    }
  },
)
const packs = useLoader(() => buyer.packs(), [] as QuotaPack[] | null)
const listings = ref<MarketItem[]>([])
const listingsLoading = ref(false)
const listingsError = ref(false)
const pools = ref<PoolItem[]>([])
const { busy, run } = useAction()

// 创建 / 编辑表单
const editing = ref<BuyerKey | null>(null)
const showForm = ref(false)
const form = reactive({
  name: '',
  type: 'default' as 'default' | 'chain',
  pool: '',
  hops: [] as HopChoice[],
  quota: '',
  h5: '',
  d1: '',
  d7: '',
  ips: '',
  expires: '',
})
const created = ref<{ key: string; platform: string; models: string[] } | null>(null)
// 已取回的明文（点「查看」后按 Key id 缓存），刷新浏览器后再点一次即可重新取回
const revealed = reactive<Record<number, { key: string; platform: string }>>({})
const revealing = ref(0)

const useKeyOpen = ref(false)
const useKeyTarget = ref<{ key: string; platform: string; name: string; models: string[] } | null>(null)
const ccsClientOpen = ref(false)
const ccsPending = ref<BuyerKey | null>(null)

const baseURL = computed(() => cfg.config.edge_url || window.location.origin)

onMounted(async () => {
  productGuide.restore()
  if (route.query.guide === '1' || route.query.guide === 'buyer') {
    productGuide.start('buyer-key', 0)
    const q = { ...route.query }
    delete q.guide
    router.replace({ path: route.path, query: q, hash: route.hash })
  }
  packs.load()
  await cfg.ensure()
  const [, , ps] = await Promise.all([keys.load(), loadMerchantListings(), market.pools().catch(() => null)])
  pools.value = ps ?? []
  const pre = Number(route.query.listing)
  if (pre) {
    const l = listings.value.find((x) => x.listing_id === pre)
    if (!l) {
      toast.info('该挂单不在商家清单中或暂不可用，请先去市场加入商家。')
      return
    }
    // 已有启用中且路由含该挂单的 Key：不再自动打开创建表单
    const existing = (keys.data.value ?? []).find(
      (k) => k.status === 'active' && (k.hops ?? []).some((h) => h.listing_id === pre),
    )
    if (existing) {
      toast.info(`已有 Key「${existing.name}」含此挂单，无需重复创建`)
      return
    }
    openCreate()
    form.type = 'chain'
    form.hops = [{ listingId: pre, platform: l.platform }]
    const seller = String(l.seller_account || '').trim() || '卖家'
    const title = String(l.title || '').trim() || label('platform', l.platform).text
    form.name = `${seller} · ${title}`
  }
})

async function loadMerchantListings() {
  listingsLoading.value = true
  listingsError.value = false
  try {
    listings.value = await merchants.listings() ?? []
  } catch (e) {
    listings.value = []
    listingsError.value = true
    toast.error(e)
  } finally {
    listingsLoading.value = false
  }
}

function resetForm() {
  Object.assign(form, { name: '', type: 'default', pool: pools.value[0]?.name ?? '', hops: [], quota: '', h5: '', d1: '', d7: '', ips: '', expires: '' })
}

function openCreate() {
  editing.value = null
  resetForm()
  showForm.value = true
}

function openEdit(k: BuyerKey) {
  editing.value = k
  const hops: HopChoice[] = (k.hops ?? []).map((h) =>
    h.pool
      ? { pool: h.pool, platform: pools.value.find((p) => p.name === h.pool)?.platform ?? '' }
      : { listingId: h.listing_id, platform: listings.value.find((l) => l.listing_id === h.listing_id)?.platform ?? '' },
  )
  Object.assign(form, {
    // 必须回填真实 name；勿用 keyTitle（路由展示名），否则保存会盖掉用户自命名
    name: scrubLegacyIds(k.name) || k.name,
    type: k.route_type === 'chain' ? 'chain' : 'default',
    pool: k.route_type === 'default' ? (k.hops?.[0]?.pool ?? '') : (pools.value[0]?.name ?? ''),
    hops: k.route_type === 'chain' ? hops : [],
    quota: k.limits.quota_cny?.toString() ?? '',
    h5: k.limits.rate_limit_5h_cny?.toString() ?? '',
    d1: k.limits.rate_limit_1d_cny?.toString() ?? '',
    d7: k.limits.rate_limit_7d_cny?.toString() ?? '',
    ips: (k.limits.ip_whitelist ?? []).join(', '),
    expires: k.limits.expires_at ? k.limits.expires_at.slice(0, 10) : '',
  })
  showForm.value = true
}

function num(s: string): number | undefined {
  const n = Number(s)
  return s.trim() && n > 0 ? n : undefined
}

const limits = computed<Limits>(() => ({
  quota_cny: num(form.quota),
  rate_limit_5h_cny: num(form.h5),
  rate_limit_1d_cny: num(form.d1),
  rate_limit_7d_cny: num(form.d7),
  ip_whitelist: form.ips.split(/[,\s]+/).filter(Boolean),
  expires_at: form.expires ? new Date(`${form.expires}T23:59:59`).toISOString() : undefined,
}))

async function save() {
  if (!form.name.trim()) {
    toast.error('请填写名称')
    return
  }
  const err = form.type === 'chain' ? validateChain(form.hops, cfg.config.max_hops) : form.pool ? null : '请选择默认分组'
  if (err) {
    toast.error(err)
    return
  }
  if (form.type === 'chain' && form.hops.some((h) => !h.pool && !listings.value.some((l) => l.listing_id === h.listingId))) {
    toast.error('所选挂单已移出商家清单或暂不可用，请重新选择。')
    return
  }
  const routeInput = toRoute(form.type, form.pool, form.hops)
  if (editing.value) {
    const ok = await run(() => buyer.updateKey(editing.value!.id, { name: form.name, route: routeInput, limits: limits.value }), '已保存')
    if (ok) {
      showForm.value = false
      keys.load()
    }
    return
  }
  const res = await run(() => buyer.createKey({ name: form.name, route: routeInput, limits: limits.value }))
  if (res) {
    showForm.value = false
    created.value = {
      key: res.key,
      platform: res.detail.platform ?? '',
      models: modelsFromHops(res.detail.hops),
    }
    keys.load()
  }
}

async function toggle(k: BuyerKey) {
  if (await run(() => buyer.setKeyEnabled(k.id, k.status !== 'active'), k.status === 'active' ? '已停用' : '已启用')) keys.load()
}

async function remove(k: BuyerKey) {
  if (!confirm(`删除 Key「${keyDisplayName(k)}」？删除后立即失效，不能恢复。`)) return
  if (await run(() => buyer.deleteKey(k.id), '已删除')) keys.load()
}

type KeyRole = 'pool' | 'merchant' | 'mixed' | 'unknown'
type KeyFilter = 'all' | KeyRole

const keyFilter = ref<KeyFilter>('all')
const moreOpen = reactive<Record<number, boolean>>({})

/** 买家侧展示用：优先市场标题，否则去掉 tm-pool- 前缀；路由仍用内部 name。 */
function poolLabel(name: string) {
  const p = pools.value.find((x) => x.name === name)
  const title = p?.market_title?.trim()
  if (title) return title
  const base = name.replace(/^tm-pool-/, '') || name
  return p?.platform === 'composite' ? `${base} · 平台保障池` : `${base} · 平台保障`
}

function listingOf(listingId?: number) {
  return listings.value.find((x) => x.listing_id === listingId)
}

function listingTitleOnly(listingId?: number) {
  const l = listingOf(listingId)
  if (!l) return '卖家挂单'
  return String(l.title || '').trim() || label('platform', l.platform).text
}

function listingHopLabel(listingId?: number) {
  const l = listingOf(listingId)
  if (!l) return '卖家挂单'
  const seller = String(l.seller_account || '').trim() || '卖家'
  return `${seller} · ${listingTitleOnly(listingId)}`
}

function hopText(h: { listing_id?: number; pool?: string }) {
  if (h.pool) return poolLabel(h.pool)
  return listingHopLabel(h.listing_id)
}

/** 历史 Key 名称里常有「商家 #id · 挂单 #id」，列表展示时去掉编号。 */
function scrubLegacyIds(name: string) {
  return String(name || '')
    .replace(/商家\s*#\d+/g, '卖家')
    .replace(/挂单\s*#\d+/g, '挂单')
    .replace(/\s*[·/]\s*挂单(?=\s*[·/]|$)/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s*[·/]\s*$/g, '')
    .trim()
}

function keyRole(k: BuyerKey): KeyRole {
  const hops = k.hops ?? []
  if (!hops.length) return k.route_type === 'default' ? 'pool' : 'unknown'
  const hasPool = hops.some((h) => !!h.pool)
  const hasListing = hops.some((h) => !!h.listing_id)
  if (hasPool && hasListing) return 'mixed'
  if (hasPool) return 'pool'
  if (hasListing) return 'merchant'
  return 'unknown'
}

function keyRoleLabel(role: KeyRole) {
  return ({ pool: '保障池', merchant: '商家挂单', mixed: '混合路由', unknown: '未分类' } as const)[role]
}

function keyRoleHint(k: BuyerKey) {
  switch (keyRole(k)) {
    case 'pool':
      return '日常调用 · 平台账号'
    case 'merchant':
      return '指定挂单白名单模型'
    case 'mixed':
      return '按跳顺序 · 挂单优先兜底池'
    default:
      return '查看路由确认去向'
  }
}

/** 路由摘要：池 / 挂单去向，作副标题用。 */
function keyRouteSummary(k: BuyerKey) {
  const hops = k.hops ?? []
  const role = keyRole(k)
  if (role === 'pool' && hops.length === 1 && hops[0]?.pool) return poolLabel(hops[0].pool)
  if (role === 'merchant' && hops.length === 1 && hops[0]?.listing_id) {
    return listingTitleOnly(hops[0].listing_id)
  }
  if (hops.length) {
    const resolved = hops.some((h) => h.pool || listingOf(h.listing_id))
    if (resolved) {
      return hops
        .map((h) => (h.pool ? poolLabel(h.pool) : listingTitleOnly(h.listing_id)))
        .join(' → ')
    }
  }
  return ''
}

/** 卡片主标题：优先用户自命名，方便助手「选用 Key」时辨认。 */
function keyTitle(k: BuyerKey) {
  const named = scrubLegacyIds(k.name) || String(k.name || '').trim()
  if (named) return named
  return keyRouteSummary(k) || '未命名 Key'
}

/** 确认框 / 弹窗用可读名（自命名优先）。 */
function keyDisplayName(k: BuyerKey) {
  return keyTitle(k)
}

function keyPlatformText(k: BuyerKey) {
  const plat = k.platform || ''
  if (!plat) return ''
  return label('platform', plat).text
}

function keySellerLine(k: BuyerKey) {
  if (keyRole(k) !== 'merchant') return ''
  const hop = (k.hops ?? []).find((h) => h.listing_id)
  if (!hop?.listing_id) return ''
  const l = listingOf(hop.listing_id)
  return String(l?.seller_account || '').trim()
}

const filteredKeys = computed(() => {
  const list = keys.data.value ?? []
  if (keyFilter.value === 'all') return list
  return list.filter((k) => keyRole(k) === keyFilter.value)
})

const keyFilterCounts = computed(() => {
  const list = keys.data.value ?? []
  const counts = { all: list.length, pool: 0, merchant: 0, mixed: 0, unknown: 0 }
  for (const k of list) counts[keyRole(k)] += 1
  return counts
})

function packForKey(keyId: number): QuotaPack | undefined {
  return (packs.data.value ?? []).find((p) => p.buyer_key_id === keyId && (p.status === 'active' || p.status === 'depleted'))
}

function packListingLabel(p: QuotaPack) {
  const l = listings.value.find((x) => x.listing_id === p.listing_id)
  if (!l) return '订阅套餐'
  const seller = String(l.seller_account || '').trim() || '卖家'
  const title = String(l.title || '').trim() || label('platform', l.platform).text
  return `${seller} · ${title}`
}

async function copy(text: string) {
  if (await copyText(text)) toast.success('已复制')
  else toast.error('复制失败，请手动选择后按 Ctrl/⌘+C')
}

function keyPlain(k: BuyerKey): string {
  return revealed[k.id]?.key ?? ''
}

/** 取回明文：优先用缓存，没有就向控制面要一次（接口返回 no-store，明文只留在内存里）。 */
async function plainOf(k: BuyerKey): Promise<string> {
  const cached = revealed[k.id]
  if (cached) return cached.key
  if (revealing.value) return ''
  revealing.value = k.id
  try {
    const res = await buyer.keySecret(k.id)
    revealed[k.id] = { key: res.key, platform: k.platform ?? '' }
    return res.key
  } catch (e) {
    toast.error(e)
    return ''
  } finally {
    revealing.value = 0
  }
}

function hide(k: BuyerKey) {
  delete revealed[k.id]
}

async function copyKey(k: BuyerKey) {
  const text = await plainOf(k)
  if (text) await copy(text)
}

/** 从挂单 hops 收集模型白名单；没有挂单时退回市场价目表。 */
function modelsFromHops(hops: BuyerKey['hops']): string[] {
  const out: string[] = []
  for (const h of hops ?? []) {
    if (!h.listing_id) continue
    const l = listings.value.find((x) => x.listing_id === h.listing_id)
    if (l?.models?.length) out.push(...l.models)
  }
  if (out.length) return [...new Set(out)]
  return cfg.config.price_models ?? []
}

function modelsForKey(k: BuyerKey): string[] {
  return modelsFromHops(k.hops)
}

/** 该 Key 的调用示例：按首跳平台取协议，模型优先用挂单白名单。 */
function sample(platform: string, key: string, models?: string[]) {
  return sampleRequest(platform, baseURL.value, key, models ?? cfg.config.price_models ?? [])
}

const createdSample = computed(() =>
  created.value ? sample(created.value.platform, created.value.key, created.value.models) : null,
)

async function openUseKey(k: BuyerKey) {
  const plain = await plainOf(k)
  if (!plain) {
    if (k.recoverable === false) toast.error('这个 Key 无法再次查看明文，请新建一个')
    return
  }
  useKeyTarget.value = {
    key: plain,
    platform: revealed[k.id]?.platform || k.platform || '',
    name: `${keyRoleLabel(keyRole(k))} · ${keyTitle(k)}`,
    models: modelsForKey(k),
  }
  useKeyOpen.value = true
}

async function openUseKeyCreated() {
  if (!created.value) return
  useKeyTarget.value = {
    key: created.value.key,
    platform: created.value.platform,
    name: '刚创建的 Key',
    models: created.value.models,
  }
  useKeyOpen.value = true
}

function executeCcsImport(apiKey: string, platform: string | undefined, clientType: CcSwitchClientType) {
  const deeplink = buildCcSwitchImportDeeplink({
    baseUrl: baseURL.value,
    platform: normalizeCcSwitchPlatform(platform),
    clientType,
    providerName: '闲猫',
    apiKey,
  })
  try {
    window.open(deeplink, '_self')
    setTimeout(() => {
      if (document.hasFocus()) toast.error('未检测到 CC Switch，请先安装后再导入，或改用「使用密钥」手动配置')
    }, 120)
  } catch {
    toast.error('未检测到 CC Switch，请先安装后再导入')
  }
}

async function importToCcs(k: BuyerKey) {
  const plain = await plainOf(k)
  if (!plain) {
    if (k.recoverable === false) toast.error('这个 Key 无法再次查看明文，请新建一个')
    return
  }
  const platform = normalizeCcSwitchPlatform(revealed[k.id]?.platform || k.platform)
  if (platform === 'antigravity') {
    ccsPending.value = k
    ccsClientOpen.value = true
    return
  }
  executeCcsImport(plain, platform, platform === 'gemini' ? 'gemini' : 'claude')
}

async function importCreatedToCcs() {
  if (!created.value) return
  const platform = normalizeCcSwitchPlatform(created.value.platform)
  if (platform === 'antigravity') {
    // 创建弹窗里的 Key 不在列表里，临时构造
    ccsPending.value = {
      id: 0,
      name: '刚创建的 Key',
      key_prefix: created.value.key.slice(0, 8),
      route_type: 'chain',
      status: 'active',
      limits: {},
      hops: null,
      platform: created.value.platform,
      recoverable: true,
      created_at: new Date().toISOString(),
    }
    revealed[0] = { key: created.value.key, platform: created.value.platform }
    ccsClientOpen.value = true
    return
  }
  executeCcsImport(created.value.key, platform, platform === 'gemini' ? 'gemini' : 'claude')
}

async function handleCcsClientSelect(clientType: CcSwitchClientType) {
  const k = ccsPending.value
  ccsClientOpen.value = false
  ccsPending.value = null
  if (!k) return
  const plain = k.id === 0 ? revealed[0]?.key : await plainOf(k)
  if (!plain) return
  executeCcsImport(plain, k.platform, clientType)
}

</script>

<template>
  <div>
    <div class="xm-keys-head">
      <PageHeader title="API Key" description="可给 Key 起自定义名称，助手选用时更好辨认；日常用保障池，指定卖家模型再建商家挂单 Key。">
        <RouterLink to="/buyer/merchants" class="xm-btn xm-btn-ghost">商家清单</RouterLink>
        <button type="button" class="xm-btn xm-btn-primary" data-guide="keys-create" @click="openCreate">创建 Key</button>
      </PageHeader>
    </div>

    <div v-if="(packs.data.value ?? []).length" class="xm-pack-list">
      <h2>我的订阅套餐</h2>
      <div v-for="p in packs.data.value" :key="p.id" class="xm-pack-row">
        <span class="xm-tag pack">订阅套餐</span>
        <span class="font-semibold">{{ packListingLabel(p) }}</span>
        <span>面额 ¥{{ p.face_value.toFixed(0) }} · 剩余 <b style="color:#ff5000">¥{{ p.remaining.toFixed(2) }}</b></span>
        <span style="color:#888">{{ p.status }}</span>
      </div>
    </div>

    <div class="xm-keys-toolbar" data-guide="keys-base">
      <span class="lab">Base URL</span>
      <code>{{ baseURL }}</code>
      <button type="button" class="xm-btn xm-btn-sm xm-btn-primary" @click="copy(baseURL)">复制</button>
      <span class="tip">SDK 换成此地址；Claude Code / 通用 → 保障池；指定挂单模型 → 商家挂单</span>
    </div>

    <div v-if="keys.loading.value && !keys.data.value?.length" class="py-10 text-center text-[#888]">加载中…</div>
    <div v-else-if="!keys.data.value?.length" class="xm-key-card py-10 text-center text-[#888]">还没有 Key，先创建一个或去市场选用闲置TOKEN。</div>
    <template v-else>
      <div class="xm-key-filters" role="tablist" aria-label="按职责筛选">
        <button
          v-for="f in ([
            { id: 'all', label: '全部' },
            { id: 'pool', label: '保障池' },
            { id: 'merchant', label: '商家挂单' },
            { id: 'mixed', label: '混合路由' },
          ] as const)"
          :key="f.id"
          type="button"
          role="tab"
          class="xm-key-filter"
          :class="{ on: keyFilter === f.id }"
          :aria-selected="keyFilter === f.id"
          @click="keyFilter = f.id"
        >
          {{ f.label }}
          <span class="n">{{ keyFilterCounts[f.id] }}</span>
        </button>
      </div>

      <div v-if="!filteredKeys.length" class="xm-key-card py-8 text-center text-[#888]">当前筛选下没有 Key。</div>
      <div v-else class="xm-card-list xm-key-list">
        <article
          v-for="(k, ki) in filteredKeys"
          :key="k.id"
          class="xm-key-card xm-key-card--role xm-key-card--compact"
          :class="`is-${keyRole(k)}`"
          :data-guide="ki === 0 ? 'keys-card' : undefined"
        >
          <div class="xm-key-row">
            <div class="xm-key-main">
              <div class="xm-key-badges">
                <span class="xm-tag" :class="`role-${keyRole(k)}`">{{ keyRoleLabel(keyRole(k)) }}</span>
                <span v-if="keyPlatformText(k)" class="xm-tag plat">{{ keyPlatformText(k) }}</span>
                <span class="xm-tag" :class="k.status === 'active' ? 'on' : 'off'">{{ k.status === 'active' ? '使用中' : k.status }}</span>
                <span v-if="packForKey(k.id)" class="xm-tag pack">订阅套餐</span>
                <span v-if="k.limit_blocked_until" class="xm-tag warn">已限额</span>
              </div>
              <div class="xm-key-titleline">
                <h3 class="xm-key-title" :title="k.name">{{ keyTitle(k) }}</h3>
                <span class="xm-key-duty">{{ keyRoleHint(k) }}</span>
                <span v-if="keySellerLine(k)" class="xm-key-seller">· {{ keySellerLine(k) }}</span>
              </div>
              <div
                v-if="keyRouteSummary(k) && scrubLegacyIds(k.name) && keyRouteSummary(k) !== scrubLegacyIds(k.name)"
                class="xm-key-route-sum"
              >
                路由 {{ keyRouteSummary(k) }}
              </div>
              <div class="xm-key-sub">
                <span class="prefix">{{ k.key_prefix }}…</span>
                <span v-if="packForKey(k.id)" class="xm-key-quota">
                  已用 ¥{{ (packForKey(k.id)!.face_value - packForKey(k.id)!.remaining).toFixed(2) }}
                  / ¥{{ packForKey(k.id)!.face_value.toFixed(0) }}
                </span>
                <span v-else-if="k.limits.quota_cny" class="xm-key-quota">额度 {{ money(k.limits.quota_cny) }}</span>
                <span v-if="k.limits.rate_limit_5h_cny" class="xm-key-quota">5h {{ money(k.limits.rate_limit_5h_cny) }}</span>
                <span v-if="k.limit_blocked_until" class="xm-key-quota warn">限至 {{ dateTime(k.limit_blocked_until) }}</span>
                <span class="xm-key-time">{{ dateTime(k.created_at) }}</span>
              </div>
            </div>

            <div class="xm-key-mid" aria-label="调用路由">
              <div class="xm-hops">
                <template v-for="(h, i) in k.hops ?? []" :key="h.position">
                  <span v-if="i > 0" class="xm-arrow">→</span>
                  <span class="xm-hop" :class="{ pool: !!h.pool, listing: !!h.listing_id }">
                    <span class="kind">{{ h.pool ? '池' : '单' }}</span>
                    <span class="txt">{{ hopText(h) }}<template v-if="packForKey(k.id) && i === 0"> · 剩¥{{ packForKey(k.id)!.remaining.toFixed(2) }}</template></span>
                    <span v-if="h.state === 'skipped'" class="xm-tag warn" title="已移出商家清单或挂单暂不可用，不参与当前调用">已跳过</span>
                    <span v-else-if="h.state === 'frozen'" class="xm-tag warn" title="内部凭证被对账冻结；保存编辑可尝试恢复，或联系客服">已冻结</span>
                    <span v-else-if="h.state === 'provisioning'" class="xm-tag warn">开通中</span>
                  </span>
                </template>
                <span v-if="!(k.hops ?? []).length" class="xm-key-route-empty">未配置跳点</span>
              </div>
            </div>

            <div class="xm-key-actions">
              <button
                type="button"
                class="xm-btn xm-btn-primary xm-btn-sm"
                :data-guide="ki === 0 ? 'keys-use' : undefined"
                :disabled="revealing === k.id || k.recoverable === false"
                @click="openUseKey(k)"
              >使用密钥</button>
              <button type="button" class="xm-btn xm-btn-ghost xm-btn-sm" :disabled="revealing === k.id" @click="copyKey(k)">
                {{ keyPlain(k) ? '复制 Key' : '查看并复制' }}
              </button>
              <button type="button" class="xm-btn xm-btn-ghost xm-btn-sm" :aria-expanded="!!moreOpen[k.id]" @click="moreOpen[k.id] = !moreOpen[k.id]">
                {{ moreOpen[k.id] ? '收起' : '更多' }}
              </button>
            </div>
          </div>

          <div v-if="moreOpen[k.id]" class="xm-key-more">
            <button
              type="button"
              class="xm-btn xm-btn-ghost xm-btn-sm"
              :data-guide="ki === 0 ? 'keys-ccs' : undefined"
              :disabled="revealing === k.id || k.recoverable === false"
              @click="importToCcs(k)"
            >导入到 CCS</button>
            <RouterLink
              v-if="k.status === 'active' && k.recoverable !== false"
              class="xm-btn xm-btn-ghost xm-btn-sm"
              :to="{ path: '/buyer/client-import', query: { key: String(k.id) } }"
            >更多客户端</RouterLink>
            <button v-if="keyPlain(k)" type="button" class="xm-btn xm-btn-ghost xm-btn-sm" @click="hide(k)">隐藏明文</button>
            <button type="button" class="xm-btn xm-btn-ghost xm-btn-sm" @click="openEdit(k)">重命名 / 编辑</button>
            <button type="button" class="xm-btn xm-btn-ghost xm-btn-sm" :disabled="busy || k.status === 'provisioning'" @click="toggle(k)">
              {{ k.status === 'active' ? '停用' : '启用' }}
            </button>
            <button type="button" class="xm-btn xm-btn-ghost xm-btn-sm xm-btn-danger" :disabled="busy" @click="remove(k)">删除</button>
          </div>

          <div v-if="keyPlain(k)" class="xm-key-plain">
            <code>{{ keyPlain(k) }}</code>
          </div>
          <div v-if="keyPlain(k)" class="xm-key-sample">
            <div class="lab">调用示例 · {{ sample(k.platform ?? '', keyPlain(k), modelsForKey(k)).label }}</div>
            <pre class="codeblock">{{ sample(k.platform ?? '', keyPlain(k), modelsForKey(k)).code }}</pre>
            <button type="button" class="xm-btn xm-btn-ghost xm-btn-sm" @click="copy(sample(k.platform ?? '', keyPlain(k), modelsForKey(k)).code)">复制示例</button>
            <p class="hint">{{ sample(k.platform ?? '', keyPlain(k), modelsForKey(k)).note }}</p>
          </div>
          <div v-else-if="k.recoverable === false" class="xm-meta">
            <span>这个 Key 创建较早，平台没有保存明文，无法再次查看；需要明文请新建一个 Key。</span>
          </div>
        </article>
      </div>
    </template>

    <ModalDialog v-model:open="showForm" :title="editing ? '编辑 Key' : '创建 Key'" wide>
      <div>
        <label class="label" for="kname">自定义名称</label>
        <input
          id="kname"
          v-model="form.name"
          class="input"
          maxlength="100"
          placeholder="例如：公司 Codex、个人 Claude"
        />
        <p class="hint mt-1">助手里「选用 Key」会显示这个名字，建议起好辨认的称呼。</p>
      </div>
      <div>
        <div class="label">路由</div>
        <p class="hint mb-3">只可选择商家清单内当前可用的挂单。<RouterLink to="/buyer/merchants" class="underline">管理商家清单</RouterLink> · <RouterLink to="/" class="underline">去市场挑商家</RouterLink></p>
        <p v-if="listingsLoading" role="status" class="hint mb-2">正在加载商家挂单…</p>
        <p v-else-if="listingsError" role="alert" class="mb-2 text-sm text-red-700">商家挂单加载失败。<button type="button" class="underline" @click="loadMerchantListings">重试</button></p>
        <p v-else-if="!listings.length" class="hint mb-2">清单里暂无可用挂单，可先加入商家或使用平台默认分组。</p>
        <RouteEditor v-model:type="form.type" v-model:pool="form.pool" v-model:hops="form.hops" :listings="listings" :pools="pools" :max-hops="cfg.config.max_hops" />
      </div>
      <details class="border border-ink-200 bg-paper/60 p-3">
        <summary class="cursor-pointer text-sm font-medium text-slate-700">限制（可选）</summary>
        <div class="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label class="label" for="quota">总花费上限（元）</label>
            <input id="quota" v-model="form.quota" class="input" inputmode="decimal" />
          </div>
          <div>
            <label class="label" for="h5">每 5 小时上限</label>
            <input id="h5" v-model="form.h5" class="input" inputmode="decimal" />
          </div>
          <div>
            <label class="label" for="d1">每天上限</label>
            <input id="d1" v-model="form.d1" class="input" inputmode="decimal" />
          </div>
          <div>
            <label class="label" for="d7">每 7 天上限</label>
            <input id="d7" v-model="form.d7" class="input" inputmode="decimal" />
          </div>
          <div class="sm:col-span-2">
            <label class="label" for="ips">IP 白名单（逗号分隔，支持 CIDR）</label>
            <input id="ips" v-model="form.ips" class="input" placeholder="203.0.113.0/24, 198.51.100.7" />
          </div>
          <div>
            <label class="label" for="exp">到期日</label>
            <DateField id="exp" v-model="form.expires" placeholder="可选到期日" />
          </div>
        </div>
        <p class="hint">花费限额按已入账用量统计，有几分钟延迟。</p>
      </details>
      <template #footer>
        <button class="btn-secondary" @click="showForm = false">取消</button>
        <button class="btn-primary" :disabled="busy || (form.type === 'chain' && listingsLoading)" @click="save">{{ editing ? '保存' : '创建' }}</button>
      </template>
    </ModalDialog>

    <ModalDialog :open="!!created" title="Key 已创建" @update:open="(v: boolean) => !v && (created = null)">
      <p class="text-sm text-amber-700">稍后也可以在买家中心再次查看和复制这个 Key。</p>
      <div class="flex items-center gap-2">
        <code class="flex-1 break-all rounded-xl border border-black/10 !bg-[#fafafa] !px-3 !py-2 text-sm">{{ created?.key }}</code>
        <button class="btn-secondary btn-sm" @click="copy(created!.key)">复制</button>
      </div>
      <div v-if="createdSample">
        <div class="label">调用示例 · {{ createdSample.label }}</div>
        <pre class="codeblock">{{ createdSample.code }}</pre>
        <button class="btn-secondary btn-sm" @click="copy(createdSample.code)">复制示例</button>
        <p class="hint">{{ createdSample.note }}</p>
      </div>
      <template #footer>
        <button type="button" class="btn-secondary" @click="importCreatedToCcs">导入到 CCS</button>
        <button type="button" class="btn-secondary" @click="openUseKeyCreated">使用密钥</button>
        <button class="btn-primary" @click="created = null">关闭</button>
      </template>
    </ModalDialog>

    <UseKeyModal
      v-model:open="useKeyOpen"
      :api-key="useKeyTarget?.key ?? ''"
      :base-url="baseURL"
      :platform="useKeyTarget?.platform"
      :key-name="useKeyTarget?.name"
      :models="useKeyTarget?.models"
    />

    <ModalDialog :open="ccsClientOpen" title="选择 CCS 客户端" @update:open="(v: boolean) => !v && (ccsClientOpen = false, ccsPending = null)">
      <p class="hint mb-3">Antigravity 可导入为 Claude Code 或 Gemini CLI，请选择你要使用的客户端。</p>
      <div class="flex flex-col gap-2">
        <button type="button" class="btn-primary" @click="handleCcsClientSelect('claude')">Claude Code</button>
        <button type="button" class="btn-secondary" @click="handleCcsClientSelect('gemini')">Gemini CLI</button>
      </div>
      <template #footer>
        <button type="button" class="btn-secondary" @click="ccsClientOpen = false; ccsPending = null">取消</button>
      </template>
    </ModalDialog>

    <ProductGuideCoach
      :open="coachOpen"
      :step-index="coachIdx"
      :step-total="BUYER_COACH.length"
      :title="coachTip.title"
      :body="coachTip.body"
      :primary-label="coachTip.primary"
      :secondary-label="'secondary' in coachTip ? coachTip.secondary : undefined"
      :spotlight="coachTip.spotlight"
      @close="endBuyerCoach"
      @primary="buyerCoachPrimary"
      @secondary="buyerCoachSecondary"
    />
  </div>
</template>
