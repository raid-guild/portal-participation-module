'use client'

import { CreditCard, ExternalLink } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { MEMBER_CONTRIBUTION_AMOUNTS } from '@/lib/payments/member-contribution-contract'
import { StatusPill } from './StatusPill'

export type ContributionCheckout = { id: string; status: string; amountUSD: number; periodKey: string; checkoutUrl: string | null; refundedUSD: number; notice: string; environment: string }

export function MemberContributionPilot({ initial, creationEnabled, memberMethods, amountUSD, onAmountChange, paid, paymentHistory }: {
  initial: ContributionCheckout[]; creationEnabled: boolean; memberMethods: ReactNode; amountUSD: number;
  onAmountChange: (value: number) => void; paid: boolean; paymentHistory?: ReactNode
}) {
  const [items, setItems] = useState(initial)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [startedId, setStartedId] = useState<string | null>(null)
  useEffect(() => {
    if (!items.some((item) => ['creating', 'pending'].includes(item.status))) return
    const timer = setInterval(async () => {
      try {
        const response = await fetch('/api/payments/member-contributions', { cache: 'no-store' })
        if (response.ok) setItems((await response.json()).items)
      } catch { /* The server remains the source of truth. */ }
    }, 15_000)
    return () => clearInterval(timer)
  }, [items])
  async function start() {
    setBusy(true); setError('')
    try {
      const response = await fetch('/api/payments/member-contributions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ amountUSD }),
      })
      const value = await response.json()
      if (!response.ok) throw new Error(value.error ?? 'Checkout unavailable.')
      setStartedId(value.id)
      setItems((current) => [value, ...current.filter((item) => item.id !== value.id)])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Checkout unavailable.')
      try {
        const latest = await fetch('/api/payments/member-contributions', { cache: 'no-store' })
        if (latest.ok) setItems((await latest.json()).items)
      } catch { /* The held authorization remains durable server-side. */ }
    }
    finally { setBusy(false) }
  }
  const liveItems = items.filter((item) => item.environment === 'shopify_live')
  const testItems = items.filter((item) => item.environment === 'shopify_test')
  const currentInvoice = items.find((item) => item.id === startedId)
  return <>
    {memberMethods ? <section className="section-card contribution-section" id="monthly-contribution" aria-labelledby="monthly-contribution-title">
      <div className="section-heading"><div><span className="eyebrow">Optional · one-time payment</span><h2 id="monthly-contribution-title">Monthly member contribution</h2></div></div>
      <p>Choose one payment method for the month. Contributions do not renew or automatically issue RG shares.</p>
      {!paid ? <div className="control-group contribution-amount">
        <label htmlFor="member-amount">Monthly amount</label>
        <select id="member-amount" value={amountUSD} onChange={(event) => onAmountChange(Number(event.target.value))} disabled={busy}>
          {MEMBER_CONTRIBUTION_AMOUNTS.map((amount) => <option key={amount} value={amount}>${amount}</option>)}
        </select>
      </div> : null}
      <div className="contribution-methods">
        <article className="contribution-method">
          <CreditCard aria-hidden="true" size={24} />
          <h3>Card <span>· Shopify</span></h3>
          <p>Pay by card on a secure Shopify invoice. Card capture is separate from treasury settlement.</p>
          {currentInvoice?.checkoutUrl ? <a className="button button--primary" href={currentInvoice.checkoutUrl} rel="noopener noreferrer">Open {currentInvoice.environment === 'shopify_test' ? 'test ' : ''}Shopify invoice <ExternalLink aria-hidden="true" size={16} /></a>
            : creationEnabled && !paid ? <button className="button button--primary" type="button" disabled={busy || currentInvoice?.status === 'creating'} onClick={start}>{busy || currentInvoice?.status === 'creating' ? 'Preparing…' : 'Prepare card checkout'}</button>
            : <StatusPill tone="neutral">{paid ? 'Month already paid' : 'Checkout unavailable'}</StatusPill>}
          {error ? <p role="alert">{error}</p> : null}
        </article>
        {memberMethods}
      </div>
    </section> : null}
    {paymentHistory || liveItems.length > 0 ? <section className="section-card contribution-history" aria-labelledby="live-payment-history">
      <div className="section-heading"><div><span className="eyebrow">Live contributions</span><h2 id="live-payment-history">Payment history</h2></div></div>
      {paymentHistory}
      {memberMethods || liveItems.length > 0 ? <div><h3>Card · Shopify</h3><ContributionRecords items={liveItems} /></div> : null}
    </section> : null}
    {testItems.length > 0 ? <details className="section-card contribution-history">
      <summary>Shopify test activity ({testItems.length})</summary>
      <p>Test checkout records are not live payments and do not count toward your monthly contribution.</p>
      <ContributionRecords items={testItems} />
    </details> : null}
  </>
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
