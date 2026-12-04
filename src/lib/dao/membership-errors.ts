/** Only application-authored diagnostics may be exposed across the refresh boundary. */
export class MembershipRefreshError extends Error {}

export function publicMembershipRefreshError(error: unknown) {
  return error instanceof MembershipRefreshError
    ? error.message
    : 'DAO membership refresh failed. Check database and Gnosis RPC availability.'
}
