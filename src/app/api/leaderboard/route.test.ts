import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  session: { id: 'member-1' } as { id: string } | null,
  isMember: true,
}))
vi.mock('@/lib/portal/session', () => ({ getCurrentSession: async () => mocks.session }))
vi.mock('@/lib/leaderboard/service', () => ({
  LeaderboardError: class LeaderboardError extends Error { constructor(message: string, readonly status = 403) { super(message) } },
  leaderboardPeriod: () => '2026-12',
  getMemberContributionLeaderboard: async () => {
    if (!mocks.isMember) throw Object.assign(new Error('Verified DAO membership is required.'), { status: 403 })
    return [{ rank: 1, name: 'Ada', amountMinor: 2000 }]
  },
}))
import { GET } from './route'

describe('member-only transparent leaderboard API', () => {
  beforeEach(() => { mocks.session = { id: 'member-1' }; mocks.isMember = true })

  it('rejects an anonymous viewer', async () => {
    mocks.session = null
    const response = await GET()
    expect(response.status).toBe(401)
    expect(response.headers.get('cache-control')).toContain('no-store')
  })

  it('returns only rank, safe name, and amount', async () => {
    const response = await GET()
    const data = await response.json()
    expect(data).toEqual({ periodKey: '2026-12', rows: [{ rank: 1, name: 'Ada', amountMinor: 2000 }] })
    expect(JSON.stringify(data)).not.toMatch(/wallet|email|orderId|checkoutId|userId/i)
  })
})
