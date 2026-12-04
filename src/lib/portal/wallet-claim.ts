export function portalWalletNeedsUpdate(existing: {
  revokedAt: Date | null
  verificationSource: string
  verifiedAt: Date | null
}, verifiedAt: Date): boolean {
  return Boolean(existing.revokedAt) || existing.verificationSource !== 'portal_launch' ||
    existing.verifiedAt?.getTime() !== verifiedAt.getTime()
}
