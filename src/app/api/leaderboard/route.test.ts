import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  session: { id: 'member-1' } as { id: string } | null,
  rows: [{ rank: 1, name: 'Ada', amountMinor: 2000 }],
  optIn: { displayName: 'Ada' } as { displayName: string } | null,
  isMember: true,
  deleted: false,
  optedInArgs: [] as unknown[],
  optedOutArgs: [] as unknown[],
}))

vi.mock('@/lib/portal/session', () => ({ getCurrentSession: async () => mocks.session }))
vi.mock('@/lib/http/same-origin', () => ({ hasValidRequestOrigin: (request: Request) => request.headers.get('origin') === 'https://participation.example' }))
vi.mock('@/lib/payments/monthly-share-credit', () => ({ getMonthlyMemberShareCredit: async () => ({ eligibleMinor: 2000 }) }))
vi.mock('@/lib/leaderboard/service', () => ({
  LeaderboardError: class LeaderboardError extends Error { constructor(message: string, readonly status = 403) { super(message) } },
  leaderboardPeriod: () => '2026-12',
  getOwnLeaderboardOptIn: async () => mocks.optIn,
  isCanonicalLeaderboardMember: async () => mocks.isMember,
  getMemberContributionLeaderboard: async () => {
    if (!mocks.isMember) throw new Error('not member')
    return mocks.rows
  },
  optIntoLeaderboard: async (...args: unknown[]) => { mocks.optedInArgs = args; if (!mocks.isMember) throw new Error('not member') },
  optOutOfLeaderboard: async (...args: unknown[]) => { mocks.deleted = true; mocks.optedOutArgs = args },
}))

import { DELETE, GET, POST } from './route'

describe('leaderboard API privacy', () => {
  beforeEach(() => { mocks.session = { id: 'member-1' }; mocks.isMember = true; mocks.deleted = false; mocks.optedInArgs = []; mocks.optedOutArgs = [] })

  it('does not list data without a session', async () => {
    mocks.session = null
    const response = await GET()
    expect(response.status).toBe(401)
    expect(response.headers.get('cache-control')).toContain('no-store')
  })

  it('returns only name, rank, and amount for a member', async () => {
    const response = await GET()
    const data = await response.json()
    expect(data.rows).toEqual([{ rank: 1, name: 'Ada', amountMinor: 2000 }])
    expect(JSON.stringify(data.rows)).not.toMatch(/member-1|wallet|payment|email/i)
  })

  it('requires an origin for consent mutations', async () => {
    const response = await POST(new Request('https://participation.example/api/leaderboard', { method: 'POST', body: JSON.stringify({ name: 'Ada' }) }))
    expect(response.status).toBe(403)
  })

  it('passes the displayed period to the service rather than inferring a new month', async () => {
    const response = await POST(new Request('https://participation.example/api/leaderboard', { method: 'POST',
      headers: { origin: 'https://participation.example' }, body: JSON.stringify({ name: 'Ada', periodKey: '2026-12' }) }))
    expect(response.status).toBe(200)
    expect(mocks.optedInArgs.slice(0, 3)).toEqual(['member-1', 'Ada', '2026-12'])
    expect(mocks.optedInArgs[3]).toBeInstanceOf(Date)
  })

  it('lets an authenticated former member opt out without returning the board', async () => {
    mocks.isMember = false
    const response = await DELETE(new Request('https://participation.example/api/leaderboard', { method: 'DELETE',
      headers: { origin: 'https://participation.example' }, body: JSON.stringify({ periodKey: '2026-12' }) }))
    expect(response.status).toBe(200)
    expect(mocks.deleted).toBe(true)
    expect(mocks.optedOutArgs.slice(0, 2)).toEqual(['member-1', '2026-12'])
    expect(mocks.optedOutArgs[2]).toBeInstanceOf(Date)
    expect(await response.json()).toEqual({ optedIn: false })
  })
})
