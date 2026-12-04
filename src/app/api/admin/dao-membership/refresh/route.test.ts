import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  session: null as { portalUserId: string; isAppAdmin: boolean } | null,
  refresh: vi.fn(),
}))

vi.mock('@/lib/portal/session', () => ({ getCurrentSession: async () => mocks.session }))
vi.mock('@/lib/dao/automatic-membership', () => ({ coordinatedMembershipRefresh: mocks.refresh }))
vi.mock('@/lib/http/app-url', () => import('../../../../../lib/http/app-url'))
vi.mock('@/lib/dao/membership-errors', () => import('../../../../../lib/dao/membership-errors'))

import { POST } from './route'

function refreshRequest(origin = 'https://participation.example') {
  return new Request('https://0.0.0.0:8080/api/admin/dao-membership/refresh', {
    method: 'POST',
    headers: { accept: 'text/html', origin },
  })
}

describe('DAO membership refresh', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    mocks.session = null
    mocks.refresh.mockReset()
  })

  it('returns a browser to the public app origin after a successful refresh', async () => {
    vi.stubEnv('APP_BASE_URL', 'https://participation.example')
    mocks.session = { portalUserId: '1', isAppAdmin: true }
    mocks.refresh.mockResolvedValue({ blockNumber: 123n })

    const response = await POST(refreshRequest())

    expect(mocks.refresh).toHaveBeenCalledWith('portal:1')
    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toBe('https://participation.example/admin?refresh=succeeded')
  })

  it('rejects non-admins and other origins without refreshing', async () => {
    vi.stubEnv('APP_BASE_URL', 'https://participation.example')
    mocks.session = { portalUserId: '1', isAppAdmin: false }
    expect((await POST(refreshRequest())).status).toBe(403)
    mocks.session.isAppAdmin = true
    expect((await POST(refreshRequest('https://other.example'))).status).toBe(403)
    expect(mocks.refresh).not.toHaveBeenCalled()
  })

  it('does not send an RPC credential or request context to the browser on failure', async () => {
    vi.stubEnv('APP_BASE_URL', 'https://participation.example')
    mocks.session = { portalUserId: '1', isAppAdmin: true }
    mocks.refresh.mockRejectedValue(new Error('RPC failed at https://rpc.example/?api_key=fixture-secret'))

    const response = await POST(refreshRequest())

    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({
      error: 'DAO membership refresh failed. Check database and Gnosis RPC availability.',
    })
  })
})
