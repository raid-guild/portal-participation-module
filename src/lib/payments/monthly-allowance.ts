import { and, eq, inArray, sql } from 'drizzle-orm'

import { memberContributionCheckouts, paymentIntents, payments } from '../db/schema'

type Transaction = Parameters<Parameters<ReturnType<typeof import('../db/client').getDatabase>['transaction']>[0]>[0]

// All payment paths take the user-wide lock before the period lock. A payable
// Shopify invoice remains a hold even after its local authorization expires.
export async function lockMemberAllowance(tx: Transaction, userId: string, periodKey: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}), 74191)`)
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}), hashtext(${periodKey}))`)
}

export async function hasUnresolvedLiveInvoice(tx: Transaction, userId: string) {
  const rows = await tx.select({ status: memberContributionCheckouts.status, orderId: memberContributionCheckouts.orderId,
    capturedAt: memberContributionCheckouts.capturedAt }).from(memberContributionCheckouts).where(and(
    eq(memberContributionCheckouts.userId, userId),
    eq(memberContributionCheckouts.environment, 'shopify_live'),
    inArray(memberContributionCheckouts.status, ['creating', 'pending', 'needs_review', 'disputed']),
  ))
  return rows.some(isPayableLiveInvoiceHold)
}

export function isPayableLiveInvoiceHold(row: { status: string; orderId: string | null; capturedAt: Date | null }) {
  // An already captured order cannot still be paid on its invoice. A review
  // state without capture evidence may represent an unknown payable draft.
  return row.status === 'creating' || row.status === 'pending' ||
    (['needs_review', 'disputed'].includes(row.status) && (!row.orderId || !row.capturedAt))
}

export async function hasLiveContributionForPeriod(tx: Transaction, userId: string, periodKey: string) {
  const [row] = await tx.select({ id: memberContributionCheckouts.id }).from(memberContributionCheckouts).where(and(
    eq(memberContributionCheckouts.userId, userId), eq(memberContributionCheckouts.periodKey, periodKey),
    eq(memberContributionCheckouts.environment, 'shopify_live'),
  )).limit(1)
  return Boolean(row)
}

export async function hasWxDaiReservation(tx: Transaction, userId: string, periodKey: string) {
  const [paid] = await tx.select({ id: payments.id }).from(payments).where(and(
    eq(payments.userId, userId), eq(payments.periodKey, periodKey), eq(payments.status, 'confirmed'),
  )).limit(1)
  const [intent] = await tx.select({ id: paymentIntents.id }).from(paymentIntents).where(and(
    eq(paymentIntents.userId, userId), eq(paymentIntents.periodKey, periodKey),
    inArray(paymentIntents.status, ['pending', 'observed']),
  )).limit(1)
  return Boolean(paid || intent)
}
