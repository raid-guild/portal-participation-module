'use client'

import {
  ArrowRight,
  Clock3,
  ShieldCheck,
  Users,
} from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'

import {
  participationClassLabel,
  resolveParticipationClass,
  type BillingStatus,
} from '@/lib/domain/participation'
import {
  mockActivity,
  mockBillingStatuses,
  mockPersonas,
  type MockPersonaKey,
} from '@/lib/mock/fixtures'

import { StatusPill, type StatusTone } from './StatusPill'
import { MemberContributionPilot, type ContributionCheckout } from './MemberContributionPilot'
import type { getMonthlyMemberShareCredit } from '@/lib/payments/monthly-share-credit'

const billingCopy: Record<BillingStatus, { detail: string; label: string; tone: StatusTone }> = {
  active: { detail: 'Current month confirmed', label: 'Paid', tone: 'good' },
  past_due: { detail: 'Payment needs attention', label: 'Past due', tone: 'warning' },
  canceled: { detail: 'No automatic renewal', label: 'Canceled', tone: 'neutral' },
  not_started: { detail: 'No contribution this month', label: 'Not started', tone: 'signal' },
}
type ParticipationDashboardProps = {
  initial?: {
    amountUSD: number
    billingStatus: BillingStatus
    credentials: Parameters<typeof resolveParticipationClass>[0]
    displayName: string
    handle: string
    hasMembershipSnapshot: boolean
    membershipPending?: boolean
  }
  showPrototypeControls?: boolean
  periodKey: string
  confirmedWxdaiAmount?: number
  cardContributions?: { items: ContributionCheckout[]; creationEnabled: boolean }
  monthlyCredit?: Awaited<ReturnType<typeof getMonthlyMemberShareCredit>>
  paymentHistory?: ReactNode
  approvedMetrics?: ReactNode
  wxDaiDiscountEnabled?: boolean
  automaticMembershipRefresh?: boolean
}

