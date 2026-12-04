import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  connect: vi.fn(),
  end: vi.fn(),
  on: vi.fn(),
  query: vi.fn(),
  refresh: vi.fn(),
}))

vi.mock('pg', () => ({
  Client: class {
    connect = mocks.connect
    end = mocks.end
    on = mocks.on
    query = mocks.query
  },
}))
vi.mock('./membership', () => ({ GNOSIS_CHAIN_ID: 100, refreshDaoMembership: mocks.refresh }))

import { coordinatedMembershipRefresh } from './automatic-membership'

describe('membership refresh coordination', () => {
  const priorUrl = process.env.DATABASE_URL

  beforeEach(() => {
    vi.resetAllMocks()
    process.env.DATABASE_URL = 'postgres://localhost/unused'
    mocks.connect.mockResolvedValue(undefined)
    mocks.end.mockResolvedValue(undefined)
    mocks.query.mockResolvedValue({ rows: [{ locked: true }] })
  })

  afterEach(() => {
    if (priorUrl === undefined) delete process.env.DATABASE_URL
    else process.env.DATABASE_URL = priorUrl
  })

  it('rejects an overlapping manual refresh without attempting a chain read', async () => {
    mocks.query.mockResolvedValueOnce({ rows: [{ locked: false }] })
    await expect(coordinatedMembershipRefresh('portal:1')).rejects.toThrow(/already running/)
    expect(mocks.refresh).not.toHaveBeenCalled()
    expect(mocks.end).toHaveBeenCalledOnce()
  })

  it('releases the advisory lock even when the chain read fails', async () => {
    mocks.refresh.mockRejectedValueOnce(new Error('RPC unavailable'))
    await expect(coordinatedMembershipRefresh('portal:1')).rejects.toThrow('RPC unavailable')
    expect(mocks.query).toHaveBeenLastCalledWith('SELECT pg_advisory_unlock($1, $2)', [0x5247, 0x44414f])
    expect(mocks.end).toHaveBeenCalledOnce()
  })

  it('does not mask a failed connection with a secondary close failure', async () => {
    mocks.connect.mockRejectedValueOnce(new Error('database unavailable'))
    await expect(coordinatedMembershipRefresh('portal:1')).rejects.toThrow('database unavailable')
    expect(mocks.refresh).not.toHaveBeenCalled()
    expect(mocks.end).not.toHaveBeenCalled()
  })

  it('cancels publication if the advisory lock connection is lost during a scan', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      mocks.refresh.mockImplementationOnce(async (_actor, dependencies: { assertLockHeld: () => void }) => {
        expect(dependencies.assertLockHeld()).toBeUndefined()
        const [, onError] = mocks.on.mock.calls[0]
        onError(new Error('connection dropped'))
        dependencies.assertLockHeld()
      })
      await expect(coordinatedMembershipRefresh('portal:1')).rejects.toThrow('lost its database lock')
      expect(mocks.query).toHaveBeenCalledOnce()
      expect(mocks.end).toHaveBeenCalledOnce()
    } finally {
      log.mockRestore()
    }
  })
})
