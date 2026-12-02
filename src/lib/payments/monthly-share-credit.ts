import { and, eq, inArray } from 'drizzle-orm'

import { getDatabase } from '../db/client'
import { memberContributionCheckouts, memberContributionSettlements, paymentIntents, paymentObservations, payments } from '../db/schema'

export const MONTHLY_SHARE_CREDIT_CAP_MINOR = 20_000
export const MEMBER_SHARE_PRICE_MINOR = 250

export type ClearedSource = {
  id: string
  rail: 'wxdai' | 'shopify'
  amountMinor: number
  clearedAt: string
  evidence: string
}

export type PendingSource = { id: string; rail: 'wxdai' | 'shopify'; amountMinor: number; status: string }

export function projectMonthlyShareCredit(periodKey: string, cleared: ClearedSource[], pending: PendingSource[]) {
  const allocation = cleared.filter((source) => Number.isSafeInteger(source.amountMinor) && source.amountMinor > 0 &&
    source.clearedAt.slice(0, 7) === periodKey && source.evidence)
    .sort((a, b) => a.clearedAt.localeCompare(b.clearedAt) || a.rail.localeCompare(b.rail) || a.id.localeCompare(b.id))
  let remaining = MONTHLY_SHARE_CREDIT_CAP_MINOR
  const sources = allocation.map((source) => {
    const eligibleMinor = Math.min(remaining, source.amountMinor)
    remaining -= eligibleMinor
    return { ...source, eligibleMinor, excessMinor: source.amountMinor - eligibleMinor }
  })
  const clearedMinor = sources.reduce((sum, source) => sum + source.amountMinor, 0)
  const eligibleMinor = MONTHLY_SHARE_CREDIT_CAP_MINOR - remaining
  return {
    periodKey, clearedMinor, eligibleMinor, excessMinor: clearedMinor - eligibleMinor,
    remainingMinor: remaining, proposedShares: eligibleMinor / MEMBER_SHARE_PRICE_MINOR,
    sources,
    pending: pending.filter((source) => Number.isSafeInteger(source.amountMinor) && source.amountMinor > 0),
  }
}

export async function getMonthlyMemberShareCredit(userId: string, periodKey: string) {
  const database = getDatabase()
  const [allPayments, allSettlements, allIntents, allCheckouts] = await Promise.all([
    database.select().from(payments).where(and(eq(payments.userId, userId), eq(payments.rail, 'stablecoin_direct'))),
    database.select().from(memberContributionSettlements).where(eq(memberContributionSettlements.userId, userId)),
    database.select().from(paymentIntents).where(and(eq(paymentIntents.userId, userId), eq(paymentIntents.periodKey, periodKey))),
    database.select().from(memberContributionCheckouts).where(and(eq(memberContributionCheckouts.userId, userId), eq(memberContributionCheckouts.environment, 'shopify_live'))),
  ])
  const intentIds = allPayments.map((payment) => payment.intentId).filter((id): id is string => Boolean(id))
  const [observations, checkoutRows] = await Promise.all([
    intentIds.length ? database.select().from(paymentObservations).where(inArray(paymentObservations.intentId, intentIds)) : Promise.resolve([]),
    Promise.resolve(allCheckouts),
  ])
  const observationsByIntent = new Map(observations.map((observation) => [observation.intentId, observation]))
  const checkoutById = new Map(checkoutRows.map((checkout) => [checkout.id, checkout]))
  const cleared: ClearedSource[] = []
  for (const payment of allPayments) {
    if (payment.status !== 'confirmed' || payment.provider !== 'gnosis-wxdai-direct' || payment.chainId !== 100 || !payment.transactionHash ||
      !payment.planKey.startsWith('member_share_') || !payment.intentId) continue
    const observation = observationsByIntent.get(payment.intentId)
    if (observation?.status !== 'confirmed' || !observation.minedAt || observation.transactionHash.toLowerCase() !== payment.transactionHash.toLowerCase()) continue
    cleared.push({ id: payment.id, rail: 'wxdai', amountMinor: payment.amountMinorUnits,
      clearedAt: observation.minedAt.toISOString(), evidence: payment.transactionHash.toLowerCase() })
  }
  for (const settlement of allSettlements) {
    const checkout = checkoutById.get(settlement.checkoutId)
    if (!checkout || checkout.status !== 'captured' || checkout.environment !== 'shopify_live' || checkout.orderId !== settlement.orderId ||
      checkout.amountMinor !== settlement.amountMinor || checkout.cumulativeRefundedSubtotalMinor !== 0 || !settlement.captureEventSha256) continue
    cleared.push({ id: settlement.id, rail: 'shopify', amountMinor: settlement.amountMinor,
      clearedAt: settlement.settledAt.toISOString(), evidence: settlement.captureEventSha256 })
  }
  const settledCheckoutIds = new Set(allSettlements.map((settlement) => settlement.checkoutId))
  const pending: PendingSource[] = [
    ...allIntents.filter((intent) => ['pending', 'observed'].includes(intent.status) && (!intent.expiresAt || intent.expiresAt > new Date()))
      .map((intent) => ({ id: intent.id, rail: 'wxdai' as const, amountMinor: intent.amountMinorUnits, status: intent.status })),
    ...allCheckouts.filter((checkout) => !settledCheckoutIds.has(checkout.id) && ['creating', 'pending', 'captured', 'needs_review', 'disputed'].includes(checkout.status))
      .map((checkout) => ({ id: checkout.id, rail: 'shopify' as const, amountMinor: checkout.amountMinor,
        status: checkout.status === 'captured' ? 'awaiting_treasury_settlement' : checkout.status })),
  ]
  return projectMonthlyShareCredit(periodKey, cleared, pending)
}
