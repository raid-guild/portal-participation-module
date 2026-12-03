import { getPaymentPlan, isPaymentPlanKey } from './plans'

export const WXDAI_DISCOUNT_POLICY = 'rg-wxdai-quote:v1'
const MARKER = `${WXDAI_DISCOUNT_POLICY}:`

type Quote = { planKey: string; providerReference: string; amountMinorUnits: number; amountAtomic: string | null }
type Payment = { intentId: string | null; userId: string; planKey: string; provider: string; rail: string; chainId: number | null; amountMinorUnits: number; amountAtomic: string | null; currency: string }

export function quoteMemberWxdai(planKey: string, discounted: boolean) {
  if (!isPaymentPlanKey(planKey)) throw new Error('This payment plan is no longer available.')
  const shareCreditMinorUnits = getPaymentPlan(planKey).amount.minorUnits
  const paidMinorUnits = discounted ? shareCreditMinorUnits * 97 / 100 : shareCreditMinorUnits
  if (!Number.isSafeInteger(paidMinorUnits)) throw new Error('Invalid contribution quote.')
  return { paidMinorUnits, shareCreditMinorUnits, amountAtomic: (BigInt(paidMinorUnits) * 10n ** 16n).toString(),
    pricingPolicyVersion: discounted ? WXDAI_DISCOUNT_POLICY : null }
}

export function interpretMemberWxdaiQuote(intent: Quote) {
  if (!isPaymentPlanKey(intent.planKey)) return null
  if (intent.providerReference.startsWith('rg-wxdai-quote:') && !intent.providerReference.startsWith(MARKER)) return null
  const discounted = intent.providerReference.startsWith(MARKER)
  const quote = quoteMemberWxdai(intent.planKey, discounted)
  if (intent.amountMinorUnits !== quote.paidMinorUnits || intent.amountAtomic !== quote.amountAtomic) return null
  return quote
}

export function verifiedMemberWxdaiQuote(intent: Quote & { id: string; userId: string; provider: string; rail: string; chainId: number | null; currency: string }, payment: Payment) {
  if (payment.intentId !== intent.id || payment.userId !== intent.userId || payment.planKey !== intent.planKey ||
    payment.provider !== intent.provider || payment.rail !== intent.rail || payment.chainId !== intent.chainId ||
    payment.amountMinorUnits !== intent.amountMinorUnits || payment.amountAtomic !== intent.amountAtomic ||
    payment.currency !== intent.currency || payment.currency !== 'USD' ||
    payment.provider !== 'gnosis-wxdai-direct' || payment.rail !== 'stablecoin_direct' || payment.chainId !== 100) return null
  return interpretMemberWxdaiQuote(intent)
}
