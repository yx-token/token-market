<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { buyer, market } from '@/api'
import { merchants } from '@/api/merchants'
import { isTested } from '@/api/market-detection'
import type { BuyerKey, MarketItem, PoolItem } from '@/api/types'
import { useLoader } from '@/composables/useAsync'
import { startProductGuide } from '@/composables/useProductGuide'
import MarketListingCard from '@/components/MarketListingCard.vue'
import ModalDialog from '@/components/ModalDialog.vue'
import { useAuth } from '@/stores/auth'
import { useConfig } from '@/stores/config'
import { useLoginModal } from '@/stores/loginModal'
import { useMarketDiscovery } from '@/stores/marketDiscovery'
import { useToast } from '@/stores/toast'
import { copyText } from '@/utils/clipboard'
import { sampleRequest } from '@/utils/keySample'
import {
  apiToPlat,
  brandAction,
  brandIconFor,
  coverFor,
  platBrands,
  type FeedSku,
  type MarketAction,
  type PlatBrand,
} from '@/market/config'

const route = useRoute()
const router = useRouter()
const auth = useAuth()
const loginModal = useLoginModal()
const toast = useToast()
const appCfg = useConfig()
const discoveryStore = useMarketDiscovery()
const cfg = computed(() => discoveryStore.cfg)
const openingId = ref('')
const created = ref<{ key: string; platform: string; title: string; reused?: boolean } | null>(null)
const edgeBase = computed(() => appCfg.config.edge_url || window.location.origin)
const createdSample = computed(() =>
  created.value ? sampleRequest(created.value.platform, edgeBase.value, created.value.key, appCfg.config.price_models ?? []) : null,
)

/** 已有启用中、且路由正好指向该保障池的 Key（默认分组或单跳 chain）。 */
function findPoolKey(keys: BuyerKey[] | null | undefined, poolName: string): BuyerKey | undefined {
  const list = (keys ?? []).filter((k) => k.status === 'active')
  const exact = list.filter((k) => {
    const hops = k.hops ?? []
    if (k.route_type === 'default') return (hops[0]?.pool || '') === poolName
    return hops.length === 1 && hops[0]?.pool === poolName
  })
  if (!exact.length) return undefined
  return exact.reduce((a, b) => (a.id >= b.id ? a : b))
}
const heroQ = ref('')
const viewMode = ref<'grid' | 'list'>('grid')
const showAllBrands = ref(false)
const trendTab = ref<'hot' | 'price'>('hot')
const guideOpen = ref(false)
const helpTab = ref<'buyer' | 'seller'>('buyer')
const keyClient = ref<'claude' | 'openai' | 'curl'>('claude')

const helpEdgeBase = computed(() => (appCfg.config.edge_url || window.location.origin).replace(/\/$/, ''))

const KEY_CLIENTS = [
  { id: 'claude' as const, label: 'Claude Code' },
  { id: 'openai' as const, label: 'Codex / OpenAI' },
  { id: 'curl' as const, label: 'curl 探测' },
]

const keySnippets = computed(() => {
  const base = helpEdgeBase.value
  const key = 'YOUR_API_KEY'
  return {
    claudeEnv: `export ANTHROPIC_BASE_URL="${base}"\nexport ANTHROPIC_AUTH_TOKEN="${key}"\nexport CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`,
    claudeJson: `{\n  "env": {\n    "ANTHROPIC_BASE_URL": "${base}",\n    "ANTHROPIC_AUTH_TOKEN": "${key}"\n  }\n}`,
    openaiEnv: `export OPENAI_BASE_URL="${base}/v1"\nexport OPENAI_API_KEY="${key}"`,
    curl: `curl ${base}/v1/messages \\\n  -H "x-api-key: ${key}" \\\n  -H "anthropic-version: 2023-06-01" \\\n  -H "content-type: application/json" \\\n  -d '{"model":"claude-sonnet-4-5","max_tokens":64,"messages":[{"role":"user","content":"ping"}]}'`,
  }
})

function openGuide(tab: 'buyer' | 'seller' = 'buyer') {
  helpTab.value = tab
  keyClient.value = 'claude'
  guideOpen.value = true
}

function closeGuide() {
  guideOpen.value = false
  if (route.hash === '#guide' || route.hash === '#guide-seller') {
    router.replace({ path: route.path, query: route.query, hash: '' })
  }
}

function guideGo(path: string) {
  closeGuide()
  if (!auth.loggedIn && (path.startsWith('/buyer') || path.startsWith('/seller'))) {
    loginModal.show({ redirect: path })
    return
  }
  if (path === '/seller/publish') {
    goPublish()
    return
  }
  router.push(path)
}

function guideGoFeed() {
  closeGuide()
  if (route.path !== '/') {
    router.push('/')
    return
  }
  requestAnimationFrame(() => document.getElementById('feed')?.scrollIntoView({ behavior: 'smooth' }))
}

function guideOpenSupport() {
  closeGuide()
  window.dispatchEvent(new CustomEvent('market-open-support'))
}

/** 进入真实页面并启动操作引导（高亮 + 教练气泡） */
function startBuyerKeyGuide() {
  closeGuide()
  const path = '/buyer/keys?guide=1'
  if (!auth.loggedIn) {
    loginModal.show({ redirect: path })
    return
  }
  startProductGuide('buyer-key', 0)
  router.push({ path: '/buyer/keys', query: { guide: '1' } })
}

