import { describe, expect, it } from 'vitest'
import { isHelperPromoHost, normalizeHost } from '@/utils/helperHost'

describe('helperHost', () => {
  it('normalizes host', () => {
    expect(normalizeHost('https://Helper.Idlicat.com/')).toBe('helper.idlicat.com')
    expect(normalizeHost('helper.idlicat.com:443')).toBe('helper.idlicat.com')
  })

  it('recognizes default helper subdomain', () => {
    expect(isHelperPromoHost('helper.idlicat.com')).toBe(true)
    expect(isHelperPromoHost('idlicat.com')).toBe(false)
    expect(isHelperPromoHost('localhost')).toBe(false)
  })
})
