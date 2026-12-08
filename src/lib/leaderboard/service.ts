import { and, eq, inArray, isNotNull, isNull, gte, lt, lte } from 'drizzle-orm'

import { currentPeriodKey } from '../admin/report'
import { getLatestSuccessfulMembershipRun, getMembershipConfig, GNOSIS_CHAIN_ID, MEMBERSHIP_THRESHOLD_SHARES } from '../dao/membership'
import { getDatabase } from '../db/client'
import { daoMembershipSnapshots, memberContributionCheckouts, memberContributionEvents, paymentObservations, payments, users, walletLinks } from '../db/schema'
import { parseMemberContributionEvent } from '../payments/member-contribution-contract'
import { loadPilotCredits } from '../payments/pilot-credit'

export type LeaderboardEntry = { rank: number; name: string; amountMinor: number }

export class LeaderboardError extends Error {
  constructor(message: string, readonly status = 400) { super(message) }
}

export function leaderboardPeriod(now = new Date()) { return currentPeriodKey(now) }

export function rankMemberContributions(rows: { name: string; amountMinor: number }[]): LeaderboardEntry[] {
  const sorted = rows.filter((row) => row.amountMinor > 0).sort((a, b) => b.amountMinor - a.amountMinor || a.name.localeCompare(b.name))
  let rank = 0
  return sorted.map((row, index) => {
    if (index === 0 || sorted[index - 1].amountMinor !== row.amountMinor) rank = index + 1
    return { rank, name: row.name, amountMinor: row.amountMinor }
  })
}

async function canonicalMemberIds(userIds: string[]): Promise<Set<string>> {
  if (!userIds.length) return new Set()
  const run = await getLatestSuccessfulMembershipRun()
  if (!run || !run.completedAt || !run.cutoffBlockHash || run.chainId !== GNOSIS_CHAIN_ID) return new Set()
  const config = getMembershipConfig()
  if (run.daoAddress.toLowerCase() !== config.daoAddress.toLowerCase() ||
    run.sharesTokenAddress.toLowerCase() !== config.sharesTokenAddress.toLowerCase() ||
    run.tokenDecimals === null) return new Set()
  const minimum = (config.thresholdShares > MEMBERSHIP_THRESHOLD_SHARES ? config.thresholdShares : MEMBERSHIP_THRESHOLD_SHARES) * 10n ** BigInt(run.tokenDecimals)
  if (BigInt(run.thresholdRaw) < minimum) return new Set()
  const rows = await getDatabase().select({
    userId: daoMembershipSnapshots.userId,
    eligible: daoMembershipSnapshots.eligible,
    balance: daoMembershipSnapshots.shareBalanceRaw,
    snapshotAddress: daoMembershipSnapshots.walletAddress,
    walletAddress: walletLinks.address,
  }).from(daoMembershipSnapshots).innerJoin(walletLinks, eq(daoMembershipSnapshots.walletLinkId, walletLinks.id))
    .where(and(eq(daoMembershipSnapshots.runId, run.id), inArray(daoMembershipSnapshots.userId, userIds),
      eq(walletLinks.chainId, GNOSIS_CHAIN_ID), isNotNull(walletLinks.verifiedAt), isNull(walletLinks.revokedAt),
      ...(process.env.MEMBERSHIP_AUTO_REFRESH_ENABLED === 'true' ? [lte(walletLinks.updatedAt, run.createdAt)] : []),
      eq(walletLinks.userId, daoMembershipSnapshots.userId)))
  return new Set(rows.filter((row) => row.eligible && row.snapshotAddress.toLowerCase() === row.walletAddress.toLowerCase() &&
    BigInt(row.balance) >= minimum).map((row) => row.userId))
}

export async function isCanonicalLeaderboardMember(userId: string): Promise<boolean> {
  return (await canonicalMemberIds([userId])).has(userId)
}

export function safeLeaderboardName(value: string | null): string {
  const name = value?.trim().replace(/\s+/g, ' ')
  return name && name.length <= 80 && !/[\x00-\x1f\x7f@]/.test(name) && !/0x[a-f0-9]{40}/i.test(name)
    ? name : 'RaidGuild member'
}

export function countedContributionAmount(amounts: number[]): number {
  return Math.min(20_000, amounts.reduce((total, amount) => total + Math.max(0, amount), 0))
}

export function latestCardEvidence(rows: { payload: unknown }[]) {
  let latest: ReturnType<typeof parseMemberContributionEvent> | undefined
  for (const { payload } of rows) {
    let event
    try { event = parseMemberContributionEvent(payload) } catch { continue }
    if (event.type !== 'card_evidence_verified') continue
    // A Commerce review hold is sticky, irrespective of outbox delivery order.
    if (event.cardEvidenceHeld) return event
    const time = Date.parse(event.verifiedAt)
    if (!latest || time > Date.parse(latest.verifiedAt) ||
      (time === Date.parse(latest.verifiedAt) && !event.cardCaptureVerified)) latest = event
  }
  return latest
}

