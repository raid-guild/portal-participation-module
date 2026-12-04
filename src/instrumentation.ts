export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NEXT_PHASE === 'phase-production-build' ||
    process.env.NODE_ENV !== 'production' ||
    process.env.MEMBERSHIP_AUTO_REFRESH_ENABLED !== 'true') return
  const { startAutomaticMembershipWorker } = await import('./lib/dao/automatic-membership')
  startAutomaticMembershipWorker()
}
