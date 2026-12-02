import { redirect } from 'next/navigation'

import { AppShell } from '@/components/AppShell'
import { MemberLeaderboard } from '@/components/MemberLeaderboard'
import { getMemberContributionLeaderboard, getOwnLeaderboardOptIn, isCanonicalLeaderboardMember, leaderboardPeriod } from '@/lib/leaderboard/service'
import { getCurrentSession } from '@/lib/portal/session'
import { getMonthlyMemberShareCredit } from '@/lib/payments/monthly-share-credit'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export default async function LeaderboardPage() {
  const session = await getCurrentSession()
  if (!session) redirect('/portal/auth-error?reason=login_required')
  const now = new Date()
  const periodKey = leaderboardPeriod(now)
  const [isMember, optIn] = await Promise.all([isCanonicalLeaderboardMember(session.id), getOwnLeaderboardOptIn(session.id, periodKey)])
  const rows = isMember ? await getMemberContributionLeaderboard(session.id, now) : []
  const ownAmountMinor = isMember ? (await getMonthlyMemberShareCredit(session.id, periodKey)).eligibleMinor : 0
  return <AppShell><MemberLeaderboard initialRows={rows} initialOptIn={optIn} initialOwnAmountMinor={ownAmountMinor} isMember={isMember} periodKey={periodKey} /></AppShell>
}
