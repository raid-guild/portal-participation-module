import { describe, expect, it } from 'vitest'
import { contributionForPeriod, proposedShareEstimate } from './monthly-contribution-view'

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
})
