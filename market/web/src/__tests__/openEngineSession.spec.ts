import { describe, expect, it } from 'vitest'
import {
  ENGINE_SESSION_REUSE_SKEW_MS,
  canReuseEngineSession,
} from '@/views/admin/openEngineSession'

function memStorage(data: Record<string, string>): Pick<Storage, 'getItem'> {
  return { getItem: (k) => (k in data ? data[k] : null) }
}

describe('canReuseEngineSession', () => {
  const now = 1_000_000

  it('reuses when token, user, and expiry are fresh', () => {
    expect(
      canReuseEngineSession(
        now,
        memStorage({
          engine_auth_token: 'tok',
          engine_auth_user: '{}',
          engine_token_expires_at: String(now + ENGINE_SESSION_REUSE_SKEW_MS + 1),
        }),
      ),
    ).toBe(true)
  })

  it('refreshes when expiry is within skew', () => {
    expect(
      canReuseEngineSession(
        now,
        memStorage({
          engine_auth_token: 'tok',
          engine_auth_user: '{}',
          engine_token_expires_at: String(now + ENGINE_SESSION_REUSE_SKEW_MS),
        }),
      ),
    ).toBe(false)
  })

  it('refreshes when user or token missing', () => {
    expect(
      canReuseEngineSession(
        now,
        memStorage({
          engine_auth_token: 'tok',
          engine_token_expires_at: String(now + 120_000),
        }),
      ),
    ).toBe(false)
  })
})
