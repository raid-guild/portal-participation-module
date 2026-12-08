import { describe, expect, it, vi } from 'vitest'

import { getDatabase } from '../db/client'
import { getLatestSuccessfulMembershipRun, getMembershipConfig } from '../dao/membership'
import { daoMembershipSnapshots, users } from '../db/schema'
import { loadPilotCredits } from '../payments/pilot-credit'
import { countableCardPrincipal, countedContributionAmount, getMemberContributionLeaderboard, latestCardEvidence, leaderboardPeriod, rankMemberContributions, safeLeaderboardName } from './service'

vi.mock('../db/client')
vi.mock('../payments/pilot-credit')
vi.mock('../dao/membership', async (importOriginal) => ({
  ...await importOriginal<typeof import('../dao/membership')>(),
  getLatestSuccessfulMembershipRun: vi.fn(),
  getMembershipConfig: vi.fn(),
}))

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

  it('ranks a verified member whose only December contribution is a pilot credit without leaking receipt details', async () => {
    const walletAddress = `0x${'a'.repeat(40)}`
    const now = new Date('2026-12-08T00:00:00.000Z')
    vi.mocked(getLatestSuccessfulMembershipRun).mockResolvedValue({
      id: 'run', completedAt: now, cutoffBlockHash: 'hash', chainId: 100,
      daoAddress: walletAddress, sharesTokenAddress: walletAddress, tokenDecimals: 18,
      thresholdRaw: String(100n * 10n ** 18n),
    } as NonNullable<Awaited<ReturnType<typeof getLatestSuccessfulMembershipRun>>>)
    vi.mocked(getMembershipConfig).mockReturnValue({
      daoAddress: walletAddress, sharesTokenAddress: walletAddress, thresholdShares: 100n,
    } as ReturnType<typeof getMembershipConfig>)
    vi.mocked(getDatabase).mockReturnValue({
      select: () => ({
        from: (table: unknown) => {
          const result = {
            innerJoin: () => result,
            where: async () => table === daoMembershipSnapshots
              ? ['viewer', 'pilot-member'].map((userId) => ({
                userId, eligible: true, balance: String(100n * 10n ** 18n),
                snapshotAddress: walletAddress, walletAddress,
              }))
              : table === users ? [{ id: 'pilot-member', displayName: 'Member' }] : [],
          }
          return result
        },
      }),
    } as unknown as ReturnType<typeof getDatabase>)
    vi.mocked(loadPilotCredits).mockImplementation(async (_, period) => period === '2026-12'
      ? new Map([['pilot-member', [{
        id: 'pilot', pilotCreditId: 'pilot', rail: 'wxdai', amountMinor: 2000,
        accountingPeriodKey: '2026-12', clearedAt: '2026-11-18T00:00:00.000Z', evidence: 'private-receipt',
      }]]])
      : new Map())

    await expect(getMemberContributionLeaderboard('viewer', now)).resolves.toEqual([
      { rank: 1, name: 'Member', amountMinor: 2000 },
    ])
    expect(loadPilotCredits).toHaveBeenCalledWith(undefined, '2026-12')
    await expect(getMemberContributionLeaderboard('viewer', new Date('2026-11-30T00:00:00.000Z'))).resolves.toEqual([])
    await expect(getMemberContributionLeaderboard('outsider', now)).rejects.toMatchObject({ status: 403 })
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
