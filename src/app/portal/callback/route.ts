import { NextResponse } from 'next/server'

import { appURL } from '@/lib/http/app-url'
import {
  PortalAuthConfigurationError,
  verifyPortalLaunchToken,
} from '@/lib/portal/launch-token'
import { consumePortalLaunch } from '@/lib/portal/session'
import { SESSION_COOKIE_NAME } from '@/lib/portal/session-token'

export const runtime = 'nodejs'

export async function GET(request: Request) {
  const requestURL = new URL(request.url)
  const token = requestURL.searchParams.get('token')

  if (!token) return authError(requestURL, 'missing_token')

  try {
    const claims = await verifyPortalLaunchToken(token)
    const session = await consumePortalLaunch(claims)
    // The session cookie is host-only, so a callback must finish on the
    // origin that received it, including during a callback domain change.
    const response = new NextResponse(null, { status: 303, headers: { Location: '/?auth=portal' } })

    response.cookies.set(SESSION_COOKIE_NAME, session.token, {
      expires: session.expiresAt,
      httpOnly: true,
      path: '/',
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
    })
    response.headers.set('Cache-Control', 'no-store')
    response.headers.set('Referrer-Policy', 'no-referrer')
    return response
  } catch (error: unknown) {
    if (error instanceof PortalAuthConfigurationError) {
      return NextResponse.json(
        { error: 'portal_auth_not_configured' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } },
      )
    }

    // Never log the raw launch token, database query, or claim values.
    console.error('Portal launch rejected.', {
      code:
        error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
          ? error.code
          : undefined,
      name: error instanceof Error ? error.name : 'UnknownError',
    })

    return authError(requestURL, isUniqueViolation(error) ? 'token_replayed' : 'invalid_token')
  }
}

function authError(requestURL: URL, reason: string) {
  const destination = appURL('/portal/auth-error', requestURL)
  destination.searchParams.set('reason', reason)
  return NextResponse.redirect(destination, 303)
}

function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  if ('code' in error && error.code === '23505') return true
  return 'cause' in error && isUniqueViolation(error.cause)
}
