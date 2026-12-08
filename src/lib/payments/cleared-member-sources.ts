import { and, eq, gte, inArray, lt } from 'drizzle-orm'

import { getDatabase } from '../db/client'
import { memberContributionCheckouts, memberContributionSettlements, paymentIntents, paymentObservations, payments } from '../db/schema'
import type { ClearedSource } from './monthly-share-credit'
import { verifiedMemberWxdaiQuote } from './member-contribution-pricing'
import { loadPilotCredits } from './pilot-credit'

// Load once for a set of members; the same evidence gates feed the private
// monthly credit and the opted-in leaderboard.
export async function loadClearedMemberSources(userIds: string[], periodKey: string): Promise<Map<string, ClearedSource[]>> {
  const result = new Map<string, ClearedSource[]>()
  if (!userIds.length) return result
  const database = getDatabase()
  const start = new Date(`${periodKey}-01T00:00:00.000Z`)
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1))
  const [paymentRows, settlements] = await Promise.all([
    database.select({ payment: payments, observation: paymentObservations, intent: paymentIntents }).from(payments)
      .innerJoin(paymentObservations, eq(payments.intentId, paymentObservations.intentId))
      .innerJoin(paymentIntents, eq(payments.intentId, paymentIntents.id))
      .where(and(inArray(payments.userId, userIds), eq(payments.status, 'confirmed'), eq(payments.rail, 'stablecoin_direct'),
        gte(paymentObservations.minedAt, start), lt(paymentObservations.minedAt, end))),
    database.select().from(memberContributionSettlements).where(and(inArray(memberContributionSettlements.userId, userIds),
      gte(memberContributionSettlements.settledAt, start), lt(memberContributionSettlements.settledAt, end))),
  ])
  const checkoutIds = settlements.map((settlement) => settlement.checkoutId)
  const liveCheckouts = checkoutIds.length
    ? await database.select().from(memberContributionCheckouts).where(and(inArray(memberContributionCheckouts.id, checkoutIds),
      eq(memberContributionCheckouts.environment, 'shopify_live')))
    : []
  const checkoutById = new Map(liveCheckouts.map((checkout) => [checkout.id, checkout]))
  const add = (userId: string, source: ClearedSource) => result.set(userId, [...(result.get(userId) ?? []), source])
  for (const { payment, observation, intent } of paymentRows) {
    if (payment.provider !== 'gnosis-wxdai-direct' || payment.chainId !== 100 || !payment.transactionHash ||
      !payment.planKey.startsWith('member_share_') || !payment.intentId) continue
    if (observation.status !== 'confirmed' || observation.chainId !== 100 || !observation.minedAt || observation.transactionHash.toLowerCase() !== payment.transactionHash.toLowerCase()) continue
    const quote = verifiedMemberWxdaiQuote(intent, payment)
    if (!quote) continue
    add(payment.userId, { id: payment.id, rail: 'wxdai', amountMinor: quote.shareCreditMinorUnits,
      ...(quote.pricingPolicyVersion ? { paidMinor: quote.paidMinorUnits } : {}),
      clearedAt: observation.minedAt.toISOString(), evidence: payment.transactionHash.toLowerCase() })
  }
  for (const settlement of settlements) {
    const checkout = checkoutById.get(settlement.checkoutId)
    if (!checkout || checkout.userId !== settlement.userId || checkout.status !== 'captured' || checkout.orderId !== settlement.orderId ||
      checkout.amountMinor !== settlement.amountMinor || checkout.cumulativeRefundedSubtotalMinor !== 0 || !settlement.captureEventSha256) continue
    add(settlement.userId, { id: settlement.id, rail: 'shopify', amountMinor: settlement.amountMinor,
      clearedAt: settlement.settledAt.toISOString(), evidence: settlement.captureEventSha256 })
  }
  const pilot = await loadPilotCredits(userIds, periodKey)
  for (const [userId, sources] of pilot) for (const source of sources) add(userId, source)
  return result
}
