import { and, eq } from 'drizzle-orm'

import { getDatabase } from '../db/client'
import { memberContributionCheckouts, memberContributionSettlements, paymentIntents } from '../db/schema'
import { loadClearedMemberSources } from './cleared-member-sources'
import { interpretMemberWxdaiQuote } from './member-contribution-pricing'

export const MONTHLY_SHARE_CREDIT_CAP_MINOR = 20_000
export const MEMBER_SHARE_PRICE_MINOR = 250

export type ClearedSource = {
  id: string
  rail: 'wxdai' | 'shopify'
  amountMinor: number
  paidMinor?: number
  clearedAt: string
  evidence: string
  accountingPeriodKey?: string
  pilotCreditId?: string
}

export type PendingSource = { id: string; rail: 'wxdai' | 'shopify'; amountMinor: number; paidMinor?: number; status: string }

export function projectMonthlyShareCredit(periodKey: string, cleared: ClearedSource[], pending: PendingSource[]) {
  const allocation = cleared.filter((source) => Number.isSafeInteger(source.amountMinor) && source.amountMinor > 0 &&
    (source.accountingPeriodKey ?? source.clearedAt.slice(0, 7)) === periodKey && source.evidence)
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
  const [clearedByUser, allSettlements, allIntents, allCheckouts] = await Promise.all([
    loadClearedMemberSources([userId], periodKey),
    database.select().from(memberContributionSettlements).where(eq(memberContributionSettlements.userId, userId)),
    database.select().from(paymentIntents).where(and(eq(paymentIntents.userId, userId), eq(paymentIntents.periodKey, periodKey))),
    database.select().from(memberContributionCheckouts).where(and(eq(memberContributionCheckouts.userId, userId), eq(memberContributionCheckouts.environment, 'shopify_live'))),
  ])
  const settledCheckoutIds = new Set(allSettlements.map((settlement) => settlement.checkoutId))
  const pending: PendingSource[] = [
    ...allIntents.filter((intent) => ['pending', 'observed'].includes(intent.status) && (!intent.expiresAt || intent.expiresAt > new Date()))
      .map((intent) => { const quote = interpretMemberWxdaiQuote(intent); return ({ id: intent.id, rail: 'wxdai' as const,
        amountMinor: quote?.shareCreditMinorUnits ?? intent.amountMinorUnits,
        ...(quote?.pricingPolicyVersion ? { paidMinor: quote.paidMinorUnits } : {}), status: intent.status }) }),
    ...allCheckouts.filter((checkout) => !settledCheckoutIds.has(checkout.id) && ['creating', 'pending', 'captured', 'needs_review', 'disputed'].includes(checkout.status))
      .map((checkout) => ({ id: checkout.id, rail: 'shopify' as const, amountMinor: checkout.amountMinor,
        status: checkout.status === 'captured' ? 'awaiting_treasury_settlement' : checkout.status })),
  ]
  return projectMonthlyShareCredit(periodKey, clearedByUser.get(userId) ?? [], pending)
}
