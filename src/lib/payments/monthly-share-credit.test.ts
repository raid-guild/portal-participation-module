import { describe, expect, it } from 'vitest'

import { projectMonthlyShareCredit } from './monthly-share-credit'

describe('monthly member share credit', () => {
  it('attributes an earlier pilot receipt to December only and consumes the normal cap', () => {
    const pilot = { id: 'pilot-id', rail: 'wxdai' as const, amountMinor: 2000, clearedAt: '2026-11-18T02:27:10.000Z',
      accountingPeriodKey: '2026-12', evidence: '0x' + 'a'.repeat(64), pilotCreditId: 'pilot-id' }
    const card = { id: 'card', rail: 'shopify' as const, amountMinor: 19000, clearedAt: '2026-12-09T12:00:00.000Z', evidence: 'card' }
    expect(projectMonthlyShareCredit('2026-11', [pilot], [])).toMatchObject({ eligibleMinor: 0 })
    expect(projectMonthlyShareCredit('2027-01', [pilot], [])).toMatchObject({ eligibleMinor: 0 })
    const december = projectMonthlyShareCredit('2026-12', [pilot, card], [])
    expect(december).toMatchObject({ clearedMinor: 21000, eligibleMinor: 20000, excessMinor: 1000, proposedShares: 80 })
    expect(december.sources.find((source) => source.pilotCreditId)).toMatchObject({ amountMinor: 2000, eligibleMinor: 2000, clearedAt: pilot.clearedAt })
  })
  it('counts repeated cleared payments, but allocates no more than $200 for shares', () => {
    const value = projectMonthlyShareCredit('2026-12', [
      { id: 'b', rail: 'shopify', amountMinor: 10000, clearedAt: '2026-12-10T00:00:00.000Z', evidence: 'capture-hash' },
      { id: 'a', rail: 'wxdai', amountMinor: 12000, clearedAt: '2026-12-02T00:00:00.000Z', evidence: '0xhash' },
    ], [])
    expect(value).toMatchObject({ clearedMinor: 22000, eligibleMinor: 20000, excessMinor: 2000, proposedShares: 80, remainingMinor: 0 })
    expect(value.sources.map((source) => [source.id, source.eligibleMinor, source.excessMinor])).toEqual([
      ['a', 12000, 0], ['b', 8000, 2000],
    ])
  })

  it('applies the cap to pre-discount credit across mixed card and wxDAI payments', () => {
    const value = projectMonthlyShareCredit('2026-12', [
      { id: 'card', rail: 'shopify', amountMinor: 10000, clearedAt: '2026-12-02T00:00:00.000Z', evidence: 'card' },
      { id: 'wxdai', rail: 'wxdai', amountMinor: 12000, paidMinor: 11640,
        clearedAt: '2026-12-03T00:00:00.000Z', evidence: 'chain' },
    ], [])
    expect(value).toMatchObject({ eligibleMinor: 20000, excessMinor: 2000, proposedShares: 80 })
    expect(value.sources.find((source) => source.id === 'wxdai')).toMatchObject({ paidMinor: 11640,
      amountMinor: 12000, eligibleMinor: 10000, excessMinor: 2000 })
  })

  it('uses settled month, not the month an invoice was created or captured', () => {
    const card = { id: 'card', rail: 'shopify' as const, amountMinor: 2000, clearedAt: '2027-01-02T12:00:00.000Z', evidence: 'capture-hash' }
    expect(projectMonthlyShareCredit('2026-12', [card], [{ id: card.id, rail: 'shopify', amountMinor: 2000, status: 'awaiting_treasury_settlement' }]))
      .toMatchObject({ clearedMinor: 0, eligibleMinor: 0, pending: [{ id: 'card' }] })
    expect(projectMonthlyShareCredit('2027-01', [card], [])).toMatchObject({ clearedMinor: 2000, proposedShares: 8 })
  })

  it('does not count pending or unsupported cleared evidence', () => {
    const value = projectMonthlyShareCredit('2026-12', [
      { id: 'invalid', rail: 'wxdai', amountMinor: 2000, clearedAt: '2026-12-02T00:00:00.000Z', evidence: '' },
    ], [{ id: 'pending', rail: 'wxdai', amountMinor: 2000, status: 'observed' }])
    expect(value.eligibleMinor).toBe(0)
    expect(value.pending).toHaveLength(1)
  })

  it('is deterministic for a number of sources exceeding displayed history limits', () => {
    const sources = Array.from({ length: 30 }, (_, index) => ({
      id: String(index).padStart(2, '0'), rail: 'wxdai' as const, amountMinor: 2000,
      clearedAt: '2026-12-15T00:00:00.000Z', evidence: `hash-${index}`,
    }))
    const forward = projectMonthlyShareCredit('2026-12', sources, [])
    const reverse = projectMonthlyShareCredit('2026-12', [...sources].reverse(), [])
    expect(forward).toEqual(reverse)
    expect(forward).toMatchObject({ clearedMinor: 60000, eligibleMinor: 20000, excessMinor: 40000, proposedShares: 80 })
  })
})
