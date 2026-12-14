<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import OneClickUseModal from '@/components/OneClickUseModal.vue'
import { useAuth } from '@/stores/auth'
import { useLoginModal } from '@/stores/loginModal'
import type { MarketAction } from '@/market/config'

const auth = useAuth()
const loginModal = useLoginModal()
const route = useRoute()
const router = useRouter()
const q = ref(typeof route.query.q === 'string' ? route.query.q : '')
const oneClickOpen = ref(false)

watch(
  () => [route.query.one_click, auth.loggedIn] as const,
  ([flag, loggedIn]) => {
    if (flag !== '1' && flag !== 'true') return
    if (!loggedIn) return
    oneClickOpen.value = true
    const query = { ...route.query }
    delete query.one_click
    void router.replace({ path: route.path, query, hash: route.hash })
  },
  { immediate: true },
)

function openOneClick() {
  oneClickOpen.value = true
}

function goHelperProduct() {
  if (route.path === '/helper') {
    openOneClick()
    return
  }
  void router.push('/helper')
}

watch(
  () => route.query.q,
  (v) => {
    q.value = typeof v === 'string' ? v : ''
  },
)

const initial = computed(() => (auth.user?.email ?? '猫').slice(0, 1).toUpperCase())
const displayName = computed(() => {
  const email = auth.user?.email || ''
  const at = email.indexOf('@')
  return at > 0 ? email.slice(0, at) : email || '用户'
})

type NavItem = { id: string; label: string; to: string; auth?: boolean }

const navItems: NavItem[] = [
  { id: 'market', label: '市场', to: '/' },
  { id: 'helper', label: '闲猫助手', to: '/helper' },
  { id: 'publish', label: '发布', to: '/seller/publish', auth: true },
  { id: 'orders', label: '使用', to: '/buyer/keys', auth: true },
  { id: 'docs', label: 'API 文档', to: '/docs' },
  { id: 'plaza', label: '模型价格', to: '/plaza' },
  { id: 'help', label: '帮助中心', to: '/#guide' },
]

function navOn(item: NavItem) {
  if (item.id === 'market') return route.path === '/' || route.path.startsWith('/market')
  if (item.id === 'helper') return route.path === '/helper' || route.path === '/get-started'
  if (item.id === 'publish') return route.path.startsWith('/seller/publish')
  if (item.id === 'orders') return route.path.startsWith('/buyer/keys') || route.path.startsWith('/buyer/client-import')
  if (item.id === 'docs') return route.path === '/docs'
  if (item.id === 'plaza') return route.path === '/plaza'
  return false
}

function goNav(item: NavItem) {
  if (item.id === 'help') {
    if (route.path === '/') {
      document.getElementById('guide')?.scrollIntoView({ behavior: 'smooth' })
      return
    }
    router.push('/#guide')
    return
  }
  if (item.auth && !auth.loggedIn) {
    loginModal.show({ redirect: item.to })
    return
  }
  router.push(item.to)
}

function search() {
  applyAction({ q: q.value.trim() })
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
}

function logout() {
  auth.logout()
  router.push('/')
}

function goPublish() {
  if (auth.loggedIn) router.push('/seller/publish')
  else loginModal.show({ redirect: '/seller/publish' })
}

function goBuyer() {
  router.push('/buyer/keys')
}

function goWallet() {
  if (!auth.loggedIn) {
    loginModal.show({ redirect: '/buyer/wallet' })
    return
  }
  void router.push('/buyer/wallet')
}
</script>

<template>
  <header class="mh">
    <div class="mh-row">
      <RouterLink class="mh-logo" to="/" aria-label="闲猫首页">
        <span class="mh-logo-mark" aria-hidden="true">
          <img src="/assets/xianmao-pet.svg" alt="" width="36" height="32" />
        </span>
        <span class="mh-logo-text">
          <span class="mh-logo-word">闲猫</span>
          <span class="mh-logo-tag">闲置 Token 交易市场</span>
        </span>
      </RouterLink>

      <nav class="mh-nav" aria-label="主导航">
        <button
          v-for="item in navItems"
          :key="item.id"
          type="button"
          class="mh-nav-link"
          :class="{ on: navOn(item) }"
          @click="goNav(item)"
        >{{ item.label }}</button>
      </nav>

      <div class="mh-right">
        <form class="mh-search" @submit.prevent="search">
          <input v-model="q" type="search" placeholder="搜索模型 / 供应商 / Token" aria-label="搜索" />
          <button type="submit" class="mh-search-btn" aria-label="搜索">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <circle cx="7" cy="7" r="4.5" stroke="currentColor" stroke-width="1.6" />
              <path d="M10.5 10.5L14 14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
            </svg>
          </button>
        </form>

        <a v-if="auth.canConsole" class="mh-admin" href="/open-admin?to=/admin/dashboard" title="运营控制台">控制台</a>

        <button
          type="button"
          class="mh-one-click"
          aria-label="获取闲猫助手"
          title="下载并安装闲猫助手桌面应用"
          @click="goHelperProduct"
        >
          <span class="mh-one-click-ico" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
              <path d="M9.2 1.5 3.8 9.1h3.5L6.8 14.5l5.4-7.6H8.7L9.2 1.5Z" fill="currentColor" />
            </svg>
          </span>
          <span class="mh-one-click-label">获取助手</span>
          <span class="mh-one-click-arrow" aria-hidden="true">→</span>
        </button>

        <template v-if="auth.loggedIn">
          <RouterLink
            class="mh-wallet"
            to="/buyer/wallet"
            aria-label="我的钱包"
            title="我的钱包"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <rect x="1.5" y="3.5" width="13" height="10" rx="2" stroke="currentColor" stroke-width="1.4" />
              <path d="M1.5 6.5h13" stroke="currentColor" stroke-width="1.4" />
              <circle cx="11.5" cy="10" r="1.1" fill="currentColor" />
            </svg>
          </RouterLink>
          <div class="user-menu">
            <button class="mh-user" type="button" aria-haspopup="menu">
              <span class="mh-avatar" aria-hidden="true">{{ initial }}</span>
              <span class="mh-uname">{{ displayName }}</span>
              <svg class="user-caret" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
                <path d="M3 4.5L6 7.5L9 4.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
              </svg>
            </button>
            <div class="user-menu-drop" role="menu">
              <button class="user-menu-item" role="menuitem" type="button" @click="goBuyer">买家中心</button>
              <button class="user-menu-item" role="menuitem" type="button" @click="goWallet">我的钱包</button>
              <button class="user-menu-item" role="menuitem" type="button" @click="goPublish">发布闲置</button>
              <button class="user-menu-item" role="menuitem" type="button" @click="logout">退出登录</button>
            </div>
          </div>
        </template>
        <button v-else type="button" class="mh-login" @click="loginModal.show({ redirect: route.fullPath })">
          登录
        </button>
      </div>

      <!-- ≤1100 桌面导航隐藏后的 H5 入口，横向滑动 -->
      <nav class="mh-nav-m" aria-label="移动导航">
        <button
          v-for="item in navItems"
          :key="`m-${item.id}`"
          type="button"
          class="mh-nav-m-link"
          :class="{ on: navOn(item) }"
          @click="goNav(item)"
        >{{ item.label }}</button>
      </nav>
    </div>
  </header>
  <OneClickUseModal v-model:open="oneClickOpen" />
</template>
