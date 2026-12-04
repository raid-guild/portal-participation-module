import { AppShell } from '@/components/AppShell'
import { ParticipationDashboard } from '@/components/ParticipationDashboard'
import { PaymentHistory } from '@/components/PaymentHistory'
import { ApprovedParticipationMetrics } from '@/components/ApprovedParticipationMetrics'
import { getParticipantDashboardState } from '@/lib/dashboard/service'
import { getCurrentSession } from '@/lib/portal/session'
import { getPaymentHistory } from '@/lib/payments/history'
import { getApprovedParticipationMetrics } from '@/lib/metrics/approval'
import { currentPeriodKey } from '@/lib/admin/report'
import { getTestMemberContributions, memberContributionEnabled } from '@/lib/payments/member-contribution-service'
import { getMonthlyMemberShareCredit } from '@/lib/payments/monthly-share-credit'
import { redirect } from 'next/navigation'

export default async function HomePage() {
  const isPrototype = process.env.NEXT_PUBLIC_APP_MODE === 'mock'
  const session = await getCurrentSession()
  if (!isPrototype && !session) redirect('/portal/auth-error?reason=login_required')
  const dashboard = session
    ? await getParticipantDashboardState(session.id, session.credentials)
    : null
  const paymentHistory = session ? await getPaymentHistory(session.id) : []
  const approvedMetrics = session ? await getApprovedParticipationMetrics(session.id) : null
  const contributionPilot = session ? await getTestMemberContributions(session.id) : null
  const periodKey = currentPeriodKey()
  const monthlyCredit = session ? await getMonthlyMemberShareCredit(session.id, periodKey) : null
  const confirmedTransfers = paymentHistory.filter((item) => item.periodKey === periodKey && item.status === 'confirmed')

  return (
    <AppShell>
      <ParticipationDashboard
        initial={session && dashboard ? {
          amountUSD: dashboard.amountUSD,
          billingStatus: dashboard.billingStatus,
          credentials: dashboard.credentials,
          displayName: session.displayName ?? session.email ?? 'Raider',
          handle: session.portalUserId,
          hasMembershipSnapshot: dashboard.hasMembershipSnapshot,
          membershipPending: dashboard.membershipPending,
        } : undefined}
        showPrototypeControls={isPrototype}
        periodKey={periodKey}
        confirmedWxdaiAmount={confirmedTransfers.length ? confirmedTransfers.reduce((total, item) => total + item.amountMinorUnits, 0) / 100 : undefined}
        cardContributions={contributionPilot ? { items: contributionPilot, creationEnabled: memberContributionEnabled() } : undefined}
        monthlyCredit={monthlyCredit ?? undefined}
        paymentHistory={session ? <PaymentHistory items={paymentHistory} /> : null}
        approvedMetrics={session ? <ApprovedParticipationMetrics metrics={approvedMetrics} /> : null}
        wxDaiDiscountEnabled={process.env.WXDAI_MEMBER_DISCOUNT_ENABLED === 'true'}
        automaticMembershipRefresh={process.env.MEMBERSHIP_AUTO_REFRESH_ENABLED === 'true'}
      />
    </AppShell>
  )
}
