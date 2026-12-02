import { NextResponse } from 'next/server'

import { hasValidRequestOrigin } from '@/lib/http/same-origin'
import { beginTestMemberContribution, getTestMemberContributions, MemberContributionError } from '@/lib/payments/member-contribution-service'
import { getMonthlyMemberShareCredit } from '@/lib/payments/monthly-share-credit'
import { currentPeriodKey } from '@/lib/admin/report'
import { getCurrentSession } from '@/lib/portal/session'

export async function GET() {
  const session = await getCurrentSession()
  if (!session) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
  try { const [items, monthlyCredit] = await Promise.all([getTestMemberContributions(session.id), getMonthlyMemberShareCredit(session.id, currentPeriodKey())])
    return NextResponse.json({ items, monthlyCredit }, { headers: { 'Cache-Control': 'no-store' } }) }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Unavailable.' }, { status: error instanceof MemberContributionError ? error.status : 500 }) }
}

export async function POST(request: Request) {
  const session = await getCurrentSession()
  if (!session) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
  if (!hasValidRequestOrigin(request)) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 })
  let body: { amountUSD?: unknown; requestId?: unknown }
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Valid JSON required.' }, { status: 400 }) }
  try {
    const checkout = await beginTestMemberContribution(session.id, body.amountUSD, body.requestId)
    return NextResponse.json(checkout, { status: checkout.status === 'creating' ? 202 : 201, headers: { 'Cache-Control': 'no-store' } })
  }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Checkout unavailable.' }, { status: error instanceof MemberContributionError ? error.status : 500 }) }
}
