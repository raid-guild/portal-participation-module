import { AppShell } from '@/components/AppShell'

const portalOrigin = 'https://portal.raidguild.org'

export default async function PortalAuthErrorPage({ searchParams }: {
  searchParams: Promise<{ reason?: string }>
}) {
  const { reason } = await searchParams
  const needsSignIn = reason === 'login_required'
  const moduleSlug = process.env.PORTAL_MODULE_SLUG?.trim() || 'portal-participation'
  const signInUrl = new URL('/login', portalOrigin)
  signInUrl.searchParams.set('next', `/api/modules/${encodeURIComponent(moduleSlug)}/launch`)

  return (
    <AppShell>
      <main className="admin-main">
        <section className="section-card">
          <span className="eyebrow">Portal sign-in</span>
          <h1>{needsSignIn ? 'Sign in to Participation' : 'We couldn’t start your session'}</h1>
          <p>{needsSignIn
            ? 'Continue with your RaidGuild Portal account to open Participation.'
            : 'The launch link may be missing, expired, or already used. Continue with Portal to start a fresh session.'}</p>
          <a className="button button--primary" href={signInUrl.toString()}>Continue with Portal</a>
          <a className="back-link" href={`${portalOrigin}/modules`}>Browse Portal modules</a>
        </section>
      </main>
    </AppShell>
  )
}
