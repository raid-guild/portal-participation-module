import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { PARTICIPATION_APP_ADMIN_ROLE } from './role'

const roleConsumers = [
  './src/lib/portal/session.ts',
  './scripts/grant-app-admin.ts',
  './src/lib/metrics/approval.ts',
  './src/lib/payments/member-settlement.ts',
  './src/lib/issuance/service.ts',
  './src/lib/governance/service.ts',
]

describe('Participation app admin role', () => {
  it('uses the same local role for session, grant, and protected admin operations', () => {
    expect(PARTICIPATION_APP_ADMIN_ROLE).toBe('participation_app_admin')
    for (const path of roleConsumers) {
      const source = readFileSync(new URL(`../../../${path.slice(2)}`, import.meta.url), 'utf8')
      expect(source, path).toContain('PARTICIPATION_APP_ADMIN_ROLE')
      expect(source, path).not.toMatch(/['"]app_admin['"]|['"]participation_app_admin['"]/)
    }
  })
})