export function countableCardPrincipal(input: {
  status: string; orderId: string | null; commerceCheckoutId: string | null; amountMinor: number;
  cumulativeRefundedSubtotalMinor: number
}, payload: unknown, start: Date, end: Date): number {
  if (!['captured', 'refunded'].includes(input.status) || !input.orderId || !input.commerceCheckoutId) return 0
  let event
  try { event = parseMemberContributionEvent(payload) } catch { return 0 }
  if (event.type !== 'card_evidence_verified' || !event.cardCaptureVerified || event.environment !== 'shopify_live' ||
    event.orderId !== input.orderId || event.commerceCheckoutId !== input.commerceCheckoutId ||
    event.productSubtotalMinor !== input.amountMinor || event.cumulativeRefundedSubtotalMinor !== input.cumulativeRefundedSubtotalMinor ||
    !event.capturedAt || event.capturedAt < start.toISOString() || event.capturedAt >= end.toISOString()) return 0
  return Math.max(0, input.amountMinor - input.cumulativeRefundedSubtotalMinor)
}

export async function getMemberContributionLeaderboard(viewerId: string, now = new Date()): Promise<LeaderboardEntry[]> {
  if (!await isCanonicalLeaderboardMember(viewerId)) throw new LeaderboardError('Verified DAO membership is required.', 403)
  const periodKey = leaderboardPeriod(now)
  const database = getDatabase()
  const start = new Date(`${periodKey}-01T00:00:00.000Z`)
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1))
  const [cardRows, wxdaiRows, pilotCredits] = await Promise.all([
    database.select().from(memberContributionCheckouts).where(and(eq(memberContributionCheckouts.environment, 'shopify_live'),
      inArray(memberContributionCheckouts.status, ['captured', 'refunded']))),
    database.select({ payment: payments, observation: paymentObservations }).from(payments).innerJoin(paymentObservations, eq(payments.intentId, paymentObservations.intentId))
      .where(and(eq(payments.status, 'confirmed'), eq(payments.rail, 'stablecoin_direct'),
        gte(paymentObservations.minedAt, start), lt(paymentObservations.minedAt, end))),
    loadPilotCredits(undefined, periodKey),
  ])
  const wxdaiByUser = new Map<string, Map<string, number>>()
  for (const { payment, observation } of wxdaiRows) {
    if (payment.provider !== 'gnosis-wxdai-direct' || payment.chainId !== 100 || !payment.transactionHash ||
      !payment.planKey.startsWith('member_share_') || !payment.intentId || observation.status !== 'confirmed' ||
      observation.chainId !== 100 || !observation.minedAt || observation.transactionHash.toLowerCase() !== payment.transactionHash.toLowerCase()) continue
    const amounts = wxdaiByUser.get(payment.userId) ?? new Map<string, number>()
    amounts.set(payment.id, payment.amountMinorUnits)
    wxdaiByUser.set(payment.userId, amounts)
  }
  const payingIds = new Set([...cardRows.map((row) => row.userId), ...wxdaiByUser.keys(), ...pilotCredits.keys()])
  if (!payingIds.size) return []
  const memberIds = await canonicalMemberIds([...payingIds])
  if (!memberIds.size) return []
  const members = await database.select({ id: users.id, displayName: users.displayName }).from(users).where(inArray(users.id, [...memberIds]))
  const checkoutIds = cardRows.filter((row) => memberIds.has(row.userId)).map((row) => row.id)
  const evidence = checkoutIds.length ? await database.select().from(memberContributionEvents)
    .where(and(inArray(memberContributionEvents.checkoutId, checkoutIds), eq(memberContributionEvents.eventType, 'card_evidence_verified'))) : []
  const evidenceByCheckout = new Map<string, typeof evidence>()
  for (const row of evidence) {
    const rows = evidenceByCheckout.get(row.checkoutId) ?? []
    rows.push(row)
    evidenceByCheckout.set(row.checkoutId, rows)
  }
  const cardAmounts = new Map<string, number[]>()
  for (const checkout of cardRows) {
    if (!memberIds.has(checkout.userId) || !checkout.orderId) continue
    const proof = latestCardEvidence(evidenceByCheckout.get(checkout.id) ?? [])
    if (!proof) continue
    const amount = countableCardPrincipal(checkout, proof, start, end)
    if (!amount) continue
    cardAmounts.set(checkout.userId, [...(cardAmounts.get(checkout.userId) ?? []), amount])
  }
  return rankMemberContributions(members.map((row) => ({
    name: safeLeaderboardName(row.displayName),
    amountMinor: countedContributionAmount([
      ...(cardAmounts.get(row.id) ?? []),
      ...(wxdaiByUser.get(row.id)?.values() ?? []),
      ...(pilotCredits.get(row.id)?.map((credit) => credit.amountMinor) ?? []),
    ]),
  })))
}
