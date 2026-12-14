<script setup lang="ts">
/**
 * 闲猫助手产品页：把助手当成可下载的桌面产品，而不是网站里的「一键」功能名。
 */
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import OneClickUseModal from '@/components/OneClickUseModal.vue'
import {
  detectOneClickOS,
  ONE_CLICK_HELPER_DOWNLOADS,
  probeHelper,
  type OneClickOS,
} from '@/utils/oneClickUse'
import { reportHelperEvent, withHelperDownloadQuery } from '@/utils/helperInstallStats'
import { isHelperPromoHost } from '@/utils/helperHost'
import { useAuth } from '@/stores/auth'
import { useLoginModal } from '@/stores/loginModal'

const installSource = isHelperPromoHost() ? 'helper-subdomain' : 'helper-landing'

const route = useRoute()
const auth = useAuth()
const loginModal = useLoginModal()
const guideOpen = ref(false)
const os = ref<OneClickOS>(detectOneClickOS())
const helperOnline = ref(false)
const probing = ref(false)

const osLabel = computed(() => {
  if (os.value === 'windows') return 'Windows'
  if (os.value === 'linux') return 'Linux'
  return 'macOS'
})

const download = computed(() => ONE_CLICK_HELPER_DOWNLOADS[os.value])

const capabilities = [
  { title: '装客户端', desc: 'Claude Code、Codex、Cherry Studio 等，按你的系统自动下载安装' },
  { title: '写好配置', desc: '自动连上闲猫，不用自己找配置文件、不用手拷密钥' },
  { title: '打开即用', desc: '装完直接打开对应工具，在助手里管理多个 Agent' },
] as const

const agents = [
  { name: 'Claude Code', blurb: '终端写代码' },
  { name: 'Codex', blurb: '图形 / 终端' },
  { name: 'Cherry Studio', blurb: '桌面聊天' },
  { name: 'DeepSeek Harness', blurb: '浏览器里用' },
  { name: 'WorkBuddy', blurb: '腾讯 Agent' },
  { name: 'Chatbox', blurb: '轻量桌面聊' },
  { name: 'OpenCode', blurb: '终端编程' },
  { name: 'Cline', blurb: 'IDE / 终端' },
] as const

function downloadHelper() {
  const a = document.createElement('a')
  a.href = withHelperDownloadQuery(download.value.url, installSource)
  a.rel = 'noopener'
  a.download = ''
  document.body.appendChild(a)
  a.click()
  a.remove()
  reportHelperEvent({ kind: 'download', os: os.value, source: installSource })
  // 下载后用引导弹窗跟安装步骤，不把「一键使用」当产品名
  guideOpen.value = true
}

function openGuide() {
  guideOpen.value = true
}

function primaryAction() {
  if (helperOnline.value) {
    openGuide()
    return
  }
  downloadHelper()
}

const primaryLabel = computed(() =>
  helperOnline.value ? '打开闲猫助手' : `免费安装闲猫助手（${osLabel.value}）`,
)

async function refreshHelperStatus() {
  probing.value = true
  try {
    helperOnline.value = await probeHelper(900, 2)
    if (helperOnline.value) {
      reportHelperEvent({ kind: 'online', os: os.value, source: installSource })
    }
  } finally {
    probing.value = false
  }
}

onMounted(() => {
  document.title = '闲猫助手 · 免费安装，把 AI 工具装好就能用'
  window.scrollTo(0, 0)
  os.value = detectOneClickOS()
  void refreshHelperStatus()
  if (route.query.download === '1' || route.query.start === '1') {
    window.setTimeout(() => {
      if (helperOnline.value) openGuide()
      else downloadHelper()
    }, 400)
  }
})
</script>

