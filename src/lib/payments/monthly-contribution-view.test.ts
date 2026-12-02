import { describe, expect, it } from 'vitest'
import { contributionForPeriod, monthlyContributionPreview, proposedShareEstimate } from './monthly-contribution-view'

describe('monthly contribution display', () => {
  it('keeps test attempts and closed past card receipts out of the current contribution', () => {
    expect(contributionForPeriod([
      { environment: 'shopify_test', periodKey: '2026-12', status: 'needs_review' },
      { environment: 'shopify_live', periodKey: '2026-11', status: 'captured' },
    ], '2026-12')).toBeUndefined()
  })

  it('uses the actual current live card record, or shows a still-held prior invoice', () => {
    const prior = { environment: 'shopify_live', periodKey: '2026-11', status: 'pending', amountUSD: 60 }
    const current = { environment: 'shopify_live', periodKey: '2026-12', status: 'captured', amountUSD: 40 }
    expect(contributionForPeriod([prior, current], '2026-12')).toBe(current)
    expect(contributionForPeriod([prior], '2026-12')).toBe(prior)
  })

  it('estimates from the selected or recorded amount without presenting an out-of-policy estimate', () => {
    expect(proposedShareEstimate(20)).toBe(8)
    expect(proposedShareEstimate(80)).toBe(32)
    expect(proposedShareEstimate(220)).toBeNull()
  })

  it('subtracts a captured $20 from projected headroom without adding to cleared share credit', () => {
    expect(monthlyContributionPreview(0, [
      { id: 'paid', rail: 'shopify', amountMinor: 2000, status: 'awaiting_treasury_settlement' },
      { id: 'unpaid', rail: 'shopify', amountMinor: 6000, status: 'pending' },
      { id: 'transfer', rail: 'wxdai', amountMinor: 10000, status: 'observed' },
    ], 20000)).toMatchObject({
      confirmedMinor: 0, awaitingSettlementMinor: 2000, remainingMinor: 18000,
      confirmedShares: 0, projectedShares: 8, additionalShares: 72,
    })
  })

  it('never projects more than the monthly cap when cleared and captured payments overlap the cap', () => {
    expect(monthlyContributionPreview(12000, [
      { id: 'paid', rail: 'shopify', amountMinor: 10000, status: 'awaiting_treasury_settlement' },
    ], 2000)).toMatchObject({ confirmedShares: 48, projectedShares: 80, remainingMinor: 0, additionalShares: 0 })
  })
})
