import { describe, expect, it } from 'vitest'

import { membershipRefreshDue } from './automatic-membership'

const now = new Date('2026-12-04T12:00:00.000Z')

describe('automatic DAO membership refresh timing', () => {
  it('checks a newly verified wallet as soon as cooldown permits', () => {
    expect(membershipRefreshDue({ now, lastAttemptAt: new Date(now.getTime() - 61_000),
      lastSuccessAt: new Date(now.getTime() - 120_000), pendingWallet: true })).toBe(true)
  })

  it('does not duplicate a recent run even with a pending wallet', () => {
    expect(membershipRefreshDue({ now, lastAttemptAt: new Date(now.getTime() - 10_000),
      lastSuccessAt: null, pendingWallet: true })).toBe(false)
  })

  it('refreshes balances after 15 minutes but not before', () => {
    expect(membershipRefreshDue({ now, lastAttemptAt: new Date(now.getTime() - 60_000),
      lastSuccessAt: new Date(now.getTime() - 14 * 60_000), pendingWallet: false })).toBe(false)
    expect(membershipRefreshDue({ now, lastAttemptAt: new Date(now.getTime() - 60_000),
      lastSuccessAt: new Date(now.getTime() - 15 * 60_000), pendingWallet: false })).toBe(true)
  })
})
