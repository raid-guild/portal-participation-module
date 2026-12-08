import { and, eq, inArray } from 'drizzle-orm'
import { getDatabase } from '../db/client'
import { memberPilotCredits, paymentObservations, payments, walletLinks } from '../db/schema'
import { canonicalSha256 } from '../immutable/canonical'
import type { ClearedSource } from './monthly-share-credit'

export function validPilotCredit(row: typeof memberPilotCredits.$inferSelect): boolean {
  if (row.chainId !== 100 || row.accountingPeriodKey !== '2026-12' || row.amountMinor !== 2_000 ||
    row.minedAt.toISOString().slice(0, 7) !== '2026-11' ||
    row.tokenAddress.toLowerCase() !== '0xe91d153e0b41518a2ce8dd3d7944fa863463a97d' ||
    row.recipientAddress.toLowerCase() !== '0x181ebdb03cb4b54f4020622f1b0eacd67a8c63ac' ||
    !/^0x[0-9a-f]{64}$/.test(row.transactionHash) || !/^0x[0-9a-f]{64}$/.test(row.blockHash)) return false
  return row.evidenceSha256 === canonicalSha256({ chainId: row.chainId, transactionHash: row.transactionHash,
    senderAddress: row.senderAddress.toLowerCase(), recipientAddress: row.recipientAddress.toLowerCase(),
    tokenAddress: row.tokenAddress.toLowerCase(), blockNumber: row.blockNumber.toString(), blockHash: row.blockHash.toLowerCase(),
    transferLogIndex: row.transferLogIndex,
    minedAt: row.minedAt.toISOString(), accountingPeriodKey: row.accountingPeriodKey, amountMinor: row.amountMinor,
    userId: row.userId, walletLinkId: row.walletLinkId, authorizedByUserId: row.authorizedByUserId, reason: row.reason })
}

export function pilotCreditSource(row: typeof memberPilotCredits.$inferSelect): ClearedSource | null {
  if (!validPilotCredit(row)) return null
  return { id: row.id, rail: 'wxdai', amountMinor: row.amountMinor,
    clearedAt: row.minedAt.toISOString(), accountingPeriodKey: row.accountingPeriodKey,
    evidence: row.transactionHash, pilotCreditId: row.id }
}

// Omit the user filter only for server-side, period-wide consolidation.
export async function loadPilotCredits(userIds: string[] | undefined, periodKey: string) {
  const byUser = new Map<string, ClearedSource[]>()
  if (userIds?.length === 0 || periodKey !== '2026-12') return byUser
  const db = getDatabase()
  const records = await db.select().from(memberPilotCredits).where(and(
    eq(memberPilotCredits.accountingPeriodKey, periodKey),
    userIds ? inArray(memberPilotCredits.userId, userIds) : undefined,
  ))
  if (!records.length) return byUser
  const [allPayments, allObservations, links] = await Promise.all([
    db.select({ chainId: payments.chainId, transactionHash: payments.transactionHash }).from(payments).where(eq(payments.chainId, 100)),
    db.select({ chainId: paymentObservations.chainId, transactionHash: paymentObservations.transactionHash }).from(paymentObservations).where(eq(paymentObservations.chainId, 100)),
    db.select().from(walletLinks).where(inArray(walletLinks.id, records.map((row) => row.walletLinkId))),
  ])
  for (const row of records) {
    const source = pilotCreditSource(row)
    const wallet = links.find((link) => link.id === row.walletLinkId)
    if (wallet?.revokedAt) continue
    if (!source || !wallet || wallet.userId !== row.userId || wallet.chainId !== 100 || !wallet.verifiedAt ||
      wallet.address.toLowerCase() !== row.senderAddress.toLowerCase() ||
      allPayments.some((payment) => payment.transactionHash?.toLowerCase() === row.transactionHash) ||
      allObservations.some((observation) => observation.transactionHash.toLowerCase() === row.transactionHash)) {
      throw new Error('Pilot receipt evidence failed validation or is already recorded in the ordinary ledger.')
    }
    byUser.set(row.userId, [...(byUser.get(row.userId) ?? []), source])
  }
  return byUser
}
