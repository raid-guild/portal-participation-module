import { describe, expect, it } from 'vitest'

import { buildIssuancePayloadV2, issuancePayloadHash, issuanceSourceManifest, type IssuanceCreditSource, type IssuanceInput } from './build'
import { WXDAI_DISCOUNT_POLICY } from '../payments/member-contribution-pricing'

const wallet = '0x1111111111111111111111111111111111111111'
const input: Omit<IssuanceInput, 'payments'> = {
  periodKey: '2026-12', cutoffAt: '2027-01-01T00:00:00.000Z',
  run: { id: 'run', chainId: 100, daoAddress: '0x2222222222222222222222222222222222222222',
    sharesTokenAddress: '0x3333333333333333333333333333333333333333', cutoffBlockNumber: '123',
    cutoffBlockHash: '0xabc', thresholdRaw: (100n * 10n ** 18n).toString(), tokenDecimals: 18 },
  policy: { version: 'dao-approved-v2', paymentBasis: 'gross', sharePriceMinorUnits: 250, maxMonthlyMinorUnits: 20000 },
  snapshots: [{ userId: 'member', walletLinkId: 'wallet', walletAddress: wallet,
    shareBalanceRaw: (100n * 10n ** 18n).toString(), eligible: true }],
  wallets: [{ id: 'wallet', userId: 'member', address: wallet, chainId: 100,
    verifiedAt: '2026-01-01T00:00:00.000Z', revokedAt: null }],
}
const sources: IssuanceCreditSource[] = [
  { id: 'pay', rail: 'wxdai', userId: 'member', periodKey: '2026-12', planKey: 'member_share_120',
    status: 'confirmed', amountMinorUnits: 12000, currency: 'USD', clearedAt: '2026-12-05T00:00:00.000Z',
    evidence: '0xhash', evidenceHash: 'payment-evidence' },
  { id: 'settlement', rail: 'shopify', userId: 'member', periodKey: '2026-12', planKey: 'member_share_100',
    status: 'confirmed', amountMinorUnits: 10000, currency: 'USD', clearedAt: '2026-12-20T00:00:00.000Z',
    evidence: 'capture-hash', evidenceHash: 'settlement-evidence' },
]