<template>
  <div class="gs">
    <header class="gs-top">
      <div class="gs-wrap gs-top-inner">
        <a class="gs-top-brand" href="#top">
          <img src="/assets/xianmao-logo.png" alt="" width="32" height="32" />
          闲猫助手
        </a>
        <div class="gs-top-actions">
          <a class="gs-top-link" href="#what">功能</a>
          <a class="gs-top-link" href="#how">怎么用</a>
          <button
            v-if="!auth.loggedIn"
            type="button"
            class="gs-btn gs-btn-ghost gs-btn-sm"
            @click="loginModal.show({ redirect: route.fullPath })"
          >
            登录
          </button>
          <button type="button" class="gs-btn gs-btn-primary gs-btn-sm" @click="primaryAction">
            {{ helperOnline ? '打开助手' : '免费安装' }}
          </button>
        </div>
      </div>
    </header>

    <section id="top" class="gs-hero" aria-label="闲猫助手">
      <div class="gs-wrap gs-hero-grid">
        <div>
          <div class="gs-brand-mark">
            <img src="/assets/xianmao-logo.png" alt="" width="56" height="56" />
            <span>闲猫助手</span>
            <span class="gs-free-pill">免费安装</span>
          </div>
          <h1>你的 AI 工具<em>安装与配置中枢</em></h1>
          <p class="gs-lead">
            闲猫助手免费安装：桌面应用帮你下载、安装、配置 Claude Code、Codex、Cherry Studio 等，
            并自动连上闲猫。不是网页里的临时按钮，而是常驻本机的产品。
          </p>
          <div class="gs-cta-row">
            <button type="button" class="gs-btn gs-btn-primary gs-btn-lg" @click="primaryAction">
              {{ primaryLabel }}
            </button>
            <a class="gs-btn gs-btn-ghost gs-btn-lg" href="#what">了解能做什么</a>
          </div>
          <p class="gs-note">
            <strong>完全免费安装</strong> · 当前系统：<strong>{{ osLabel }}</strong>
            <template v-if="probing"> · 正在检测本机助手…</template>
            <template v-else-if="helperOnline"> · 本机助手在线</template>
            <template v-else> · 未检测到助手，可先免费安装</template>
          </p>
        </div>
        <div class="gs-visual" aria-hidden="true">
          <div class="gs-chip gs-chip-a"><span class="gs-dot" />免费安装</div>
          <img class="gs-mascot" src="/assets/xianmao-pet-wave.png" alt="" width="460" height="460" />
          <div class="gs-chip gs-chip-b">装好 · 配好 · 打开</div>
        </div>
      </div>
    </section>

    <section class="gs-block" id="what">
      <div class="gs-wrap">
        <div class="gs-head">
          <h2>助手帮你做三件事</h2>
          <p>装一次，以后换客户端、换机器配置，都在助手里完成。</p>
        </div>
        <div class="gs-steps">
          <article v-for="(c, i) in capabilities" :key="c.title" class="gs-step">
            <h3>{{ c.title }}</h3>
            <p>{{ c.desc }}</p>
          </article>
        </div>
      </div>
    </section>

    <section class="gs-block gs-block-tight">
      <div class="gs-wrap">
        <div class="gs-head">
          <h2>为什么需要「助手」这个产品</h2>
          <p>每个 AI 客户端的安装包、配置路径、密钥写法都不一样。助手把这些收进一个桌面应用。</p>
        </div>
        <div class="gs-compare">
          <div class="gs-pane gs-pane-old">
            <h3>自己折腾</h3>
            <ul>
              <li><i>×</i><span>到处找安装包</span></li>
              <li><i>×</i><span>改 API 地址和密钥</span></li>
              <li><i>×</i><span>每个客户端配置位置不同</span></li>
              <li><i>×</i><span>配错了难以排查</span></li>
            </ul>
          </div>
          <div class="gs-pane gs-pane-new">
            <h3>用闲猫助手</h3>
            <ul>
              <li><i>✓</i><span>按系统下载对应安装包</span></li>
              <li><i>✓</i><span>登录闲猫后自动写入连接</span></li>
              <li><i>✓</i><span>多个 Agent 同一套操作</span></li>
              <li><i>✓</i><span>装完在助手里直接打开</span></li>
            </ul>
          </div>
        </div>
      </div>
    </section>

    <section class="gs-block gs-block-tight" id="agents">
      <div class="gs-wrap">
        <div class="gs-head">
          <h2>助手里可用的工具</h2>
          <p>装好助手后，在应用内选择要配置的客户端。这里只展示常见入口。</p>
        </div>
        <div class="gs-agents">
          <div v-for="a in agents" :key="a.name" class="gs-agent">
            <strong>{{ a.name }}</strong>
            <span>{{ a.blurb }}</span>
          </div>
        </div>
      </div>
    </section>

    <section class="gs-block gs-block-tight" id="how">
      <div class="gs-wrap">
        <div class="gs-head">
          <h2>怎么开始用闲猫助手</h2>
          <p>三步，把产品装到你的电脑上。</p>
        </div>
        <div class="gs-steps">
          <article class="gs-step">
            <h3>免费安装</h3>
            <p>免费获取 {{ osLabel }} 安装包，安装并打开闲猫助手。</p>
          </article>
          <article class="gs-step">
            <h3>登录闲猫</h3>
            <p>在助手里登录账号，才能写入密钥与连接配置。</p>
          </article>
          <article class="gs-step">
            <h3>选工具开始用</h3>
            <p>在助手里点要用的客户端，自动安装、配置并打开。</p>
          </article>
        </div>
      </div>
    </section>

    <section class="gs-final" id="cta">
      <div class="gs-wrap">
        <h2>免费安装闲猫助手</h2>
        <p>免费下载安装到本机，之后装客户端、改配置都在助手里完成。</p>
        <div class="gs-final-actions">
          <button type="button" class="gs-btn gs-btn-primary gs-btn-lg" @click="primaryAction">
            {{ primaryLabel }}
          </button>
          <button
            v-if="!helperOnline"
            type="button"
            class="gs-btn gs-btn-ghost gs-btn-lg"
            @click="openGuide"
          >
            已安装？打开引导
          </button>
        </div>
        <p v-if="!auth.loggedIn" class="gs-final-hint">
          安装后需
          <button type="button" class="gs-text-link" @click="loginModal.show({ redirect: route.fullPath })">
            登录闲猫
          </button>
          才能写入连接配置。
        </p>
      </div>
    </section>

    <footer class="gs-foot">
      <div class="gs-wrap gs-foot-inner">
        <span>闲猫助手 · 免费安装</span>
        <RouterLink class="gs-foot-link" to="/">闲猫市场</RouterLink>
      </div>
    </footer>

    <OneClickUseModal v-model:open="guideOpen" />
  </div>
