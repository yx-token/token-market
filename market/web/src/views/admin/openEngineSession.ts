const TOKEN_KEY = 'engine_auth_token'
const USER_KEY = 'engine_auth_user'
const EXPIRES_KEY = 'engine_token_expires_at'

/** 剩余有效期少于此值则重新换票，避免刚进管理端就 401。 */
export const ENGINE_SESSION_REUSE_SKEW_MS = 60_000

/** 本地已有未过期引擎会话时可跳过换票（省掉 bcrypt / 网络往返）。 */
export function canReuseEngineSession(
  now = Date.now(),
  storage: Pick<Storage, 'getItem'> = localStorage,
): boolean {
  const token = storage.getItem(TOKEN_KEY)
  const user = storage.getItem(USER_KEY)
  const exp = Number(storage.getItem(EXPIRES_KEY) || 0)
  return Boolean(token && user && Number.isFinite(exp) && exp > now + ENGINE_SESSION_REUSE_SKEW_MS)
}
