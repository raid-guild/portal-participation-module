import { describe, expect, it } from 'vitest'

import { isPayableLiveInvoiceHold } from './monthly-allowance'
import { publicTestCheckout } from './member-contribution-service'

const capturedAt = new Date('2026-12-01T00:00:00.000Z')

describe('one potentially payable live Shopify invoice at a time', () => {
  it('holds pending and unknown-outcome invoices', () => {
    expect(isPayableLiveInvoiceHold({ status: 'creating', orderId: null, capturedAt: null })).toBe(true)
    expect(isPayableLiveInvoiceHold({ status: 'pending', orderId: null, capturedAt: null })).toBe(true)
    expect(isPayableLiveInvoiceHold({ status: 'needs_review', orderId: null, capturedAt: null })).toBe(true)
    expect(isPayableLiveInvoiceHold({ status: 'disputed', orderId: 'order-1', capturedAt: null })).toBe(true)
  })

  it('permits a fresh card contribution after a known captured order is reviewed or disputed', () => {
    expect(isPayableLiveInvoiceHold({ status: 'captured', orderId: 'order-1', capturedAt })).toBe(false)
    expect(isPayableLiveInvoiceHold({ status: 'needs_review', orderId: 'order-1', capturedAt })).toBe(false)
    expect(isPayableLiveInvoiceHold({ status: 'disputed', orderId: 'order-1', capturedAt })).toBe(false)
  })

  it('projects the exact same hold flag for the browser', () => {
    const checkout = { id: 'checkout', status: 'needs_review', orderId: 'order-1', capturedAt,
      amountMinor: 2000, periodKey: '2026-12', checkoutUrl: null, cumulativeRefundedSubtotalMinor: 0,
      errorCode: null, environment: 'shopify_live' } as unknown as Parameters<typeof publicTestCheckout>[0]
    expect(publicTestCheckout(checkout).payableHold).toBe(false)
    expect(publicTestCheckout({ ...checkout, capturedAt: null }).payableHold).toBe(true)
    expect(publicTestCheckout({ ...checkout, environment: 'shopify_test' }).payableHold).toBe(false)
  })
})
