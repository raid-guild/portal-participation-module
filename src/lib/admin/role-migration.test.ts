import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const migration = readFileSync(new URL('../../../drizzle/0019_canonical_participation_admin.sql', import.meta.url), 'utf8')
const journal = JSON.parse(readFileSync(new URL('../../../drizzle/meta/_journal.json', import.meta.url), 'utf8')) as {
  entries: Array<{ idx: number; tag: string; version: string; when: number; breakpoints: boolean }>
}

const guardedFunctions = [
  ['0011_issuance_integrity.sql', 'participation_validate_issuance_decision_insert'],
  ['0013_proposal_integrity.sql', 'participation_validate_proposal_artifact_insert'],
  ['0013_proposal_integrity.sql', 'participation_validate_proposal_decision_insert'],
  ['0017_monthly_contributions.sql', 'participation_validate_member_settlement_insert'],
] as const

function functionBody(sql: string, name: string) {
  const expression = new RegExp(`CREATE (?:OR REPLACE )?FUNCTION ${name}\\(\\) RETURNS trigger LANGUAGE plpgsql AS \\$\\$[\\s\\S]*?END;?\\s*\\$\\$;`)
  const match = sql.match(expression)
  expect(match, name).not.toBeNull()
  return match![0]
}

describe('canonical Participation admin guard migration', () => {
  it('replaces only the role literal in the four existing trigger bodies', () => {
    for (const [file, name] of guardedFunctions) {
      const original = readFileSync(new URL(`../../../drizzle/${file}`, import.meta.url), 'utf8')
      const expected = functionBody(original, name)
        .replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
        .replace("'app_admin'", "'participation_app_admin'")
      expect(functionBody(migration, name)).toBe(expected)
    }
    expect(migration.match(/CREATE OR REPLACE FUNCTION/g)).toHaveLength(4)
    expect(migration.match(/'participation_app_admin'/g)).toHaveLength(4)
    expect(migration).not.toMatch(/\b(?:INSERT INTO|UPDATE|DELETE FROM|CREATE TRIGGER|DROP TRIGGER|ALTER TABLE)\b/i)
  })

  it('registers one forward migration after 0018', () => {
    expect(journal.entries.find((entry) => entry.tag === '0019_canonical_participation_admin')).toEqual({
      idx: 19,
      version: '7',
      when: 1796400000000,
      tag: '0019_canonical_participation_admin',
      breakpoints: true,
    })
    expect(journal.entries.find((entry) => entry.idx === 18)?.tag).toBe('0018_daily_the_leader')
    expect(journal.entries.find((entry) => entry.idx === 19)!.when).toBeGreaterThan(journal.entries.find((entry) => entry.idx === 18)!.when)
    expect(journal.entries.filter((entry) => entry.tag === '0019_canonical_participation_admin')).toHaveLength(1)
  })
})
