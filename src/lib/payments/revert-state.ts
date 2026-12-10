// Only the reconciler may write this after validating an exact, canonical,
// sufficiently confirmed failed transfer. Older generic failures are not trusted.
export const VERIFIED_REVERT_REASON = 'WXDAI_TRANSFER_REVERTED_FINAL'