</template>

<style scoped>
.gs {
  --gs-ink: #2c2a24;
  --gs-muted: #7a7568;
  --gs-line: rgba(44, 42, 36, 0.08);
  --gs-yellow: #ffd400;
  --gs-yellow-deep: #f0c200;
  --gs-yellow-soft: #fff3a8;
  --gs-ok: #2f9e5f;
  --gs-radius: 18px;
  --gs-display: "Instrument Sans", "DM Sans", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: var(--gs-ink);
  background:
    radial-gradient(1200px 520px at 12% -10%, rgba(255, 212, 0, 0.22), transparent 55%),
    radial-gradient(900px 480px at 92% 8%, rgba(255, 243, 168, 0.45), transparent 50%),
    linear-gradient(180deg, #fffced 0%, #fffdf5 42%, #faf8f2 100%);
  min-height: 100%;
}

.gs-wrap {
  width: min(1120px, calc(100% - 40px));
  margin: 0 auto;
}

.gs-top {
  position: sticky;
  top: 0;
  z-index: 20;
  backdrop-filter: blur(16px) saturate(1.2);
  -webkit-backdrop-filter: blur(16px) saturate(1.2);
  background: rgba(255, 252, 237, 0.82);
  border-bottom: 1px solid var(--gs-line);
}
.gs-top-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 60px;
}
.gs-top-brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-family: var(--gs-display);
  font-weight: 700;
  font-size: 1.02rem;
  letter-spacing: -0.02em;
  text-decoration: none;
  color: inherit;
}
.gs-top-brand img {
  width: 32px;
  height: 32px;
  object-fit: contain;
}
.gs-top-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.gs-top-link {
  color: var(--gs-muted);
  font-size: 0.92rem;
  padding: 8px 10px;
  text-decoration: none;
}
.gs-top-link:hover { color: var(--gs-ink); }

