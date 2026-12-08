'use client'

import { CreditCard, ExternalLink, WalletCards } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { MEMBER_SUBSCRIPTION_SHARE_PRICE_USD, STANDARD_SHARE_PRICE_USD } from '@/lib/domain/participation'
import { MEMBER_CONTRIBUTION_AMOUNTS } from '@/lib/payments/member-contribution-contract'
import type { getMonthlyMemberShareCredit } from '@/lib/payments/monthly-share-credit'
import { monthlyContributionPreview } from '@/lib/payments/monthly-contribution-view'
import { StatusPill } from './StatusPill'

export type ContributionCheckout = { id: string; status: string; amountUSD: number; periodKey: string; checkoutUrl: string | null; refundedUSD: number; notice: string; environment: string; payableHold: boolean }

export function MemberContributionPilot({ initial, initialCredit, creationEnabled, isMember, periodKey, confirmedWxdaiAmount, showPrototypeControls, amountUSD, onAmountChange, paymentHistory, wxDaiDiscountEnabled = false }: {
  initial: ContributionCheckout[]; creationEnabled: boolean; isMember: boolean; periodKey: string;
  initialCredit?: Awaited<ReturnType<typeof getMonthlyMemberShareCredit>>;
  confirmedWxdaiAmount?: number; showPrototypeControls: boolean; amountUSD: number;
  onAmountChange: (value: number) => void; paymentHistory?: ReactNode; wxDaiDiscountEnabled?: boolean
}) {
  const [items, setItems] = useState(initial)
  const [monthlyCredit, setMonthlyCredit] = useState(initialCredit)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [startedId, setStartedId] = useState<string | null>(null)
  const checkoutRequestId = useRef<string | null>(null)
  useEffect(() => {
    const timer = setInterval(async () => {
      try {
        const response = await fetch('/api/payments/member-contributions', { cache: 'no-store' })
        if (response.ok) { const value = await response.json(); setItems(value.items); setMonthlyCredit(value.monthlyCredit) }
      } catch { /* The server remains the source of truth. */ }
    }, 15_000)
    return () => clearInterval(timer)
  }, [])
  async function start() {
    setBusy(true); setError('')
    checkoutRequestId.current ??= crypto.randomUUID()
    try {
      const response = await fetch('/api/payments/member-contributions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ amountUSD, requestId: checkoutRequestId.current }),
      })
      const value = await response.json()
      if (!response.ok) throw new Error(value.error ?? 'Checkout unavailable.')
      setStartedId(value.id)
      setItems((current) => [value, ...current.filter((item) => item.id !== value.id)])
      checkoutRequestId.current = null
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Checkout unavailable.')
      try {
        const latest = await fetch('/api/payments/member-contributions', { cache: 'no-store' })
        if (latest.ok) { const value = await latest.json(); setItems(value.items); setMonthlyCredit(value.monthlyCredit) }
      } catch { /* The held authorization remains durable server-side. */ }
    }
    finally { setBusy(false) }
  }
  const liveItems = items.filter((item) => item.environment === 'shopify_live')
  const testItems = items.filter((item) => item.environment === 'shopify_test')
  const openInvoice = liveItems.find((item) => item.payableHold)
  const startedInvoice = openInvoice ?? items.find((item) => item.id === startedId)
  const preview = monthlyContributionPreview(monthlyCredit?.eligibleMinor ?? (confirmedWxdaiAmount ?? 0) * 100, monthlyCredit?.pending ?? [], amountUSD * 100)
  const hasCapturedCard = preview.awaitingSettlementMinor > 0
  const wxdaiHref = showPrototypeControls
    ? `/payments/mock/stablecoin?amount=${amountUSD}&member=true`
    : `/payments/wxdai?amount=${amountUSD}`
  return <>
    {isMember ? <section className="section-card contribution-section" id="monthly-contribution" aria-labelledby="monthly-contribution-title">
      <div className="section-heading"><h2 id="monthly-contribution-title">Monthly member contribution</h2></div>
      <p className="source-note">{periodKey} · Optional one-time payment</p>
      <div className="monthly-credit" aria-live="polite">
        <h3>{usd(preview.remainingMinor)} {hasCapturedCard ? 'projected remaining' : 'remaining'} under the $200 share cap</h3>
        <p><strong>{usd(preview.confirmedMinor)} pre-discount credit cleared toward share review</strong>{hasCapturedCard ? <> · <strong>{usd(preview.awaitingSettlementMinor)} paid by card, awaiting settlement</strong></> : null}</p>
        {monthlyCredit?.sources.some((source) => source.pilotCreditId) ? <p className="fine-print">Includes a prior-month pilot wxDAI receipt credited to this month’s $200 share cap. It is not a second payment this month.</p> : null}
        <progress max={preview.capMinor} value={preview.confirmedMinor} aria-label="Cleared contributions toward the monthly share cap" />
        {hasCapturedCard ? <p className="fine-print">Projected remaining assumes captured card payments settle this month. If settlement lands later, they count in that later month.</p> : null}
        {monthlyCredit?.excessMinor ? <p>{usd(monthlyCredit.excessMinor)} cleared above the share cap.</p> : null}
        {monthlyCredit?.pending.length ? <div><h4>Pending payments</h4><ul>{monthlyCredit.pending.map((source) => <li key={`${source.rail}:${source.id}`}>{source.paidMinor !== undefined ? `${usd(source.paidMinor)} wxDAI quoted · ${usd(source.amountMinor)} pre-discount credit` : `${usd(source.amountMinor)} · ${source.rail === 'shopify' ? 'Card' : 'wxDAI'}`} · {source.status.replaceAll('_', ' ')}</li>)}</ul></div> : null}
      </div>
      <p>You can contribute more than once this month. Only the first $200 of pre-discount contribution credit is proposed for shares; card payments count in the UTC month treasury settlement is attested. Contributions do not renew.</p>
      <div className="control-group contribution-amount">
        <label htmlFor="member-amount">Contribution amount</label>
        <select id="member-amount" value={amountUSD} onChange={(event) => { checkoutRequestId.current = null; onAmountChange(Number(event.target.value)) }} disabled={busy}>
          {MEMBER_CONTRIBUTION_AMOUNTS.map((amount) => <option key={amount} value={amount}>${amount}</option>)}
        </select>
      </div>
      <div className="contribution-estimate" aria-live="polite">
        <h3>{hasCapturedCard ? preview.projectedShares : preview.confirmedShares} RG {hasCapturedCard ? 'projected for review' : 'estimated from cleared payments'}</h3>
        {hasCapturedCard ? <p>{preview.confirmedShares} RG based on payments already cleared.</p> : null}
        <p>{preview.additionalShares > 0 ? `A further $${amountUSD} could add up to ${preview.additionalShares} RG at the proposed $${MEMBER_SUBSCRIPTION_SHARE_PRICE_USD.toFixed(2)} rate.` : 'Further payments will not increase this month’s estimate if the projected cap is reached.'} Standard price is ${STANDARD_SHARE_PRICE_USD.toFixed(2)}. Actual shares require separate DAO review and approval.</p>
      </div>
      <div className="contribution-methods">
        <article className="contribution-method">
          <CreditCard aria-hidden="true" size={24} />
          <h3>Card <span>· Shopify</span></h3>
          <p>Pay by card on a secure Shopify invoice. Card capture is separate from treasury settlement.</p>
          {startedInvoice?.checkoutUrl ? <a className="button button--primary" href={startedInvoice.checkoutUrl} rel="noopener noreferrer">Open Shopify invoice <ExternalLink aria-hidden="true" size={16} /></a>
            : creationEnabled ? <button className="button button--primary" type="button" disabled={busy || Boolean(openInvoice)} onClick={start}>{busy || openInvoice?.status === 'creating' ? 'Preparing…' : openInvoice ? 'Invoice needs review' : 'Prepare card checkout'}</button>
            : <StatusPill tone="neutral">Checkout unavailable</StatusPill>}
        </article>
        <article className="contribution-method">
          <WalletCards aria-hidden="true" size={24} />
          <h3>wxDAI <span>· Gnosis</span></h3>
          <p>Send wxDAI directly to the RaidGuild Safe. {wxDaiDiscountEnabled ? `New quotes: pay ${(amountUSD * 0.97).toFixed(2)} wxDAI for $${amountUSD} before the $200 share cap (3% off). Existing quotes keep their original price.` : 'The exact amount is fixed when you prepare a transfer.'}</p>
          <Link className="button button--outline" href={wxdaiHref}>{showPrototypeControls ? 'Preview transfer' : 'Pay with wxDAI'} <ExternalLink aria-hidden="true" size={16} /></Link>
        </article>
      </div>
      {error ? <p role="alert">{error}</p> : null}
    </section> : null}
    {paymentHistory || liveItems.length > 0 ? <section className="section-card contribution-history" aria-labelledby="live-payment-history">
      <div className="section-heading"><h2 id="live-payment-history">Payment history</h2></div>
      {paymentHistory}
      {isMember || liveItems.length > 0 ? <div><h3>Card · Shopify</h3><ContributionRecords items={liveItems} /></div> : null}
    </section> : null}
    {testItems.length > 0 ? <details className="section-card contribution-history">
      <summary>Shopify test activity ({testItems.length})</summary>
      <p>Test checkout records are not live payments and do not count toward your monthly contribution.</p>
      <ContributionRecords items={testItems} />
    </details> : null}
  </>
}

