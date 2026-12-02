import { NextResponse } from 'next/server'

import { hasValidRequestOrigin } from '@/lib/http/same-origin'
import { attestMemberCardSettlement, SettlementError } from '@/lib/payments/member-settlement'
import { getCurrentSession } from '@/lib/portal/session'

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getCurrentSession()
  if (!session) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
  if (!session.isAppAdmin) return NextResponse.json({ error: 'App admin role required.' }, { status: 403 })
  if (!hasValidRequestOrigin(request)) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 })
  try {
    const { id } = await context.params
    const body = await request.json()
    const record = await attestMemberCardSettlement(id, session.id, body)
    return NextResponse.json({ id: record.id, checkoutId: record.checkoutId, settledAt: record.settledAt.toISOString() }, { status: 201 })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Settlement attestation failed.' }, {
      status: error instanceof SettlementError ? error.status : 500,
    })
  }
}