describe('frozen capped mixed-rail review', () => {
  it('pins a prior-month pilot receipt as December credit without a fake payment ID', () => {
    const receiptHash = `0x${'a'.repeat(64)}`
    const pilot: IssuanceCreditSource = { id: 'pilot-credit-id', pilotCreditId: 'pilot-credit-id',
      rail: 'wxdai', userId: 'member', periodKey: '2026-12', accountingPeriodKey: '2026-12',
      planKey: 'member_share_20', status: 'confirmed', amountMinorUnits: 2000, currency: 'USD',
      clearedAt: '2026-11-12T12:00:00.000Z', evidence: receiptHash,
      pilotTransactionHash: receiptHash, evidenceHash: 'synthetic-proof' }
    const review = buildIssuancePayloadV2({ ...input, sources: [pilot] })
    expect(buildIssuancePayloadV2({ ...input, periodKey: '2026-11',
      cutoffAt: '2026-12-01T00:00:00.000Z', sources: [pilot] }).creditSources).toEqual([])
    expect(review.included[0]).toMatchObject({ amountMinorUnits: 2000, paymentIds: [] })
    expect(review.creditSources[0]).toMatchObject({ clearedAt: pilot.clearedAt, accountingPeriodKey: '2026-12' })
    expect(review.blockers).toEqual([])
    expect(issuanceSourceManifest(review)).toEqual([])
    expect(issuancePayloadHash(review)).not.toBe(issuancePayloadHash(buildIssuancePayloadV2({ ...input,
      sources: [{ ...pilot, evidenceHash: 'changed-proof' }] })))
  })
  it('preserves the pre-discount frozen payload hash for legacy sources', () => {
    expect(issuancePayloadHash(buildIssuancePayloadV2({ ...input, sources })))
      .toBe('9b21dd38be94cb1d5a86f75adbe84a1c6ebc93a4ee2908324fc953a6277f87a7')
  })

  it('credits nominal amount after verified discount and rejects incomplete policy metadata', () => {
    const discounted: IssuanceCreditSource = { ...sources[0], amountMinorUnits: 20000, planKey: 'member_share_200',
      paidMinorUnits: 19400, pricingPolicyVersion: WXDAI_DISCOUNT_POLICY }
    const discountedPolicy = { ...input.policy, version: 'dao-approved-v2+wxdai-discount-v1' }
    const review = buildIssuancePayloadV2({ ...input, policy: discountedPolicy, sources: [discounted] })
    expect(review.included[0]).toMatchObject({ amountMinorUnits: 20000, shareAmountRaw: (80n * 10n ** 18n).toString() })
    expect(review.creditSources[0]).toMatchObject({ paidMinorUnits: 19400, amountMinorUnits: 20000 })
    expect(buildIssuancePayloadV2({ ...input, sources: [discounted] }).blockers)
      .toContain('DAO-approved wxDAI discount issuance policy is not configured.')
    expect(issuancePayloadHash(review)).not.toBe(issuancePayloadHash(buildIssuancePayloadV2({ ...input, policy: discountedPolicy,
      sources: [{ ...discounted, evidenceHash: 'tampered-quote' }] })))
    expect(buildIssuancePayloadV2({ ...input, policy: discountedPolicy, sources: [{ ...discounted, pricingPolicyVersion: undefined }] }).blockers)
      .toContain('Unresolved source evidence requires independent review.')
    expect(buildIssuancePayloadV2({ ...input, policy: discountedPolicy, sources: [{ ...discounted, paidMinorUnits: undefined }] }).blockers)
      .toContain('Unresolved source evidence requires independent review.')
  })
  it('allocates the $200 cap deterministically without discarding excess or card evidence', () => {
    const first = buildIssuancePayloadV2({ ...input, sources })
    const second = buildIssuancePayloadV2({ ...input, sources: [...sources].reverse() })
    expect(first).toEqual(second)
    expect(first.schemaVersion).toBe(2)
    expect(first.included[0]).toMatchObject({ amountMinorUnits: 20000, shareAmountRaw: (80n * 10n ** 18n).toString() })
    expect(first.creditSources.find((source) => source.id === 'settlement')).toMatchObject({ eligibleMinorUnits: 8000, excessMinorUnits: 2000 })
    expect(issuanceSourceManifest(first)).toEqual([{ paymentId: 'pay', included: true }])
    expect(first.blockers).toEqual([])
  })

  it('makes a frozen review stale when new source or refund evidence arrives under the cap', () => {
    const original = buildIssuancePayloadV2({ ...input, sources })
    const added = buildIssuancePayloadV2({ ...input, sources: [...sources, { ...sources[0], id: 'pay2', evidenceHash: 'second' }] })
    const refunded = buildIssuancePayloadV2({ ...input, sources: sources.map((source) => source.id === 'settlement'
      ? { ...source, status: 'refunded', evidence: null, evidenceHash: 'refund-evidence' } : source) })
    expect(issuancePayloadHash(added)).not.toBe(issuancePayloadHash(original))
    expect(issuancePayloadHash(refunded)).not.toBe(issuancePayloadHash(original))
    expect(refunded.blockers).toContain('Unresolved source evidence requires independent review.')
  })

  it('attributes a card settlement to its settlement month', () => {
    const late = { ...sources[1], periodKey: '2027-01', clearedAt: '2027-01-02T00:00:00.000Z' }
    const december = buildIssuancePayloadV2({ ...input, sources: [sources[0], late] })
    expect(december.creditSources.map((source) => source.id)).toEqual(['pay'])
  })
})
