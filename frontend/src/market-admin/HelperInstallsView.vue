<script setup lang="ts">
/**
 * 闲猫助手安装统计：下载 / 本机在线 / 账号绑定。
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import TablePageLayout from '@/components/layout/TablePageLayout.vue'
import DataTable from '@/components/common/DataTable.vue'
import Pagination from '@/components/common/Pagination.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import Icon from '@/components/icons/Icon.vue'
import type { Column } from '@/components/common/types'
import {
  getHelperInstalls,
  type HelperInstallEvent,
  type HelperInstallSummary,
  type PromoDateRange,
} from './api'

defineOptions({ name: 'MarketAdminHelperInstalls' })

const presets = [
  { days: 1, label: '今天' },
  { days: 7, label: '近 7 天' },
  { days: 30, label: '近 30 天' },
  { days: 0, label: '全部' },
]

function recentRange(days: number): PromoDateRange {
  if (!days) return {}
  const today = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const first = new Date(`${today}T00:00:00Z`)
  first.setUTCDate(first.getUTCDate() - days + 1)
  return { from: first.toISOString().slice(0, 10), to: today }
}

const draftRange = reactive({ from: recentRange(30).from!, to: recentRange(30).to! })
const appliedRange = ref<PromoDateRange>(recentRange(30))
const rangeError = ref('')
const kindFilter = ref('')
const summary = ref<HelperInstallSummary>({
  downloads: 0,
  online: 0,
  bound: 0,
  unique_visitors: 0,
  unique_users: 0,
  by_os: {},
})
const events = ref<HelperInstallEvent[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const loading = ref(false)
const loaded = ref(false)
const error = ref('')
let listRequest: AbortController | undefined
let disposed = false

const columns: Column[] = [
  { key: 'created_at', label: '时间', class: 'col-time' },
  { key: 'kind', label: '类型' },
  { key: 'os', label: '系统' },
  { key: 'account', label: '账号', class: 'col-account' },
  { key: 'user_id', label: '用户 ID' },
  { key: 'visitor_id', label: '访客', class: 'col-visitor' },
  { key: 'source', label: '来源' },
  { key: 'ip', label: 'IP' },
]

const kindLabel: Record<string, string> = {
  download: '下载',
  online: '本机在线',
  bound: '账号绑定',
}

const osLabel: Record<string, string> = {
  macos: 'macOS',
  windows: 'Windows',
  linux: 'Linux',
  unknown: '未知',
  '': '—',
}

const summaryCards = computed(() => [
  { label: '下载次数', value: summary.value.downloads, hint: '点击免费安装 / 下载接口' },
  { label: '本机在线', value: summary.value.online, hint: '落地页探测到助手在跑' },
  { label: '账号绑定', value: summary.value.bound, hint: '助手授权登录成功' },
  { label: '独立访客', value: summary.value.unique_visitors, hint: '有 visitor_id 的去重' },
  { label: '独立用户', value: summary.value.unique_users, hint: '有登录账号的去重' },
])

const osBreakdown = computed(() => {
  const entries = Object.entries(summary.value.by_os || {})
  if (!entries.length) return '暂无下载系统分布'
  return entries
    .sort((a, b) => b[1] - a[1])
    .map(([os, n]) => `${osLabel[os] || os} ${n}`)
    .join(' · ')
})

function time(value: string): string {
  const d = new Date(value)
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
}

function chooseRange(days: number) {
  const next = recentRange(days)
  draftRange.from = next.from || ''
  draftRange.to = next.to || ''
  rangeError.value = ''
  appliedRange.value = { ...next }
  page.value = 1
  void load()
}

function query() {
  if (draftRange.from && draftRange.to && draftRange.from > draftRange.to) {
    rangeError.value = '开始日期不能晚于结束日期'
    return
  }
  rangeError.value = ''
  appliedRange.value = {
    from: draftRange.from || undefined,
    to: draftRange.to || undefined,
  }
  page.value = 1
  void load()
}

async function load() {
  listRequest?.abort()
  const ac = new AbortController()
  listRequest = ac
  loading.value = true
  error.value = ''
  try {
    const result = await getHelperInstalls(
      {
        ...appliedRange.value,
        kind: kindFilter.value || undefined,
        page: page.value,
        page_size: pageSize.value,
      },
      { signal: ac.signal },
    )
    if (disposed || listRequest !== ac) return
    summary.value = result.summary
    events.value = result.events
    total.value = result.total
    loaded.value = true
  } catch (e) {
    if (ac.signal.aborted || disposed) return
    error.value = e instanceof Error ? e.message : '加载失败'
  } finally {
    if (listRequest === ac) loading.value = false
  }
}

function onKindChange() {
  page.value = 1
  void load()
}

onMounted(() => {
  void load()
})
onBeforeUnmount(() => {
  disposed = true
  listRequest?.abort()
})
</script>

<template>
  <div id="market-helper-installs-page" class="helper-installs-page h-full min-h-0">
    <TablePageLayout content-mode="content">
      <template #title>
        <div class="page-heading">
          <h1 class="y-title">助手安装</h1>
          <p class="y-hint">统计闲猫助手的下载、本机在线与账号绑定，便于看推广效果。</p>
        </div>
      </template>
      <template #actions>
        <button type="button" class="btn btn-secondary page-action-btn" :disabled="loading" @click="load()">
          <Icon name="refresh" size="sm" :class="{ 'animate-spin': loading }" />刷新
        </button>
      </template>
      <template #filters>
        <div v-if="error" class="y-msg y-msg--error mb-3" role="alert">
          {{ error }}
          <button type="button" class="y-link ml-2" :disabled="loading" @click="load()">重试</button>
        </div>
        <div class="range-toolbar">
          <div class="range-presets" aria-label="日期快捷筛选">
            <button
              v-for="preset in presets"
              :key="preset.days"
              type="button"
              class="btn btn-secondary btn-sm"
              :disabled="loading"
              @click="chooseRange(preset.days)"
            >
              {{ preset.label }}
            </button>
          </div>
          <form class="date-fields" @submit.prevent="query">
            <label class="date-field">
              <span>开始日期</span>
              <input v-model="draftRange.from" type="date" class="filter-input" :disabled="loading" />
            </label>
            <label class="date-field">
              <span>结束日期</span>
              <input v-model="draftRange.to" type="date" class="filter-input" :disabled="loading" />
            </label>
            <label class="date-field">
              <span>类型</span>
              <select v-model="kindFilter" class="filter-input" :disabled="loading" @change="onKindChange">
                <option value="">全部</option>
                <option value="download">下载</option>
                <option value="online">本机在线</option>
                <option value="bound">账号绑定</option>
              </select>
            </label>
            <button type="submit" class="btn btn-primary btn-sm" :disabled="loading">查询</button>
          </form>
        </div>
        <p v-if="rangeError" class="y-msg y-msg--error mt-2" role="alert">{{ rangeError }}</p>
        <div class="stats-row mt-4" :aria-busy="loading">
          <article v-for="card in summaryCards" :key="card.label" class="stat-card">
            <div class="stat-card__label">{{ card.label }}</div>
            <div class="stat-card__value">{{ loaded ? card.value : '—' }}</div>
            <div class="y-hint">{{ loaded ? card.hint : '等待加载' }}</div>
          </article>
        </div>
        <p class="y-hint mt-2">下载系统分布：{{ loaded ? osBreakdown : '—' }}</p>
      </template>
      <template #table>
        <DataTable
          :columns="columns"
          :data="events"
          :loading="loading"
          row-key="id"
          :expandable-actions="false"
        >
          <template #cell-created_at="{ row }">{{ time(row.created_at) }}</template>
          <template #cell-kind="{ row }">{{ kindLabel[row.kind] || row.kind }}</template>
          <template #cell-os="{ row }">{{ osLabel[row.os] || row.os || '—' }}</template>
          <template #cell-account="{ row }">{{ row.account || '—' }}</template>
          <template #cell-user_id="{ row }">{{ row.user_id ?? '—' }}</template>
          <template #cell-visitor_id="{ row }">
            <code v-if="row.visitor_id" class="visitor">{{ row.visitor_id }}</code>
            <span v-else>—</span>
          </template>
          <template #empty>
            <EmptyState title="暂无安装事件" description="用户下载或打开助手后会出现在这里" />
          </template>
        </DataTable>
      </template>
      <template #pagination>
        <Pagination
          v-if="total > 0"
          :total="total"
          :page="page"
          :page-size="pageSize"
          :page-size-options="[20, 50, 100]"
          @update:page="page = $event; load()"
          @update:page-size="pageSize = $event; page = 1; load()"
        />
      </template>
    </TablePageLayout>
  </div>
</template>

<style scoped>
.page-heading {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
.range-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem 1rem;
  align-items: flex-end;
}
.range-presets {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.date-fields {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 0.75rem;
  align-items: flex-end;
}
.date-field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  font-size: 0.75rem;
  color: var(--text-secondary, #64748b);
}
.stats-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(9.5rem, 1fr));
  gap: 0.75rem;
}
.stat-card {
  border: 1px solid var(--border-color, #e2e8f0);
  border-radius: 0.75rem;
  padding: 0.85rem 1rem;
  background: var(--bg-elevated, #fff);
}
.stat-card__label {
  font-size: 0.75rem;
  color: var(--text-secondary, #64748b);
}
.stat-card__value {
  margin-top: 0.25rem;
  font-size: 1.35rem;
  font-weight: 650;
  letter-spacing: -0.02em;
}
.visitor {
  font-size: 0.75rem;
  word-break: break-all;
}
:deep(th.col-time),
:deep(td.col-time) {
  min-width: 9.5rem;
}
:deep(th.col-account),
:deep(td.col-account),
:deep(th.col-visitor),
:deep(td.col-visitor) {
  min-width: 10rem;
}
</style>
