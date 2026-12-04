import { describe, expect, it } from 'vitest'

import { portalWalletNeedsUpdate } from './wallet-claim'

describe('Portal wallet handoff', () => {
  const verifiedAt = new Date('2026-12-01T10:00:00.000Z')

  it('does not rewrite an unchanged verified claim on every launch', () => {
    expect(portalWalletNeedsUpdate({ revokedAt: null, verificationSource: 'portal_launch', verifiedAt },
      new Date(verifiedAt))).toBe(false)
  })

  it('rechecks restored and changed claims', () => {
    expect(portalWalletNeedsUpdate({ revokedAt: new Date(), verificationSource: 'portal_launch', verifiedAt },
      verifiedAt)).toBe(true)
    expect(portalWalletNeedsUpdate({ revokedAt: null, verificationSource: 'portal_launch', verifiedAt },
      new Date(verifiedAt.getTime() + 1))).toBe(true)
    expect(portalWalletNeedsUpdate({ revokedAt: null, verificationSource: 'legacy', verifiedAt },
      verifiedAt)).toBe(true)
  })
})
