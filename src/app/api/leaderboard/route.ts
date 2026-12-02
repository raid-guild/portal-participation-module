import { NextResponse } from 'next/server'
import { getMemberContributionLeaderboard, LeaderboardError, leaderboardPeriod } from '@/lib/leaderboard/service'
import { getCurrentSession } from '@/lib/portal/session'

const privateHeaders = { 'Cache-Control': 'private, no-store, max-age=0' }
export async function GET() {
  const session = await getCurrentSession()
  if (!session) return NextResponse.json({ error: 'Authentication required.' }, { status: 401, headers: privateHeaders })
  try {
    const now = new Date()
    return NextResponse.json({ periodKey: leaderboardPeriod(now), rows: await getMemberContributionLeaderboard(session.id, now) }, { headers: privateHeaders })
  } catch (error) {
    return NextResponse.json({ error: error instanceof LeaderboardError ? error.message : 'Leaderboard unavailable.' },
      { status: error instanceof LeaderboardError ? error.status : 500, headers: privateHeaders })
  }
}
