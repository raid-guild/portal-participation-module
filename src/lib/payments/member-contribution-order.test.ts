import { afterEach, describe, expect, it, vi } from 'vitest'

import { memberContributionCheckouts, memberContributionEvents } from '../db/schema'

const mocks = vi.hoisted(() => ({ database: null as unknown }))
vi.mock('../db/client', () => ({ getDatabase: () => mocks.database }))

import { acceptTestMemberContributionEvent, MemberContributionError } from './member-contribution-service'

afterEach(() => { vi.unstubAllEnvs() })

describe('Shopify order attribution', () => {
  it('returns 409 before recording an order already assigned to a different checkout', async () => {
    vi.stubEnv('COMMERCE_BASE_URL', 'https://commerce.example')
    vi.stubEnv('COMMERCE_CONTRIBUTION_CHECKOUT_KEY', 'key')
    vi.stubEnv('COMMERCE_SHOP_DOMAIN', 'example.myshopify.com')
    let checkoutReads = 0
    const inserts = vi.fn()
    const tx = {
      execute: vi.fn(async () => undefined),
      select: () => ({ from: (table: unknown) => ({ where: () => ({ limit: async () => {
        if (table === memberContributionEvents) return []
        if (table === memberContributionCheckouts) {
          checkoutReads++
          return checkoutReads === 1
            ? [{ id: 'checkout-one', commerceCheckoutId: 'mcc_123', environment: 'shopify_live', orderId: null }]
            : [{ id: 'checkout-two' }]
        }
        return []
      } }) }) }),
      insert: inserts,
    }
    mocks.database = { transaction: async (action: (database: typeof tx) => Promise<unknown>) => action(tx) }
    const event = { schemaVersion: 1, eventId: 'event-1', type: 'capture_verified', environment: 'shopify_live',
      authorizationId: 'checkout-one', commerceCheckoutId: 'mcc_123', shopDomain: 'example.myshopify.com',
      orderId: 'order-shared', currency: 'USD', productSubtotalMinor: 2000, taxMinor: 0,
      cumulativeRefundedSubtotalMinor: 0, cumulativeRefundedTaxMinor: 0,
      occurredAt: '2026-12-01T00:00:00.000Z', verifiedAt: '2026-12-01T00:01:00.000Z' }
    await expect(acceptTestMemberContributionEvent(event)).rejects.toMatchObject({
      message: 'Shopify order is already attributed to another checkout.', status: 409,
    } satisfies Partial<MemberContributionError>)
    expect(tx.execute).toHaveBeenCalledTimes(2)
    expect(inserts).not.toHaveBeenCalled()
  })
})
