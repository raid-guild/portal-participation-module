import { calculateMemberShares, MAX_MEMBER_SUBSCRIPTION_USD, MEMBER_SUBSCRIPTION_SHARE_PRICE_USD, MIN_MEMBER_SUBSCRIPTION_USD } from '../domain/participation'
import type { PendingSource } from './monthly-share-credit'

type CardActivity = { environment: string; periodKey: string; status: string }

export function contributionForPeriod<T extends CardActivity>(items: T[], periodKey: string) {
  const live = items.filter((item) => item.environment === 'shopify_live')
  return live.find((item) => item.periodKey === periodKey)
    ?? live.find((item) => item.periodKey < periodKey && ['creating', 'pending', 'needs_review', 'disputed'].includes(item.status))
}

export function proposedShareEstimate(amount: number) {
  return Number.isFinite(amount) && amount >= MIN_MEMBER_SUBSCRIPTION_USD && amount <= MAX_MEMBER_SUBSCRIPTION_USD
    ? calculateMemberShares(amount)
    : null
}

export function monthlyContributionPreview(eligibleMinor: number, pending: readonly PendingSource[], selectedMinor: number) {
  const capMinor = MAX_MEMBER_SUBSCRIPTION_USD * 100
  const confirmedMinor = Math.max(0, Math.min(eligibleMinor, capMinor))
  // Only an already-captured card payment is projected. An unpaid invoice,
  // transfer intent, or disputed payment is not money received.
  const awaitingSettlementMinor = pending.reduce((total, item) => (
    item.rail === 'shopify' && item.status === 'awaiting_treasury_settlement' ? total + item.amountMinor : total
  ), 0)
  const remainingMinor = Math.max(0, capMinor - confirmedMinor - awaitingSettlementMinor)
  const sharePriceMinor = MEMBER_SUBSCRIPTION_SHARE_PRICE_USD * 100
  return {
    capMinor,
    confirmedMinor,
    awaitingSettlementMinor,
    remainingMinor,
    confirmedShares: confirmedMinor / sharePriceMinor,
    projectedShares: (capMinor - remainingMinor) / sharePriceMinor,
    additionalShares: Math.min(selectedMinor, remainingMinor) / sharePriceMinor,
  }
}