function usd(minor: number) {
  return `$${(minor / 100).toFixed(2)}`
}

function ContributionRecords({ items }: { items: ContributionCheckout[] }) {
  return items.length ? <ul className="contribution-records">{items.map((item) => <li key={item.id}>
    <div><strong>{item.periodKey} · ${item.amountUSD}</strong>{' '}
      <StatusPill tone={item.status === 'captured' ? 'good' : item.status === 'needs_review' || item.status === 'disputed' ? 'warning' : 'neutral'}>{item.status.replaceAll('_', ' ')}</StatusPill></div>
    {item.status === 'creating' ? <p role="status">Preparing the invoice. This page will update automatically.</p> : null}
    {item.status === 'needs_review' ? <p>Do not retry this invoice. Contact an admin with reference <span className="contribution-reference">{item.id}</span>.</p> : null}
    {item.checkoutUrl ? <a className="button button--outline" href={item.checkoutUrl} rel="noopener noreferrer">Open Shopify invoice <ExternalLink aria-hidden="true" size={16} /></a> : null}
    {item.environment === 'shopify_live' && item.status === 'captured' ? <p className="fine-print">Captured, not treasury-settled. No shares issued.</p> : null}
    {item.refundedUSD ? <p>Refunded: ${item.refundedUSD}.</p> : null}
  </li>)}</ul> : <p>No card attempts or receipts yet.</p>
}