function startSellerPublishGuide() {
  closeGuide()
  const path = '/seller/publish?guide=1'
  if (!auth.loggedIn) {
    loginModal.show({ redirect: path })
    return
  }
  startProductGuide('seller-publish')
  router.push({ path: '/seller/publish', query: { guide: '1' } })
}

const MODEL_TYPES = [
  { id: 'all', label: '大语言模型' },
  { id: 'channel', label: '多模态' },
  { id: 'pack', label: '图像生成' },
  { id: 'low_rate', label: '视频生成' },
  { id: 'coding', label: 'Embedding' },
  { id: 'pool', label: '其他' },
] as const

/** 设计稿提供方；映射到站内 plat / q */
const PROVIDERS = [
  { label: 'OpenAI', plat: 'ChatGPT' },
  { label: 'Anthropic', plat: 'Claude' },
  { label: 'Google', plat: 'Gemini' },
  { label: '阿里云', q: '通义' },
  { label: '腾讯云', q: '混元' },
  { label: '智谱AI', plat: '智谱' },
  { label: 'DeepSeek', q: 'DeepSeek' },
  { label: '其他', plat: '' },
] as const

const STOCK_BUCKETS = [
  { id: '', label: '额度不限' },
  { id: 'any', label: '1 亿以下' },
  { id: 'mid', label: '1 亿 – 10 亿' },
  { id: 'hi', label: '10 亿 – 50 亿' },
  { id: 'pack', label: '50 亿以上' },
] as const

const PRICE_PRESETS = [
  { id: '', label: '价格不限', min: '', max: '' },
  { id: 'le05', label: '≤ 0.50×', min: '', max: '0.5' },
  { id: 'le08', label: '≤ 0.80×', min: '', max: '0.8' },
  { id: 'le10', label: '≤ 1.00×', min: '', max: '1' },
  { id: 'gt10', label: '> 1.00×', min: '1', max: '' },
] as const

async function copy(text: string) {
  if (await copyText(text)) toast.success('已复制')
  else toast.error('复制失败，请手动选择后按 Ctrl/⌘+C')
}

async function quickOpen(sku: FeedSku) {
  if (sku.kind === 'pack') return
  if (!auth.loggedIn) {
    loginModal.show({ redirect: '/' })
    return
  }
  if (openingId.value) return
  openingId.value = sku.id
  try {
    if (!sku.pool) {
      if (!sku.sellerId || !sku.listingId) throw new Error('商家信息暂不可用，请刷新后重试')
      await merchants.add(sku.sellerId)
      toast.success('已加入商家清单，请选择挂单并设置调用顺序')
      await router.push({ path: '/buyer/keys', query: { listing: sku.listingId } })
      return
    }
    if (!sku.poolName) throw new Error('保障池信息暂不可用，请刷新后重试')

    // 同一保障池已有可用 Key：复用，避免每次「选用」都新建
    const existing = findPoolKey(await buyer.keys(), sku.poolName)
    if (existing) {
      if (existing.recoverable) {
        const secret = await buyer.keySecret(existing.id)
        created.value = {
          key: secret.key,
          platform: existing.platform || sku.apiPlatform || '',
          title: sku.title,
          reused: true,
        }
      } else {
        toast.info('已有可用 Key，请到买家中心查看')
        await router.push('/buyer/keys')
      }
      return
    }

    const name = sku.title.slice(0, 64) || '平台保障池'
    const res = await buyer.createKey({
      name,
      route: { type: 'default', pool: sku.poolName },
      limits: {},
    })
    created.value = {
      key: res.key,
      platform: res.detail.platform || sku.apiPlatform || '',
      title: sku.title,
      reused: false,
    }
  } catch (e) {
    toast.error(e instanceof Error ? e.message : '开通失败')
  } finally {
    openingId.value = ''
  }
}

const state = reactive({
  kind: 'all' as string,
  plat: '',
  grade: '',
  sort: 'default',
  q: '',
  tag: '',
  model: '',
  priceMin: '',
  priceMax: '',
  stock: '',
  feedTab: 'all' as 'all' | 'hot' | 'new',
})

const modelChoices = ref<string[]>([])
let modelRequest = 0
let lastModelItems: MarketItem[] | null = []
const listings = useLoader(async () => {
  const serial = ++modelRequest
  try {
    const items = await market.listings({ sort: 'price', limit: '200', ...(state.model ? { model: state.model } : {}) })
    if (serial !== modelRequest) return lastModelItems
    lastModelItems = items
    modelChoices.value = [...new Set([...modelChoices.value, ...(items ?? []).flatMap((it) => it.models ?? [])])].sort()
    return items
  } catch (e) {
    if (serial !== modelRequest) return lastModelItems
    throw e
  }
}, [] as MarketItem[] | null)
const pools = useLoader(() => market.pools(), [] as PoolItem[] | null)

function syncFromRoute() {
  state.kind = typeof route.query.kind === 'string' ? route.query.kind : 'all'
  state.plat = typeof route.query.plat === 'string' ? route.query.plat : ''
  state.tag = typeof route.query.tag === 'string' ? route.query.tag : ''
  state.q = typeof route.query.q === 'string' ? route.query.q : ''
  heroQ.value = state.q
  state.grade = typeof route.query.grade === 'string' ? route.query.grade : state.grade
  const model = typeof route.query.model === 'string' ? route.query.model.trim() : ''
  state.model = model
}