export function ParticipationDashboard({ initial, showPrototypeControls = false, periodKey, confirmedWxdaiAmount, cardContributions, monthlyCredit, paymentHistory, approvedMetrics, wxDaiDiscountEnabled = false, automaticMembershipRefresh = false }: ParticipationDashboardProps) {
  const router = useRouter()
  useEffect(() => {
    if (!automaticMembershipRefresh || !initial?.membershipPending) return
    let attempts = 0
    const timer = window.setInterval(() => {
      router.refresh()
      if (++attempts >= 10) window.clearInterval(timer)
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [automaticMembershipRefresh, initial?.membershipPending, router])
  const [personaKey, setPersonaKey] = useState<MockPersonaKey>('member')
  const [billingStatus, setBillingStatus] = useState<BillingStatus>(initial?.billingStatus ?? 'active')
  // The selector prepares a new contribution; prior amounts paid may be
  // discounted or cumulative and are not necessarily valid denominations.
  const [memberAmount, setMemberAmount] = useState(initial ? 20 : 80)
  const mockPersona = mockPersonas[personaKey]
  const persona = initial
    ? {
        avatarInitials: initial.displayName.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase(),
        credentials: initial.credentials,
        handle: initial.handle,
        name: initial.displayName,
      }
    : mockPersona
  const participationClass = resolveParticipationClass(persona.credentials)
  const isMember = participationClass === 'member'
  const billing = billingCopy[billingStatus]
  const paidWxdaiAmount = confirmedWxdaiAmount ?? (billingStatus === 'active' ? initial?.amountUSD || memberAmount : undefined)

  return (
    <main>
      {showPrototypeControls ? <section className="mock-toolbar" aria-label="Mock preview controls">
        <div>
          <span className="eyebrow">Prototype controls</span>
          <p>Preview trusted identity and provider-neutral payment states.</p>
        </div>
        <div className="control-group">
          <label htmlFor="mock-persona">Persona</label>
          <select
            id="mock-persona"
            onChange={(event) => setPersonaKey(event.target.value as MockPersonaKey)}
            value={personaKey}
          >
            <option value="member">RaidGuild member</option>
            <option value="graduate">Cohort graduate</option>
            <option value="participant">Cohort participant</option>
          </select>
        </div>
        <div className="control-group">
          <label>Payment rail</label>
          <span className="control-value">wxDAI · card coming soon</span>
        </div>
        <div className="control-group">
          <label htmlFor="mock-billing">Billing</label>
          <select
            id="mock-billing"
            onChange={(event) => setBillingStatus(event.target.value as BillingStatus)}
            value={billingStatus}
          >
            {mockBillingStatuses.map((status) => (
              <option key={status} value={status}>{billingCopy[status].label}</option>
            ))}
          </select>
        </div>
      </section> : null}

      <section className="hero-section">
        <div className="hero-copy">
          <h1>Welcome back, <em>{persona.name.split(' ')[0]}.</em></h1>
          <p>
            Your standing, access, and contribution signals in one place.
          </p>
        </div>
        <div className="profile-chip">
          <span className="avatar">{persona.avatarInitials}</span>
          <span>
            <strong>{persona.name}</strong>
            <small>@{persona.handle} · Portal verified</small>
          </span>
          <ShieldCheck aria-label="Verified through Portal" size={21} />
        </div>
      </section>

      {initial?.membershipPending ? <p role="status" className="portal-notice">
        {automaticMembershipRefresh
          ? 'Checking DAO shares for your verified Gnosis wallet. This can take a few minutes after opening Participation from Portal.'
          : 'Your wallet is verified, but the latest membership snapshot has not checked it yet. Ask a Participation admin to refresh chain data.'}
      </p> : null}
      {initial && !initial.membershipPending && !initial.hasMembershipSnapshot ? <p className="portal-notice">
        To check DAO membership, verify your Gnosis wallet in Portal and launch Participation again.
      </p> : null}

      <section className="summary-grid">
        <article className="summary-card summary-card--dark">
          <div className="summary-card__main">
            <h2>{participationClassLabel[participationClass]}</h2>
            <StatusPill tone={isMember ? 'good' : 'neutral'}>{isMember ? 'Onchain verified' : 'Portal verified'}</StatusPill>
          </div>
          <p>{isMember ? 'Membership is verified from your Portal-linked wallet at the latest Gnosis snapshot.' : 'Cohort participation and graduate recognition are free. Payment is not required to keep your standing.'}</p>
        </article>

        <article className="summary-card">
          <div className="summary-card__main">
            <h2>{isMember ? 'Member contributions' : 'Free cohort access'}</h2>
            {isMember ? showPrototypeControls && <StatusPill tone={billing.tone}>{billing.label}</StatusPill> : <StatusPill tone="good">No dues</StatusPill>}
          </div>
          <p>{isMember ? 'Optional, one-time contributions by card or wxDAI. See this month’s record below.' : 'Join the cohort path and keep your Portal recognition without a payment.'}</p>
        </article>

        <article className="summary-card summary-card--highlight">
          <h2>{isMember ? 'Your contribution this month' : 'Build and share your work'}</h2>
          {isMember ? <a className="text-action" href="#monthly-contribution">
            View contribution
            <ArrowRight aria-hidden="true" size={17} />
          </a> : <p>Cohort activities are moving toward an async build challenge. Details will be shared when ready.</p>}
        </article>
      </section>

      {showPrototypeControls ? <section className="activity-section">
        <div className="section-heading">
          <div>
            <h2>Your recent activity</h2>
          </div>
          <span className="source-note">Prototype activity data</span>
        </div>
        <div className="metric-grid">
          {mockActivity.map((metric) => (
            <article className="metric-card" key={metric.label}>
              <strong>{metric.value}</strong>
              <span>{metric.label}</span>
              <small>{metric.detail}</small>
            </article>
          ))}
          <article className="metric-card metric-card--signal">
            <Users aria-hidden="true" size={24} />
            <span>Community pulse</span>
            <small>42 people active this month</small>
          </article>
        </div>
      </section> : (
        <section className="activity-section">
          <div className="section-heading"><h2>Your recent activity</h2></div>
          <div className="empty-state"><Clock3 aria-hidden="true" size={30} /><h3>Activity connections are next.</h3><p>Your billing and membership evidence are live. Portal and Discord activity metrics will appear here after their read-only connectors are enabled.</p></div>
        </section>
      )}

      <MemberContributionPilot
        initial={cardContributions?.items ?? []}
        initialCredit={monthlyCredit}
        creationEnabled={cardContributions?.creationEnabled ?? false}
        isMember={isMember}
        periodKey={periodKey}
        confirmedWxdaiAmount={paidWxdaiAmount}
        showPrototypeControls={showPrototypeControls}
        amountUSD={memberAmount}
        onAmountChange={setMemberAmount}
        paymentHistory={paymentHistory}
        wxDaiDiscountEnabled={wxDaiDiscountEnabled}
      />
      {isMember && !showPrototypeControls ? <p className="leaderboard-link"><a className="text-action" href="/leaderboard">View member contributions <ArrowRight aria-hidden="true" size={17} /></a></p> : null}
      {approvedMetrics}
    </main>
  )
}
