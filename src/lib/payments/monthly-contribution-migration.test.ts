import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const migration = readFileSync(new URL('../../../drizzle/0017_monthly_contributions.sql', import.meta.url), 'utf8')

describe('monthly contribution database boundaries', () => {
  it('replaces monthly uniqueness with per-request idempotency and preserves existing request identities', () => {
    expect(migration).toContain('SET "request_id" = "id"')
    expect(migration).toContain('DROP INDEX "member_contribution_checkouts_user_period_environment_unique"')
    expect(migration).toContain('member_contribution_checkouts_user_environment_request_unique')
    expect(migration).toContain('member_contribution_checkouts_environment_order_unique')
  })

  it('pins live captured settlement evidence and makes attestations immutable', () => {
    expect(migration).toContain("invoice.environment <> 'shopify_live'")
    expect(migration).toContain("e.event_type = 'capture_verified'")
    expect(migration).toContain('e.payload_sha256 = NEW.capture_event_sha256')
    expect(migration).toContain('member_contribution_settlements_immutable BEFORE UPDATE OR DELETE')
    expect(migration).toContain('member_contribution_settlements_order_unique')
  })

  it('blocks v2 proposal artifacts and old v1 proposals that omit card settlements', () => {
    expect(migration).toContain("frozen.payload->>'schemaVersion' IS DISTINCT FROM '1'")
    expect(migration).toContain('Legacy v1 proposal cannot ignore newly attested card settlement evidence')
    expect(migration).toContain('issuance_proposal_artifacts_block_v2 BEFORE INSERT')
    expect(migration).toContain('issuance_proposal_decisions_block_v2 BEFORE INSERT')
  })
})
