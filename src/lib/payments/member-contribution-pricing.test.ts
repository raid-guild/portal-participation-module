import { describe, expect, it } from 'vitest'
import { interpretMemberWxdaiQuote, quoteMemberWxdai, verifiedMemberWxdaiQuote, WXDAI_DISCOUNT_POLICY } from './member-contribution-pricing'

const base = {
  id: 'intent', userId: 'member', provider: 'gnosis-wxdai-direct', rail: 'stablecoin_direct', chainId: 100,
  currency: 'USD',
  planKey: 'member_share_200', providerReference: `${WXDAI_DISCOUNT_POLICY}:member:member_share_200:1`,
  amountMinorUnits: 19400, amountAtomic: '194000000000000000000',
}

describe('direct wxDAI member discount', () => {
  it('quotes each selected contribution with exact 97% payable and full pre-cap credit', () => {
    for (let nominal = 20; nominal <= 200; nominal += 20) {
      const quote = quoteMemberWxdai(`member_share_${nominal}`, true)
      expect(quote).toMatchObject({ paidMinorUnits: nominal * 97, shareCreditMinorUnits: nominal * 100,
        amountAtomic: (BigInt(nominal * 97) * 10n ** 16n).toString(), pricingPolicyVersion: WXDAI_DISCOUNT_POLICY })
    }
  })

  it('retains the original full-price quote for legacy intents', () => {
    const old = { ...base, providerReference: 'wxdai_member_member_share_200_1', amountMinorUnits: 20000,
      amountAtomic: '200000000000000000000' }
    expect(interpretMemberWxdaiQuote(old)).toMatchObject({ paidMinorUnits: 20000, shareCreditMinorUnits: 20000,
      pricingPolicyVersion: null })
    expect(interpretMemberWxdaiQuote({ ...old, amountMinorUnits: 19400 })).toBeNull()
  })

  it('fails closed on unknown policies, mismatch, or malformed actual money', () => {
    expect(interpretMemberWxdaiQuote({ ...base, providerReference: 'rg-wxdai-quote:v2:member' })).toBeNull()
    expect(interpretMemberWxdaiQuote({ ...base, amountMinorUnits: 19399 })).toBeNull()
    expect(interpretMemberWxdaiQuote({ ...base, amountAtomic: '200000000000000000000' })).toBeNull()
    expect(interpretMemberWxdaiQuote({ ...base, planKey: 'member_share_100' })).toBeNull()
  })

  it('requires confirmed-payment identity and money to match its immutable intent', () => {
    const payment = { intentId: base.id, userId: base.userId, provider: base.provider, rail: base.rail,
      chainId: base.chainId, currency: 'USD', planKey: base.planKey, amountMinorUnits: base.amountMinorUnits, amountAtomic: base.amountAtomic }
    expect(verifiedMemberWxdaiQuote(base, payment)?.shareCreditMinorUnits).toBe(20000)
    expect(verifiedMemberWxdaiQuote(base, { ...payment, amountMinorUnits: 20000 })).toBeNull()
    expect(verifiedMemberWxdaiQuote(base, { ...payment, amountAtomic: '1' })).toBeNull()
    expect(verifiedMemberWxdaiQuote(base, { ...payment, userId: 'other' })).toBeNull()
    expect(verifiedMemberWxdaiQuote(base, { ...payment, intentId: 'other' })).toBeNull()
  })
})
