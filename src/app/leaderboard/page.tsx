import { redirect } from 'next/navigation'

import { AppShell } from '@/components/AppShell'
import { MemberLeaderboard } from '@/components/MemberLeaderboard'
import { getMemberContributionLeaderboard, isCanonicalLeaderboardMember, leaderboardPeriod } from '@/lib/leaderboard/service'
import { getCurrentSession } from '@/lib/portal/session'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export default async function LeaderboardPage() {
  const session = await getCurrentSession()
  if (!session) redirect('/portal/auth-error?reason=login_required')
  const now = new Date()
  const periodKey = leaderboardPeriod(now)
  const isMember = await isCanonicalLeaderboardMember(session.id)
  const rows = isMember ? await getMemberContributionLeaderboard(session.id, now) : []
  return <AppShell><MemberLeaderboard initialRows={rows} isMember={isMember} periodKey={periodKey} /></AppShell>
}
