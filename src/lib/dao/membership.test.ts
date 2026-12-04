import { describe, expect, it } from 'vitest'
import { parseUnits } from 'viem'

import { getMembershipConfig, isCanonicalMember, walletSnapshotIsCurrent } from './membership'

describe('canonical DAO membership', () => {
  const threshold = parseUnits('100', 18)

  it('accepts exactly 100 RG shares', () => {
    expect(isCanonicalMember(threshold, threshold)).toBe(true)
  })

  it('rejects balances below 100 RG shares', () => {
    expect(isCanonicalMember(threshold - 1n, threshold)).toBe(false)
    expect(isCanonicalMember(parseUnits('99', 18), parseUnits('50', 18))).toBe(false)
  })

  it('never permits a lower configured member threshold', () => {
    const prior = process.env.RG_MEMBERSHIP_THRESHOLD
    process.env.RG_MEMBERSHIP_THRESHOLD = '99'
    try {
      expect(() => getMembershipConfig()).toThrow(/below 100 RG/)
    } finally {
      if (prior === undefined) delete process.env.RG_MEMBERSHIP_THRESHOLD
      else process.env.RG_MEMBERSHIP_THRESHOLD = prior
    }
  })

  it('gates changed wallet snapshots only after the automatic worker is enabled', () => {
    const prior = process.env.MEMBERSHIP_AUTO_REFRESH_ENABLED
    const updated = new Date('2026-12-04T00:01:00.000Z')
    const snapshot = new Date('2026-12-04T00:00:00.000Z')
    try {
      process.env.MEMBERSHIP_AUTO_REFRESH_ENABLED = 'false'
      expect(walletSnapshotIsCurrent(updated, snapshot)).toBe(true)
      process.env.MEMBERSHIP_AUTO_REFRESH_ENABLED = 'true'
      expect(walletSnapshotIsCurrent(updated, snapshot)).toBe(false)
      expect(walletSnapshotIsCurrent(snapshot, snapshot)).toBe(true)
    } finally {
      if (prior === undefined) delete process.env.MEMBERSHIP_AUTO_REFRESH_ENABLED
      else process.env.MEMBERSHIP_AUTO_REFRESH_ENABLED = prior
    }
  })
})