function applyAction(action: MarketAction) {
  if (action.href) {
    router.push(action.href)
    return
  }
  const query: Record<string, string> = {}
  if (action.kindTab && action.kindTab !== 'all') query.kind = action.kindTab
  if (action.plat !== undefined && action.plat !== '') query.plat = action.plat
  if (action.tag) query.tag = action.tag
  if (action.q) query.q = action.q
  router.push({ path: '/', query })
  document.getElementById('feed')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function setKind(kind: string) {
  const query = { ...route.query } as Record<string, string>
  if (kind && kind !== 'all') query.kind = kind
  else delete query.kind
  delete query.tag
  delete query.plat
  router.replace({ query })
}

/** 模型类型：设计稿文案；行为映射到现有 kind/tag/plat */
function setModelType(id: string) {
  if (id === 'all') {
    setKind('all')
    return
  }
  if (id === 'channel') {
    setKind('channel')
    return
  }
  if (id === 'pack') {
    setKind('pack')
    return
  }
  if (id === 'pool') {
    const query = { ...route.query } as Record<string, string>
    delete query.kind
    delete query.tag
    query.plat = '保障池'
    router.replace({ query })
    return
  }
  const query = { ...route.query } as Record<string, string>
  delete query.kind
  delete query.plat
  query.tag = id
  router.replace({ query })
}

function modelTypeOn(id: string) {
  if (id === 'all') return (!state.kind || state.kind === 'all') && !state.tag && state.plat !== '保障池'
  if (id === 'channel' || id === 'pack') return state.kind === id && !state.tag
  if (id === 'pool') return state.plat === '保障池'
  return state.tag === id
}

function providerOn(p: { label: string; plat?: string; q?: string }) {
  if (p.plat) return state.plat === p.plat
  if (p.q) return state.q === p.q
  return false
}

const modelTypeValue = computed(() => {
  for (const t of MODEL_TYPES) {
    if (modelTypeOn(t.id)) return t.id
  }
  return 'all'
})

const providerValue = computed(() => {
  const hit = PROVIDERS.find((p) => providerOn(p))
  return hit?.label ?? ''
})

function onProviderSelect(label: string) {
  if (!label) {
    const query = { ...route.query } as Record<string, string>
    delete query.plat
    delete query.q
    router.replace({ query })
    return
  }
  const p = PROVIDERS.find((x) => x.label === label)
  if (!p) return
  if ('plat' in p && p.plat) applyAction({ plat: p.plat })
  else if ('q' in p && p.q) applyAction({ q: p.q })
  else {
    const query = { ...route.query } as Record<string, string>
    delete query.plat
    delete query.q
    router.replace({ query })
  }
}

const pricePresetValue = computed(() => {
  const min = state.priceMin
  const max = state.priceMax
  const hit = PRICE_PRESETS.find((p) => p.min === min && p.max === max)
  return hit?.id ?? ''
})

function onPricePreset(id: string) {
  const p = PRICE_PRESETS.find((x) => x.id === id) ?? PRICE_PRESETS[0]
  state.priceMin = p.min
  state.priceMax = p.max
}

function heroSearch() {
  const q = heroQ.value.trim()
  const query = { ...route.query } as Record<string, string>
  if (q) query.q = q
  else delete query.q
  router.push({ path: '/', query })
  document.getElementById('feed')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function applyModel(model: string) {
  const query = { ...route.query }
  if (model) query.model = model
  else delete query.model
  router.replace({ query })
}

function scrollToFilters() {
  document.getElementById('market-filters')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function resetFilters() {
  state.grade = ''
  state.sort = 'default'
  state.priceMin = ''
  state.priceMax = ''
  state.stock = ''
  state.feedTab = 'all'
  router.replace({ path: '/', query: {} })
}

function goPublish() {
  if (auth.loggedIn) router.push('/seller/publish')
  else loginModal.show({ redirect: '/seller/publish' })
}

function toSku(it: MarketItem): FeedSku {
  const plat = apiToPlat[it.platform] || it.platform
  const isPack = it.sku_kind === 'pack' || it.mode === 'pack'
  const stockLeft = Math.max(0, (it.stock ?? 0) - (it.stock_sold ?? 0))
  const cats = it.categories ?? []
  return {
    id: `l-${it.listing_id}`,
    listingId: it.listing_id,
    sellerId: it.seller_id,
    detectionStatus: it.detection_status,
    modelChecks: it.model_checks,
    models: it.models ?? [],
    apiPlatform: it.platform,
    kind: isPack ? 'pack' : 'channel',
    plat,
    tier: it.tier || '',
    title: it.title || `${plat}${it.tier ? ` · ${it.tier}` : ''} · ${isPack ? '订阅套餐' : '按量通道'}`,
    img: coverFor(plat, it.listing_id),
    mult: it.price,
    min: it.min_amount ?? 0,
    face: it.face_value,
    stock: stockLeft,
    grade: isTested(it.detection_status) ? it.grade || '' : '',
    success: it.success_rate_24h ?? 0,
    ttft: Math.round(it.ttft_p50_ms ?? 0),
    badge: isPack ? '订阅套餐' : cats.includes('low_rate') || it.price <= 0.55 ? '低倍率' : undefined,
    categories: cats,
    inspectionMode: it.inspection_mode,
    qualityChecks: it.quality_checks,
    lastCheckedAt: it.last_checked_at,
    sellerAvgRating: it.seller_avg_rating,
    sellerRatingCount: it.seller_rating_count,
    sellerAccount: it.seller_account?.trim() || undefined,
  }
}

function toPoolSku(p: PoolItem): FeedSku {
  const plat = apiToPlat[p.platform] || (p.platform === 'composite' ? '保障池' : p.platform)
  const base = p.name.replace(/^tm-pool-/, '') || p.name
  return {
    id: `pool-${p.id || p.name}`,
    poolName: p.name,
    apiPlatform: p.platform,
    kind: 'channel',
    plat,
    tier: '',
    title: p.market_title || `${base} · 平台保障`,
    desc: p.market_description || undefined,
    img: coverFor(plat === '保障池' ? 'Claude' : plat, p.id || p.name),
    mult: p.price,
    min: 0,
    grade: 'S',
    success: 0.99,
    ttft: 320,
    pool: true,
    badge: '平台官方',
  }
}

const codingPlats = new Set(['Kimi', '智谱', 'MiniMax', 'OpenCode'])

function hasCat(s: FeedSku, id: string) {
  return (s.categories ?? []).includes(id)
}

const allSkus = computed(() => {
  const listingSkus = (listings.data.value ?? []).map(toSku)
  const poolSkus = (pools.data.value ?? []).filter((p) => p.market_published).map(toPoolSku)
  return [...poolSkus, ...listingSkus]
})

const popularBrands = computed(() => {
  const preferred = ['OpenAI', 'Claude', 'Gemini', 'DeepSeek', 'Qwen', 'Llama', '智谱', 'Mistral', '可灵']
  const byLabel = new Map(platBrands.map((b) => [b.label, b]))
  const picks: (PlatBrand & { count: number })[] = []
  for (const label of preferred) {
    const b = byLabel.get(label) || platBrands.find((x) => x.plat === label)
    if (b) {
      picks.push({
        ...b,
        count: allSkus.value.filter(
          (s) => s.plat === b.plat || (b.q && s.title.toLowerCase().includes(b.q.toLowerCase())),
        ).length,
      })
    }
  }
  return picks
})

const brandWall = computed(() => {
  if (showAllBrands.value) {
    const counts = new Map<string, number>()
    for (const s of allSkus.value) {
      if (!s.plat || s.plat === '保障池') continue
      counts.set(s.plat, (counts.get(s.plat) || 0) + 1)
    }
    return [...platBrands]
      .map((b) => ({ ...b, count: b.plat ? counts.get(b.plat) || 0 : 0 }))
      .slice(0, 24)
  }
  return popularBrands.value
})

function brandIsOn(b: { plat: string; q?: string; label: string }) {
  if (b.plat && state.plat === b.plat) return true
  const qq = b.q || (!b.plat ? b.label : '')
  return !!qq && state.q === qq
}

function pickBrand(b: { plat: string; q?: string; label: string }) {
  applyAction(brandAction(b))
}

const feedSkus = computed(() => {
  let list = [...allSkus.value]
  if (state.model) list = list.filter((s) => !s.pool && (!s.models?.length || s.models.includes(state.model)))
  if (state.kind === 'pack' || state.kind === 'channel') list = list.filter((s) => s.kind === state.kind)
  if (state.plat === '保障池') list = list.filter((s) => s.pool || s.plat === '保障池')
  else if (state.plat) list = list.filter((s) => s.plat === state.plat)
  if (state.grade) list = list.filter((s) => s.grade === state.grade)
  if (state.tag === 'low_rate') list = list.filter((s) => hasCat(s, 'low_rate') || (s.kind === 'channel' && s.mult <= 0.55))
  else if (state.tag === 'grade_s') list = list.filter((s) => s.grade === 'S')
  else if (state.tag === 'coding') list = list.filter((s) => hasCat(s, 'coding') || codingPlats.has(s.plat))
  else if (state.tag === 'refundable' || state.tag === 'pack') list = list.filter((s) => s.kind === 'pack')
  else if (state.tag === 'consignment') list = list.filter((s) => s.kind === 'channel' && !s.pool)
  else if (state.tag) list = list.filter((s) => hasCat(s, state.tag))
  if (state.q) {
    const q = state.q.toLowerCase()
    list = list.filter((s) => (s.plat + ' ' + s.tier + ' ' + s.title + ' ' + (s.desc ?? '')).toLowerCase().includes(q))
  }
  const min = Number(state.priceMin)
  const max = Number(state.priceMax)
  if (Number.isFinite(min) && state.priceMin !== '') {
    list = list.filter((s) => (s.kind === 'pack' ? (s.face ?? 0) : s.mult) >= min)
  }
  if (Number.isFinite(max) && state.priceMax !== '') {
    list = list.filter((s) => (s.kind === 'pack' ? (s.face ?? 0) : s.mult) <= max)
  }
  if (state.stock === 'any' || state.stock === 'mid' || state.stock === 'hi') {
    list = list.filter((s) => s.pool || (s.stock ?? 0) > 0 || s.kind === 'channel')
  }
  if (state.stock === 'pack') list = list.filter((s) => s.kind === 'pack' && (s.stock ?? 0) > 0)

  if (state.feedTab === 'hot') {
    list = list.filter((s) => s.pool || s.success >= 0.95 || s.mult <= 0.6 || s.badge)
    list.sort((a, b) => b.success - a.success || a.mult - b.mult)
  } else if (state.feedTab === 'new') {
    list = [...list].reverse()
  } else if (state.sort === 'price') {
    list.sort((a, b) => (a.kind === 'pack' ? (a.face ?? 0) : a.mult) - (b.kind === 'pack' ? (b.face ?? 0) : b.mult))
  } else if (state.sort === 'price_desc') {
    list.sort((a, b) => (b.kind === 'pack' ? (b.face ?? 0) : b.mult) - (a.kind === 'pack' ? (a.face ?? 0) : a.mult))
  } else if (state.sort === 'success') list.sort((a, b) => b.success - a.success)
  else if (state.sort === 'ttft') list.sort((a, b) => a.ttft - b.ttft)
  else if (cfg.value.feed.pin_pool_first) list.sort((a, b) => Number(!!b.pool) - Number(!!a.pool))
  return list
})

const marketTrends = computed(() => {
  const channels = [...allSkus.value]
    .filter((s) => s.kind === 'channel')
    .sort((a, b) => (trendTab.value === 'price' ? a.mult - b.mult : b.success - a.success))
    .slice(0, 5)
  return channels.map((s, i) => {
    const save = s.mult > 0 && s.mult < 1 ? -Math.round((1 - s.mult) * 100) : 0
    return {
      rank: i + 1,
      name: s.title.replace(/·.*$/, '').trim() || s.plat,
      plat: s.plat,
      icon: brandIconFor(s.plat) || s.img,
      price: s.mult.toFixed(2),
      change: save || -Math.max(1, Math.round(s.success * 20)),
    }
  })
})

onMounted(() => {
  syncFromRoute()
  listings.load()
  pools.load()
  void discoveryStore.ensure()
})

watch(
  () => route.hash,
  (hash) => {
    if (hash !== '#guide' && hash !== '#guide-seller') return
    helpTab.value = hash === '#guide-seller' ? 'seller' : 'buyer'
    guideOpen.value = true
    requestAnimationFrame(() => document.getElementById('guide')?.scrollIntoView({ behavior: 'smooth' }))
  },
  { immediate: true },
)

watch(
  () => route.query,
  () => {
    const previousModel = state.model
    syncFromRoute()
    if (previousModel !== state.model) void listings.load()
  },
)
</script>

<template>
  <div class="page market-home">
    <!-- 黄底通栏包裹卖点卡；下方左主列 | 右资讯 -->
    <div class="mh-shell">
      <section class="mh-hero" aria-label="市场主视觉">
        <div class="mh-hero-main">
          <div class="mh-hero-copy">
            <span class="mh-hero-pill">闲置 Token 交易市场</span>
            <h1>全球最具性价比<em>Token</em></h1>
            <p class="mh-hero-lead">闲猫连接供需双方，提供安全、便捷、透明的 AI Token 交易服务</p>
            <div class="mh-hero-search-row">
              <form class="mh-hero-search" @submit.prevent="heroSearch">
                <span class="mh-hero-search-ico" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                    <circle cx="7" cy="7" r="4.5" stroke="currentColor" stroke-width="1.6" />
                    <path d="M10.5 10.5L14 14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
                  </svg>
                </span>
                <input
                  v-model="heroQ"
                  type="search"
                  placeholder="搜索你需要的模型，例如：GPT-4o、Claude、通义千问…"
                  aria-label="搜索商品"
                />
                <button type="submit" class="mh-hero-go">搜索</button>
              </form>
              <button type="button" class="mh-hero-adv" @click="scrollToFilters">
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M2.5 3h11l-4 4.5V13l-3-1.5V7.5L2.5 3Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" />
                </svg>
                高级筛选
              </button>
            </div>
          </div>

          <div class="mh-hero-art" aria-hidden="true">
            <img
              class="mh-hero-art-img"
              src="/assets/hero-api-token-v2.png"
              alt=""
              width="1024"
              height="587"
              decoding="async"
            />
          </div>
        </div>

        <div class="mh-hero-side">
          <ul class="mh-hero-points">
            <li>
              <span class="ico ico-price" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M8 2v12M5.5 5.5c0-1.2 1.1-2 2.5-2s2.5.8 2.5 2-1 1.7-2.5 2-2.5.9-2.5 2 1.1 2 2.5 2 2.5-.8 2.5-2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
              </span>
              <div>
                <strong>价格更优</strong>
                <span>比官网更低，最高省 50%</span>
              </div>
            </li>
            <li>
              <span class="ico ico-safe" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M8 2l5 2v4.5c0 3-2.2 4.8-5 5.5-2.8-.7-5-2.5-5-5.5V4l5-2Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M6 8l1.5 1.5L10.5 6.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </span>
              <div>
                <strong>交易安全</strong>
                <span>平台担保，资金有保障</span>
              </div>
            </li>
            <li>
              <span class="ico ico-fast" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M9 2L4 9h4l-1 5 5-7H8l1-5Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>
              </span>
              <div>
                <strong>即时到账</strong>
                <span>下单后立即生效</span>
              </div>
            </li>
          </ul>
          <div class="mh-hero-sell">
            <div>
              <strong>想出售闲置 Token？</strong>
              <span>快速发布，轻松变现</span>
            </div>
            <button type="button" class="mh-cta" @click="goPublish">立即发布</button>
          </div>
        </div>

        <svg class="mh-hero-wave" viewBox="0 0 1440 80" preserveAspectRatio="none" aria-hidden="true">
          <path
            d="M0 36C160 72 320 8 480 40C640 72 800 12 960 44C1120 76 1280 16 1440 48V80H0V36Z"
            fill="#fafbfc"
          />
        </svg>
      </section>

      <div class="mh-body">
      <div class="mh-primary">
        <div class="mh-board">
        <section class="mh-popular-wrap" aria-label="热门模型">
          <div class="mh-section-head">
            <h2>热门模型</h2>
          </div>
          <div class="mh-popular">
            <button
              v-for="b in brandWall"
              :key="b.icon + b.label"
              type="button"
              class="mh-pop"
              :class="{ on: brandIsOn(b) }"
              :title="b.label"
              @click="pickBrand(b)"
            >
              <span class="mh-pop-ico"><img :src="b.icon" alt="" loading="lazy" /></span>
              <span class="mh-pop-name">{{ b.label }}</span>
            </button>
            <button type="button" class="mh-pop mh-pop-more" @click="showAllBrands = !showAllBrands">
              <span class="mh-pop-ico more">{{ showAllBrands ? '−' : '+' }}</span>
              <span class="mh-pop-name">{{ showAllBrands ? '收起' : '更多' }}</span>
            </button>
          </div>
        </section>

        <div class="mh-layout">
          <section id="feed" class="mh-main" aria-label="商品列表">
            <div class="mh-feed-chrome">
              <div class="mh-toolbar">
                <div class="mh-tabs" role="tablist">
                  <button type="button" class="mh-tab" :class="{ on: state.feedTab === 'all' }" @click="state.feedTab = 'all'">全部商品</button>
                  <button type="button" class="mh-tab" :class="{ on: state.feedTab === 'hot' }" @click="state.feedTab = 'hot'">热门推荐</button>
                  <button type="button" class="mh-tab" :class="{ on: state.feedTab === 'new' }" @click="state.feedTab = 'new'">最新上架</button>
                </div>
                <div class="mh-tools">
                  <span class="mh-count">{{ feedSkus.length }} 个</span>
                  <select v-model="state.sort" class="mh-select mh-select--tool" aria-label="排序">
                    <option value="default">默认排序</option>
                    <option value="price">价格从低到高</option>
                    <option value="price_desc">价格从高到低</option>
                    <option value="success">服务质量优先</option>
                    <option value="ttft">响应更快</option>
                  </select>
                  <div class="mh-view-toggle" role="group" aria-label="视图">
                    <button type="button" :class="{ on: viewMode === 'grid' }" aria-label="网格" @click="viewMode = 'grid'">▦</button>
                    <button type="button" :class="{ on: viewMode === 'list' }" aria-label="列表" @click="viewMode = 'list'">☰</button>
                  </div>
                </div>
              </div>

              <div id="market-filters" class="mh-filterbar" aria-label="筛选条件">
                <select
                  class="mh-select mh-select--sm"
                  aria-label="模型类型"
                  :value="modelTypeValue"
                  @change="setModelType(($event.target as HTMLSelectElement).value)"
                >
                  <option v-for="t in MODEL_TYPES" :key="t.id" :value="t.id">{{ t.label }}</option>
                </select>
                <select
                  class="mh-select mh-select--sm"
                  aria-label="模型提供方"
                  :value="providerValue"
                  @change="onProviderSelect(($event.target as HTMLSelectElement).value)"
                >
                  <option value="">全部提供方</option>
                  <option v-for="p in PROVIDERS" :key="p.label" :value="p.label">{{ p.label }}</option>
                </select>
                <select
                  class="mh-select mh-select--sm"
                  aria-label="价格区间"
                  :value="pricePresetValue"
                  @change="onPricePreset(($event.target as HTMLSelectElement).value)"
                >
                  <option v-for="p in PRICE_PRESETS" :key="p.id || 'any'" :value="p.id">{{ p.label }}</option>
                </select>
                <select v-model="state.stock" class="mh-select mh-select--sm" aria-label="可用额度">
                  <option v-for="s in STOCK_BUCKETS" :key="s.id || 'stock-any'" :value="s.id">{{ s.label }}</option>
                </select>
                <select
                  class="mh-select mh-select--sm mh-select--model"
                  aria-label="挂售模型"
                  :value="state.model"
                  @change="applyModel(($event.target as HTMLSelectElement).value)"
                >
                  <option value="">全部模型</option>
                  <option v-for="m in modelChoices" :key="m" :value="m">{{ m }}</option>
                </select>
                <button type="button" class="mh-filter-reset" @click="resetFilters">重置</button>
              </div>
            </div>

            <div class="mh-feed" :class="{ 'is-list': viewMode === 'list' }">
              <MarketListingCard
                v-for="sku in feedSkus"
                :key="sku.id"
                :sku="sku"
                :busy="openingId === sku.id"
                @quick-open="quickOpen"
              />
              <div v-if="!feedSkus.length && !listings.loading.value" class="feed-empty">
                暂无在售闲置 TOKEN。
                <button type="button" class="mh-linkish" @click="goPublish">去发布闲置 TOKEN</button>
              </div>
              <div v-else-if="!feedSkus.length" class="feed-empty">加载中…</div>
            </div>
          </section>
        </div>
        </div>
      </div>

      <aside class="mh-rail" aria-label="市场资讯">
        <div class="mh-widget mh-widget-trends">
          <div class="mh-trend-head">
            <h3>市场行情</h3>
            <a class="mh-more" href="#feed">更多 ›</a>
          </div>
          <div class="mh-trend-tabs">
            <button type="button" :class="{ on: trendTab === 'hot' }" @click="trendTab = 'hot'">热门模型</button>
            <button type="button" :class="{ on: trendTab === 'price' }" @click="trendTab = 'price'">价格趋势</button>
          </div>
          <ol class="mh-trends">
            <li v-for="t in marketTrends" :key="t.rank">
              <span class="rank" :class="'r' + t.rank">{{ t.rank }}</span>
              <span class="tico"><img :src="t.icon.startsWith('/') || t.icon.startsWith('http') ? t.icon : `/assets/${t.icon}`" alt="" /></span>
              <span class="name">{{ t.name }}</span>
              <span class="px">×{{ t.price }}</span>
              <span class="chg" :class="t.change <= 0 ? 'down' : 'up'">
                {{ t.change <= 0 ? '↓' : '↑' }}{{ Math.abs(t.change) }}%
              </span>
            </li>
            <li v-if="!marketTrends.length" class="empty">行情加载中…</li>
          </ol>
        </div>

        <div class="mh-widget mh-promise">
          <h3>平台承诺</h3>
          <ul>
            <li>
              <span class="g-ico" aria-hidden="true">卖</span>
              <div>
                <strong>万亿流量，包卖 Token</strong>
                <span>闲置交给闲猫，流量压阵保证出手</span>
              </div>
            </li>
            <li>
              <span class="g-ico" aria-hidden="true">价</span>
              <div>
                <strong>价格裸奔，一分不坑</strong>
                <span>倍率公开晾晒，用多少扣多少</span>
              </div>
            </li>
            <li>
              <span class="g-ico" aria-hidden="true">账</span>
              <div>
                <strong>资金进保险柜</strong>
                <span>货款先托管，跑完用量再放行</span>
              </div>
            </li>
            <li>
              <span class="g-ico" aria-hidden="true">质</span>
              <div>
                <strong>质量不过检，分文不收</strong>
                <span>公开验货，失败免单烂货出局</span>
              </div>
            </li>
            <li>
              <span class="g-ico" aria-hidden="true">隐</span>
              <div>
                <strong>对话内容零留存</strong>
                <span>聊天不落盘，Key 随时可停用</span>
              </div>
            </li>
          </ul>
        </div>

        <div id="guide" class="mh-widget mh-guide">
          <div class="mh-guide-copy">
            <strong>帮助中心</strong>
            <p>Key 用法 · 卖家上架指引 · 客服</p>
            <button type="button" class="mh-guide-btn" @click="openGuide('buyer')">打开帮助</button>
          </div>
          <div class="mh-guide-art" aria-hidden="true">
            <img class="mh-guide-art-img" src="/assets/guide-ai-coins.png" alt="" />
          </div>
        </div>

        <div class="mh-widget mh-guarantee">
          <h3>平台保障</h3>
          <ul>
            <li>
              <span class="g-ico" aria-hidden="true">保</span>
              <div>
                <strong>交易全程可追溯</strong>
                <span>订单用量结算，一笔都跑不掉</span>
              </div>
            </li>
            <li>
              <span class="g-ico" aria-hidden="true">服</span>
              <div>
                <strong>工单秒级接住</strong>
                <span>问题反馈直达，不玩消失</span>
              </div>
            </li>
            <li>
              <span class="g-ico" aria-hidden="true">透</span>
              <div>
                <strong>用量账单裸奔看</strong>
                <span>花了多少、扣在哪，随时翻</span>
              </div>
            </li>
            <li>
              <span class="g-ico" aria-hidden="true">速</span>
              <div>
                <strong>开通即用不等待</strong>
                <span>选用当下发 Key，马上开干</span>
              </div>
            </li>
            <li>
              <span class="g-ico" aria-hidden="true">退</span>
              <div>
                <strong>异常用量可申诉</strong>
                <span>扣费不对劲，工单打到底</span>
              </div>
            </li>
            <li>
              <span class="g-ico" aria-hidden="true">稳</span>
              <div>
                <strong>通道稳定性盯盘</strong>
                <span>挂单质量巡检，差的直接下架</span>
              </div>
            </li>
          </ul>
        </div>
      </aside>
      </div>
    </div>

    <ModalDialog
      :open="!!created"
      :title="created?.reused ? '已有可用 Key' : 'Key 已创建'"
      @update:open="(v: boolean) => !v && (created = null)"
    >
      <p class="text-sm text-emerald-700">
        「{{ created?.title }}」{{ created?.reused ? '沿用现有 Key，可立即调用。' : '已开通，可立即调用。' }}
      </p>
      <p class="text-sm text-amber-700">稍后也可以在买家中心再次查看和复制这个 Key。</p>
      <div class="flex items-center gap-2">
        <code class="flex-1 break-all rounded-xl border border-black/10 !bg-[#fafafa] !px-3 !py-2 text-sm">{{ created?.key }}</code>
        <button type="button" class="btn-secondary btn-sm" @click="copy(created!.key)">复制</button>
      </div>
      <div v-if="createdSample">
        <div class="label">调用示例 · {{ createdSample.label }}</div>
        <pre class="codeblock">{{ createdSample.code }}</pre>
        <button type="button" class="btn-secondary btn-sm" @click="copy(createdSample.code)">复制示例</button>
        <p class="hint">{{ createdSample.note }}</p>
      </div>
      <template #footer>
        <RouterLink class="btn-secondary" to="/buyer/keys" @click="created = null">去买家中心</RouterLink>
        <button type="button" class="btn-primary" @click="created = null">知道了</button>
      </template>
    </ModalDialog>

    <ModalDialog :open="guideOpen" title="帮助中心" size="wide" @update:open="(v: boolean) => !v && closeGuide()">
      <div class="mh-guide-dialog">
        <div class="mh-help-tabs" role="tablist" aria-label="帮助对象">
          <button type="button" role="tab" class="mh-help-tab" :class="{ on: helpTab === 'buyer' }" :aria-selected="helpTab === 'buyer'" @click="helpTab = 'buyer'">买家 · 怎么用 Key</button>
          <button type="button" role="tab" class="mh-help-tab" :class="{ on: helpTab === 'seller' }" :aria-selected="helpTab === 'seller'" @click="helpTab = 'seller'">卖家 · 上架指引</button>
        </div>

        <template v-if="helpTab === 'buyer'">
          <div class="mh-coach-launch">
            <strong>跟着页面操作一遍</strong>
            <p>会打开「API Key」页：复制 Base URL → 创建 Key →「使用密钥」（Claude / Codex / curl）→「导入到 CCS」，边点边学。</p>
            <button type="button" class="btn-primary" @click="startBuyerKeyGuide">开始 Key 配置引导</button>
          </div>
          <p class="mh-guide-dialog-lead">
            也可先看配置模板（把 <code>YOUR_API_KEY</code> 换成真实 Key）。正式密钥在「买家中心 → API Key」用「使用密钥」或「导入到 CCS」。
          </p>
          <div class="mh-help-base">
            <span class="mh-help-base-label">调用地址 · Base URL</span>
            <code class="mh-help-base-val">{{ helpEdgeBase }}</code>
            <button type="button" class="mh-help-copy" @click="copy(helpEdgeBase)">复制</button>
          </div>
          <div class="mh-help-clients" role="tablist" aria-label="客户端">
            <button
              v-for="c in KEY_CLIENTS"
              :key="c.id"
              type="button"
              class="mh-help-client"
              :class="{ on: keyClient === c.id }"
              @click="keyClient = c.id"
            >{{ c.label }}</button>
          </div>
          <div v-if="keyClient === 'claude'" class="mh-help-snippet">
            <div class="mh-help-snippet-head">
              <strong>环境变量（推荐）</strong>
              <button type="button" class="mh-help-copy" @click="copy(keySnippets.claudeEnv)">复制</button>
            </div>
            <pre>{{ keySnippets.claudeEnv }}</pre>
            <div class="mh-help-snippet-head">
              <strong>~/.claude/settings.json</strong>
              <button type="button" class="mh-help-copy" @click="copy(keySnippets.claudeJson)">复制</button>
            </div>
            <pre>{{ keySnippets.claudeJson }}</pre>
            <p class="mh-help-note">Claude Code 会走 Anthropic 协议；Base URL 用上面地址（一般不要手动加 /v1）。</p>
          </div>
          <div v-else-if="keyClient === 'openai'" class="mh-help-snippet">
            <div class="mh-help-snippet-head">
              <strong>环境变量</strong>
              <button type="button" class="mh-help-copy" @click="copy(keySnippets.openaiEnv)">复制</button>
            </div>
            <pre>{{ keySnippets.openaiEnv }}</pre>
            <p class="mh-help-note">Codex CLI / OpenAI SDK 把 Base URL 指到 <code>{{ helpEdgeBase }}/v1</code>，API Key 换成闲猫 Key。</p>
          </div>
          <div v-else class="mh-help-snippet">
            <div class="mh-help-snippet-head">
              <strong>curl 探测（Anthropic）</strong>
              <button type="button" class="mh-help-copy" @click="copy(keySnippets.curl)">复制</button>
            </div>
            <pre>{{ keySnippets.curl }}</pre>
            <p class="mh-help-note">创建 Key 后也可在「买家中心 → API Key」查看带真实密钥的平台专用示例。</p>
          </div>
          <div class="mh-help-links" role="group" aria-label="买家快捷入口">
            <button type="button" class="mh-help-link" @click="guideGoFeed">去市场选用</button>
            <button type="button" class="mh-help-link" @click="guideGo('/buyer/keys')">我的 API Key</button>
            <button type="button" class="mh-help-link" @click="guideGo('/buyer/client-import')">导入客户端</button>
            <button type="button" class="mh-help-link" @click="guideGo('/docs')">API 文档</button>
            <button type="button" class="mh-help-link" @click="guideGo('/buyer/wallet')">钱包充值</button>
          </div>
        </template>

        <template v-else>
          <div class="mh-coach-launch">
            <strong>跟着发布向导做一遍</strong>
            <p>会打开「发布闲置 TOKEN」页，高亮当前步骤表单；你在页面上点下一步，右下角教练会跟着进度走（代理 → 接入 → 模型 → 检测 → 商品 → 定价 → 完成）。</p>
            <button type="button" class="btn-primary" @click="startSellerPublishGuide">开始上架引导</button>
          </div>
          <div class="mh-help-links" role="group" aria-label="卖家快捷入口">
            <button type="button" class="mh-help-link" @click="guideGo('/seller/proxies')">先去配代理</button>
            <button type="button" class="mh-help-link" @click="guideGo('/seller/listings')">我的挂单</button>
            <button type="button" class="mh-help-link" @click="guideGo('/seller/upstreams')">我的上游</button>
          </div>
        </template>
      </div>
      <template #footer>
        <button type="button" class="btn-secondary" @click="guideOpenSupport">联系官方客服</button>
        <button v-if="helpTab === 'buyer'" type="button" class="btn-primary" @click="startBuyerKeyGuide">开始 Key 引导</button>
        <button v-else type="button" class="btn-primary" @click="startSellerPublishGuide">开始上架引导</button>
      </template>
    </ModalDialog>
  </div>
</template>
