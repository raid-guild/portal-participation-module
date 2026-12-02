import { describe, expect, it } from 'vitest'

import { LeaderboardError, leaderboardPeriod, rankMemberContributions, requireCurrentConsentPeriod } from './service'

describe('member contribution leaderboard projection', () => {
  it('uses the UTC month, including at a local-time boundary', () => {
    expect(leaderboardPeriod(new Date('2027-01-01T00:00:00.000Z'))).toBe('2027-01')
    expect(leaderboardPeriod(new Date('2026-12-31T23:59:59.999Z'))).toBe('2026-12')
  })

  it('rejects stale consent mutations after UTC rollover and never substitutes the new month', () => {
    const now = new Date('2027-01-01T00:00:00.000Z')
    expect(() => requireCurrentConsentPeriod('2026-12', now)).toThrow(LeaderboardError)
    expect(() => requireCurrentConsentPeriod('2026-12', now)).toThrow('The month changed')
    expect(requireCurrentConsentPeriod('2027-01', now)).toBe('2027-01')
    expect(() => requireCurrentConsentPeriod(undefined, now)).toThrow(LeaderboardError)
  })

  it('omits zeroes and assigns competition ranks for ties', () => {
    expect(rankMemberContributions([
      { name: 'Zed', amountMinor: 20000 }, { name: 'Ada', amountMinor: 20000 },
      { name: 'Max', amountMinor: 12000 }, { name: 'No payment', amountMinor: 0 },
    ])).toEqual([
      { rank: 1, name: 'Ada', amountMinor: 20000 },
      { rank: 1, name: 'Zed', amountMinor: 20000 },
      { rank: 3, name: 'Max', amountMinor: 12000 },
    ])
  })
})