.gs-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 48px;
  padding: 0 22px;
  border-radius: 999px;
  border: 0;
  font: inherit;
  font-weight: 600;
  letter-spacing: -0.01em;
  cursor: pointer;
  text-decoration: none;
  color: inherit;
  transition: transform 0.18s ease, background 0.18s ease, box-shadow 0.18s ease;
}
.gs-btn:hover { transform: translateY(-1px); }
.gs-btn-primary {
  background: var(--gs-yellow);
  box-shadow: 0 10px 28px rgba(240, 194, 0, 0.28);
}
.gs-btn-primary:hover { background: var(--gs-yellow-deep); }
.gs-btn-ghost {
  background: rgba(255, 255, 255, 0.7);
  border: 1px solid var(--gs-line);
}
.gs-btn-lg { min-height: 56px; padding: 0 28px; font-size: 1.05rem; }
.gs-btn-sm { min-height: 40px; padding: 0 16px; font-size: 0.92rem; }

.gs-hero {
  padding: clamp(36px, 7vh, 72px) 0 clamp(48px, 8vh, 88px);
  overflow: hidden;
}
.gs-hero-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
  gap: clamp(28px, 5vw, 56px);
  align-items: center;
}
.gs-brand-mark {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 22px;
}
.gs-brand-mark img {
  width: 56px;
  height: 56px;
  object-fit: contain;
  filter: drop-shadow(0 8px 18px rgba(240, 194, 0, 0.25));
}
.gs-brand-mark span {
  font-family: var(--gs-display);
  font-size: clamp(1.6rem, 3vw, 2.1rem);
  font-weight: 700;
  letter-spacing: -0.04em;
  line-height: 1;
}
.gs-brand-mark .gs-free-pill {
  display: inline-flex;
  align-items: center;
  margin-left: 4px;
  padding: 5px 11px;
  border-radius: 999px;
  background: var(--gs-yellow);
  font-family: "DM Sans", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  line-height: 1.2;
  color: var(--gs-ink);
  box-shadow: 0 4px 12px rgba(240, 194, 0, 0.28);
}
.gs-hero h1 {
  margin: 0 0 16px;
  font-family: var(--gs-display);
  font-size: clamp(2.05rem, 4.6vw, 3.25rem);
  line-height: 1.12;
  letter-spacing: -0.04em;
  font-weight: 700;
  max-width: 14ch;
}
.gs-hero h1 em {
  font-style: normal;
  background: linear-gradient(180deg, transparent 62%, var(--gs-yellow-soft) 62%);
}
.gs-lead {
  margin: 0 0 28px;
  max-width: 38ch;
  font-size: clamp(1.02rem, 1.6vw, 1.15rem);
  line-height: 1.6;
  color: var(--gs-muted);
}
.gs-cta-row {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 22px;
}
.gs-note {
  color: var(--gs-muted);
  font-size: 0.9rem;
}
.gs-note strong { color: var(--gs-ink); font-weight: 600; }

.gs-visual {
  position: relative;
  min-height: 360px;
}
.gs-visual::before {
  content: "";
  position: absolute;
  inset: 8% 6% 12% 10%;
  border-radius: 40% 60% 55% 45% / 45% 40% 60% 55%;
  background:
    radial-gradient(circle at 35% 30%, rgba(255, 255, 255, 0.9), transparent 45%),
    linear-gradient(145deg, var(--gs-yellow-soft), rgba(255, 212, 0, 0.35));
  filter: blur(2px);
  z-index: 0;
}
.gs-mascot {
  position: relative;
  z-index: 1;
  display: block;
  width: min(100%, 460px);
  margin: 0 auto;
  filter: drop-shadow(0 24px 40px rgba(80, 60, 0, 0.12));
  animation: gs-bob 5.5s ease-in-out infinite;
}
.gs-chip {
  position: absolute;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.88);
  border: 1px solid rgba(255, 255, 255, 0.7);
  box-shadow: 0 12px 30px rgba(60, 50, 0, 0.08);
  font-size: 0.88rem;
  font-weight: 600;
  backdrop-filter: blur(10px);
}
.gs-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--gs-ok);
  box-shadow: 0 0 0 4px rgba(47, 158, 95, 0.15);
}
.gs-chip-a { left: 0; top: 18%; }
.gs-chip-b { right: 2%; bottom: 22%; }

.gs-block { padding: clamp(48px, 8vh, 88px) 0; }
.gs-block-tight { padding-top: 12px; }
.gs-head {
  max-width: 40rem;
  margin-bottom: 36px;
}
.gs-head h2 {
  margin: 0 0 10px;
  font-family: var(--gs-display);
  font-size: clamp(1.6rem, 3vw, 2.2rem);
  letter-spacing: -0.035em;
  line-height: 1.15;
}
.gs-head p {
  margin: 0;
  color: var(--gs-muted);
  font-size: 1.05rem;
  line-height: 1.55;
}

