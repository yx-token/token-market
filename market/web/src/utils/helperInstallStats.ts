/**
 * 闲猫助手安装统计：落地页上报 download / online；下载接口服务端也会记一条。
 * 失败一律静默，不能影响安装流程。
 */
import { getVisitorId } from '@/utils/promo'
import type { OneClickOS } from '@/utils/oneClickUse'

export const HELPER_EVENT_PATH = '/api/one-click/helper/events'

export type HelperEventKind = 'download' | 'online' | 'bound'

export interface HelperEventBody {
  kind: HelperEventKind
  os?: OneClickOS | string
  source?: string
  visitor_id?: string
  referrer?: string
}

function authHeader(): Record<string, string> {
  try {
    const token = window.localStorage.getItem('tm_token')
    return token ? { Authorization: `Bearer ${token}` } : {}
  } catch {
    return {}
  }
}

/** 给下载链接带上 visitor / source，便于服务端落库 */
export function withHelperDownloadQuery(url: string, source = 'helper-landing'): string {
  try {
    const u = new URL(url, window.location.origin)
    u.searchParams.set('visitor', getVisitorId())
    u.searchParams.set('source', source)
    return `${u.pathname}${u.search}`
  } catch {
    return url
  }
}

export function reportHelperEvent(partial: HelperEventBody): void {
  try {
    const body: HelperEventBody = {
      kind: partial.kind,
      os: partial.os || '',
      source: partial.source || 'helper-landing',
      visitor_id: partial.visitor_id || getVisitorId(),
      referrer: partial.referrer ?? (typeof document !== 'undefined' ? document.referrer || '' : ''),
    }
    const pending = fetch(HELPER_EVENT_PATH, {
      method: 'POST',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        ...authHeader(),
      },
      body: JSON.stringify(body),
    })
    if (pending && typeof pending.catch === 'function') pending.catch(() => {})
  } catch {
    // ignore
  }
}
