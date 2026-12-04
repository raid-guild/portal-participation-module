import { NextResponse } from 'next/server'

import { coordinatedMembershipRefresh } from '@/lib/dao/automatic-membership'
import { MembershipRefreshError, publicMembershipRefreshError } from '@/lib/dao/membership-errors'
import { appURL } from '@/lib/http/app-url'
import { getCurrentSession } from '@/lib/portal/session'

export async function POST(request: Request) {
  const session = await getCurrentSession()
  if (!session) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
  if (!session.isAppAdmin) return NextResponse.json({ error: 'App admin role required.' }, { status: 403 })

  const origin = request.headers.get('origin')
  if (origin && origin !== appURL('/', new URL(request.url)).origin) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 })
  }

  try {
    const result = await coordinatedMembershipRefresh(`portal:${session.portalUserId}`)
    if (!result) throw new MembershipRefreshError('A DAO membership refresh is already running.')
    if (request.headers.get('accept')?.includes('text/html')) {
      return NextResponse.redirect(appURL('/admin?refresh=succeeded', new URL(request.url)), 303)
    }
    return NextResponse.json({
      ...result,
      blockNumber: result.blockNumber.toString(),
    })
  } catch (error) {
    return NextResponse.json({ error: publicMembershipRefreshError(error) }, { status: 502 })
  }
}