.gs-steps {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 18px;
  counter-reset: step;
}
.gs-step {
  padding: 28px 24px 26px;
  border-radius: var(--gs-radius);
  background: rgba(255, 255, 255, 0.72);
  border: 1px solid var(--gs-line);
}
.gs-step::before {
  counter-increment: step;
  content: "0" counter(step);
  display: block;
  margin-bottom: 18px;
  font-family: var(--gs-display);
  font-weight: 700;
  font-size: 0.95rem;
  letter-spacing: 0.04em;
  color: #b59a00;
}
.gs-step h3 {
  margin: 0 0 8px;
  font-size: 1.15rem;
  letter-spacing: -0.02em;
}
.gs-step p {
  margin: 0;
  color: var(--gs-muted);
  line-height: 1.55;
  font-size: 0.96rem;
}

.gs-compare {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}
.gs-pane {
  padding: 28px 26px;
  border-radius: var(--gs-radius);
  border: 1px solid var(--gs-line);
}
.gs-pane-old {
  background: rgba(0, 0, 0, 0.025);
  color: var(--gs-muted);
}
.gs-pane-new {
  background: linear-gradient(160deg, #fffef8, #fff4b8);
  border-color: rgba(240, 194, 0, 0.35);
}
.gs-pane h3 {
  margin: 0 0 14px;
  font-size: 1.05rem;
  color: var(--gs-ink);
}
.gs-pane ul {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 10px;
}
.gs-pane li {
  display: grid;
  grid-template-columns: 18px 1fr;
  gap: 8px;
  align-items: start;
  line-height: 1.45;
  font-size: 0.95rem;
}
.gs-pane li i {
  font-style: normal;
  font-weight: 700;
  line-height: 1.45;
}

.gs-agents {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px;
}
.gs-agent {
  display: flex;
  flex-direction: column;
  gap: 4px;
  align-items: flex-start;
  text-align: left;
  padding: 18px 16px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.65);
  border: 1px solid transparent;
}
.gs-agent strong {
  font-size: 0.98rem;
  letter-spacing: -0.02em;
}
.gs-agent span {
  color: var(--gs-muted);
  font-size: 0.84rem;
  line-height: 1.4;
}

.gs-final {
  text-align: center;
  padding: clamp(56px, 10vh, 100px) 0 64px;
}
.gs-final h2 {
  margin: 0 0 12px;
  font-family: var(--gs-display);
  font-size: clamp(1.8rem, 3.5vw, 2.6rem);
  letter-spacing: -0.04em;
}
.gs-final p {
  margin: 0 auto 28px;
  max-width: 36ch;
  color: var(--gs-muted);
  font-size: 1.08rem;
  line-height: 1.55;
}
.gs-final-actions {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 12px;
}
.gs-final-hint {
  margin: 18px auto 0 !important;
  font-size: 0.92rem !important;
}
.gs-text-link {
  border: 0;
  background: none;
  padding: 0;
  font: inherit;
  color: var(--gs-ink);
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}

.gs-foot {
  border-top: 1px solid var(--gs-line);
  padding: 22px 0 36px;
  color: var(--gs-muted);
  font-size: 0.88rem;
}
.gs-foot-inner {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.gs-foot-link {
  color: var(--gs-muted);
  text-decoration: none;
}
.gs-foot-link:hover { color: var(--gs-ink); }

@keyframes gs-bob {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-10px); }
}

@media (max-width: 900px) {
  .gs-hero-grid,
  .gs-steps,
  .gs-compare,
  .gs-agents { grid-template-columns: 1fr 1fr; }
  .gs-hero h1 { max-width: none; }
  .gs-visual { min-height: 300px; order: -1; }
}
@media (max-width: 640px) {
  .gs-wrap { width: min(1120px, calc(100% - 28px)); }
  .gs-steps,
  .gs-compare,
  .gs-agents { grid-template-columns: 1fr; }
  .gs-chip-a,
  .gs-chip-b { display: none; }
  .gs-brand-mark img { width: 44px; height: 44px; }
  .gs-top-link { display: none; }
}
</style>
