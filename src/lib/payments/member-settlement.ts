import { and, desc, eq, sql } from 'drizzle-orm'

import { PARTICIPATION_APP_ADMIN_ROLE } from '../admin/role'
import { getDatabase } from '../db/client'
import { appRoleAssignments, auditEvents, memberContributionCheckouts, memberContributionEvents, memberContributionSettlements } from '../db/schema'
import type { MemberContributionEvent } from './member-contribution-contract'

export class SettlementError extends Error {
  constructor(message: string, readonly status = 409) { super(message) }
}

// This is an explicitly manual finance attestation. It does not claim to
// independently verify bank settlement or Shopify payouts.
export async function attestMemberCardSettlement(checkoutId: string, actorUserId: string, input: unknown) {
  if (!input || typeof input !== 'object') throw new SettlementError('Settlement evidence is required.', 400)
  const value = input as Record<string, unknown>
  const settledAt = typeof value.settledAt === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value.settledAt)
    ? new Date(value.settledAt) : new Date(NaN)
  const treasuryReference = typeof value.treasuryReference === 'string' ? value.treasuryReference.trim() : ''
  if (!/^[0-9a-f-]{36}$/i.test(checkoutId) || !Number.isFinite(settledAt.getTime()) || settledAt.getTime() > Date.now() ||
    !treasuryReference || treasuryReference.length > 256) {
    throw new SettlementError('A valid checkout, settled-at timestamp, and treasury reference are required.', 400)
  }
  return getDatabase().transaction(async (tx) => {
    const [role] = await tx.select({ id: appRoleAssignments.id }).from(appRoleAssignments).where(and(
      eq(appRoleAssignments.userId, actorUserId), eq(appRoleAssignments.role, PARTICIPATION_APP_ADMIN_ROLE),
    )).limit(1)
    if (!role) throw new SettlementError('Current app-admin role required.', 403)
    // Commerce capture/refund reconciliation takes this same authorization lock.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${checkoutId}), 41127)`)
    const [checkout] = await tx.select().from(memberContributionCheckouts).where(eq(memberContributionCheckouts.id, checkoutId)).limit(1)
    if (!checkout || checkout.environment !== 'shopify_live' || checkout.status !== 'captured' || !checkout.orderId ||
      !checkout.capturedAt || checkout.cumulativeRefundedSubtotalMinor !== 0 || checkout.amountMinor <= 0) {
      throw new SettlementError('Only an undisputed, unrefunded live capture can be attested.')
    }
    if (settledAt < checkout.capturedAt) throw new SettlementError('Settlement cannot predate the card capture.', 400)
    const [capture] = await tx.select().from(memberContributionEvents).where(and(
      eq(memberContributionEvents.checkoutId, checkout.id), eq(memberContributionEvents.eventType, 'capture_verified'),
    )).orderBy(desc(memberContributionEvents.receivedAt)).limit(1)
    const evidence = capture?.payload as MemberContributionEvent | undefined
    if (!capture || evidence?.orderId !== checkout.orderId || evidence.productSubtotalMinor !== checkout.amountMinor || evidence.environment !== 'shopify_live') {
      throw new SettlementError('Matching verified capture evidence is required.')
    }
    const [existing] = await tx.select().from(memberContributionSettlements).where(eq(memberContributionSettlements.checkoutId, checkout.id)).limit(1)
    if (existing) {
      if (existing.treasuryReference === treasuryReference && existing.settledAt.getTime() === settledAt.getTime() && existing.attestedByUserId === actorUserId) return existing
      throw new SettlementError('This checkout already has a different immutable settlement attestation.')
    }
    const [record] = await tx.insert(memberContributionSettlements).values({
      checkoutId: checkout.id, userId: checkout.userId, orderId: checkout.orderId, amountMinor: checkout.amountMinor,
      captureEventSha256: capture.payloadSha256, treasuryReference, settledAt, attestedByUserId: actorUserId,
    }).returning()
    await tx.insert(auditEvents).values({
      action: 'member_contribution.settlement_attested', actorType: 'portal_user', actorId: actorUserId,
      entityType: 'member_contribution_settlement', entityId: record.id,
      details: { checkoutId: checkout.id, orderId: checkout.orderId, amountMinor: record.amountMinor,
        captureEventSha256: capture.payloadSha256, treasuryReference, settledAt: settledAt.toISOString() },
    })
    return record
  })
}
