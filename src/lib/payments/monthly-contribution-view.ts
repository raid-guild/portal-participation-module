import { calculateMemberShares, MAX_MEMBER_SUBSCRIPTION_USD, MIN_MEMBER_SUBSCRIPTION_USD } from '../domain/participation'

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
