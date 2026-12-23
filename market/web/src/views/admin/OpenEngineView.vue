<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { request } from '@/api/client'
import { canReuseEngineSession } from './openEngineSession'

const route = useRoute()
const err = ref('')

const TOKEN_KEY = 'engine_auth_token'
const USER_KEY = 'engine_auth_user'
const REFRESH_KEY = 'engine_refresh_token'
const EXPIRES_KEY = 'engine_token_expires_at'

function safeEnginePath(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : ''
  if (!s.startsWith('/') || s.startsWith('//') || s.includes('://')) {
    return '/admin/dashboard'
  }
  return s
}

function persistSession(data: {
  access_token: string
  refresh_token?: string
  expires_in?: number
  user?: unknown
}) {
  localStorage.setItem(TOKEN_KEY, data.access_token)
  if (data.refresh_token) localStorage.setItem(REFRESH_KEY, data.refresh_token)
  if (data.user) localStorage.setItem(USER_KEY, JSON.stringify(data.user))
  const expiresIn = typeof data.expires_in === 'number' && data.expires_in > 0 ? data.expires_in : 3600
  localStorage.setItem(EXPIRES_KEY, String(Date.now() + expiresIn * 1000))
}

onMounted(async () => {
  const to = safeEnginePath(route.query.to)
  if (canReuseEngineSession()) {
    window.location.replace(to)
    return
  }
  try {
    const data = await request<{
      access_token: string
      refresh_token?: string
      expires_in?: number
      user?: unknown
    }>('POST', '/api/admin/engine/session')
    persistSession(data)
    window.location.replace(to)
  } catch (e) {
    err.value = e instanceof Error ? e.message : '无法进入引擎'
  }
})
</script>

<template>
  <div class="open-engine">
    <p v-if="!err">正在进入引擎…</p>
    <p v-else class="err">{{ err }}</p>
  </div>
</template>

<style scoped>
.open-engine {
  min-height: 40vh;
  display: grid;
  place-items: center;
  color: var(--text-muted, #64748b);
  font-size: 14px;
}
.err {
  color: #b91c1c;
}
</style>
