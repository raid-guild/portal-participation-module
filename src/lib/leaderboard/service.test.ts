import { describe, expect, it } from 'vitest'

import { countableCardPrincipal, countedContributionAmount, latestCardEvidence, leaderboardPeriod, rankMemberContributions, safeLeaderboardName } from './service'

describe('member contribution leaderboard projection', () => {
  it('uses the UTC month, including at a local-time boundary', () => {
    expect(leaderboardPeriod(new Date('2027-01-01T00:00:00.000Z'))).toBe('2027-01')
    expect(leaderboardPeriod(new Date('2026-12-31T23:59:59.999Z'))).toBe('2026-12')
  })

  it('caps combined card and wxDAI principal at $200', () => {
    expect(countedContributionAmount([2000, 2000, 17000])).toBe(20000)
    expect(countedContributionAmount([2000, 4000])).toBe(6000)
    expect(countedContributionAmount([0, -2000])).toBe(0)
    // The public member board ranks actual money paid, not the uplifted share-credit quote.
    expect(countedContributionAmount([19400])).toBe(19400)
  })

  it('never uses email or wallet address as a display name', () => {
    expect(safeLeaderboardName('Ada')).toBe('Ada')
    expect(safeLeaderboardName('a@example.com')).toBe('RaidGuild member')
    expect(safeLeaderboardName(`0x${'a'.repeat(40)}`)).toBe('RaidGuild member')
    expect(safeLeaderboardName(null)).toBe('RaidGuild member')
  })

  it('counts verified card principal in capture month, net of refunds, before treasury settlement', () => {
    const checkout = { status: 'refunded', orderId: 'gid://shopify/Order/7', commerceCheckoutId: 'mcc_1', amountMinor: 2000, cumulativeRefundedSubtotalMinor: 500 }
    const proof = { schemaVersion: 1, eventId: 'proof', type: 'card_evidence_verified', environment: 'shopify_live', authorizationId: 'auth',
      commerceCheckoutId: 'mcc_1', shopDomain: 'shop.example', orderId: 'gid://shopify/Order/7', currency: 'USD',
      productSubtotalMinor: 2000, taxMinor: 0, cumulativeRefundedSubtotalMinor: 500, cumulativeRefundedTaxMinor: 0,
      occurredAt: '2026-12-01T00:00:00.000Z', verifiedAt: '2026-12-02T00:00:00.000Z',
      cardCaptureVerified: true, capturedAt: '2026-11-30T23:59:59.000Z' }
    const november = [new Date('2026-11-01T00:00:00.000Z'), new Date('2026-12-01T00:00:00.000Z')] as const
    const december = [november[1], new Date('2027-01-01T00:00:00.000Z')] as const
    expect(countableCardPrincipal(checkout, proof, ...november)).toBe(1500)
    expect(countableCardPrincipal(checkout, proof, ...december)).toBe(0)
    expect(countableCardPrincipal(checkout, { ...proof, cardCaptureVerified: false }, ...november)).toBe(0)
    expect(countableCardPrincipal(checkout, { ...proof, cumulativeRefundedSubtotalMinor: 0 }, ...november)).toBe(0)
    expect(countableCardPrincipal({ ...checkout, status: 'needs_review' }, proof, ...november)).toBe(0)
    const hold = { ...proof, eventId: 'hold', cardCaptureVerified: false, cardEvidenceHeld: true }
    const delayed = { ...proof, eventId: 'delayed', verifiedAt: '2026-12-03T00:00:00.000Z' }
    expect(countableCardPrincipal(checkout, latestCardEvidence([{ payload: hold }, { payload: delayed }]), ...november)).toBe(0)
    expect(countableCardPrincipal(checkout, latestCardEvidence([{ payload: delayed }, { payload: hold }]), ...november)).toBe(0)
    expect(countableCardPrincipal(checkout, latestCardEvidence([{ payload: delayed }, { payload: { ...proof, cardCaptureVerified: false } }]), ...november)).toBe(1500)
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
