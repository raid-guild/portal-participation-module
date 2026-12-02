import { NextResponse } from 'next/server'

import { hasValidRequestOrigin } from '@/lib/http/same-origin'
import { getMemberContributionLeaderboard, getOwnLeaderboardOptIn, LeaderboardError, optIntoLeaderboard, optOutOfLeaderboard } from '@/lib/leaderboard/service'
import { getCurrentSession } from '@/lib/portal/session'
import { leaderboardPeriod } from '@/lib/leaderboard/service'
import { getMonthlyMemberShareCredit } from '@/lib/payments/monthly-share-credit'

const privateHeaders = { 'Cache-Control': 'private, no-store, max-age=0' }
const failure = (error: unknown) => NextResponse.json({ error: error instanceof LeaderboardError ? error.message : 'Leaderboard unavailable.' },
  { status: error instanceof LeaderboardError ? error.status : 500, headers: privateHeaders })

export async function GET() {
  const session = await getCurrentSession()
  if (!session) return NextResponse.json({ error: 'Authentication required.' }, { status: 401, headers: privateHeaders })
  try {
    const now = new Date()
    const periodKey = leaderboardPeriod(now)
    const [rows, optIn, credit] = await Promise.all([getMemberContributionLeaderboard(session.id, now), getOwnLeaderboardOptIn(session.id, periodKey), getMonthlyMemberShareCredit(session.id, periodKey)])
    return NextResponse.json({ periodKey, rows, optIn, ownAmountMinor: credit.eligibleMinor }, { headers: privateHeaders })
  } catch (error) { return failure(error) }
}

export async function POST(request: Request) {
  const session = await getCurrentSession()
  if (!session) return NextResponse.json({ error: 'Authentication required.' }, { status: 401, headers: privateHeaders })
  if (!request.headers.get('origin') || !hasValidRequestOrigin(request)) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403, headers: privateHeaders })
  let body: unknown
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Valid JSON required.' }, { status: 400, headers: privateHeaders }) }
  try {
    const now = new Date()
    await optIntoLeaderboard(session.id,
      typeof body === 'object' && body !== null && 'name' in body ? body.name : undefined,
      typeof body === 'object' && body !== null && 'periodKey' in body ? body.periodKey : undefined,
      now)
    return NextResponse.json({ optedIn: true }, { headers: privateHeaders })
  } catch (error) { return failure(error) }
}

export async function DELETE(request: Request) {
  const session = await getCurrentSession()
  if (!session) return NextResponse.json({ error: 'Authentication required.' }, { status: 401, headers: privateHeaders })
  if (!request.headers.get('origin') || !hasValidRequestOrigin(request)) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403, headers: privateHeaders })
  let body: unknown
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Valid JSON required.' }, { status: 400, headers: privateHeaders }) }
  try {
    // Deliberately no membership check: the owner must be able to revoke consent after losing eligibility.
    await optOutOfLeaderboard(session.id,
      typeof body === 'object' && body !== null && 'periodKey' in body ? body.periodKey : undefined,
      new Date())
    return NextResponse.json({ optedIn: false }, { headers: privateHeaders })
  } catch (error) { return failure(error) }
}
