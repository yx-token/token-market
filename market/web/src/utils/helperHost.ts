/**
 * 助手推广子域：根路径应落到产品页 /helper。
 * 默认 helper.idlicat.com；可用 VITE_HELPER_HOSTS 追加（逗号分隔）。
 */
export const DEFAULT_HELPER_HOSTS = ['helper.idlicat.com']

function extraHosts(): string[] {
  try {
    const raw = String(import.meta.env.VITE_HELPER_HOSTS || '')
    return raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  } catch {
    return []
  }
}

export function normalizeHost(hostname: string): string {
  let host = String(hostname || '')
    .trim()
    .toLowerCase()
  host = host.replace(/^https?:\/\//, '')
  const cut = host.search(/[/?]/)
  if (cut >= 0) host = host.slice(0, cut)
  if (host.includes(':') && !host.startsWith('[')) {
    host = host.split(':')[0] || host
  }
  return host.replace(/\.$/, '')
}

export function isHelperPromoHost(hostname?: string): boolean {
  const host =
    hostname !== undefined
      ? normalizeHost(hostname)
      : typeof window !== 'undefined'
        ? normalizeHost(window.location.hostname)
        : ''
  if (!host) return false
  const allow = new Set([...DEFAULT_HELPER_HOSTS, ...extraHosts()])
  return allow.has(host)
}
