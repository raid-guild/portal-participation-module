import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm'
import { formatUnits } from 'viem'

import { getLatestSuccessfulMembershipRun, walletSnapshotIsCurrent } from '../dao/membership'
import { getDatabase } from '../db/client'
import { daoMembershipSnapshots, memberContributionCheckouts, memberContributionSettlements, paymentIntents, paymentObservations, payments, users, walletLinks } from '../db/schema'
import { projectMonthlyShareCredit, type ClearedSource } from '../payments/monthly-share-credit'
import { verifiedMemberWxdaiQuote } from '../payments/member-contribution-pricing'
import { loadPilotCredits } from '../payments/pilot-credit'

export const DISCOUNTED_SHARE_PRICE_MINOR_UNITS = 250
export const MAX_MEMBER_PAYMENT_MINOR_UNITS = 20_000

export function currentPeriodKey(now = new Date()): string {
  return now.toISOString().slice(0, 7)
}

export function subscriptionShares(amountMinorUnits: number): number {
  return amountMinorUnits / DISCOUNTED_SHARE_PRICE_MINOR_UNITS
}

export async function getAdminParticipationReport(now = new Date()) {
  const database = getDatabase()
  const periodKey = currentPeriodKey(now)
  const run = await getLatestSuccessfulMembershipRun()
  const [allUsers, activeWallets, confirmedPayments, cardSettlements, liveCheckouts, snapshots] = await Promise.all([
    database.select().from(users),
    database.select().from(walletLinks).where(and(eq(walletLinks.chainId, 100), isNull(walletLinks.revokedAt), isNotNull(walletLinks.verifiedAt))),
    database
      .select()
      .from(payments)
      .where(and(eq(payments.status, 'confirmed'), eq(payments.rail, 'stablecoin_direct'))),
    database.select().from(memberContributionSettlements),
    database.select().from(memberContributionCheckouts).where(eq(memberContributionCheckouts.environment, 'shopify_live')),
    run
      ? database
          .select()
          .from(daoMembershipSnapshots)
          .where(eq(daoMembershipSnapshots.runId, run.id))
      : Promise.resolve([]),
  ])
  const intentIds = confirmedPayments.map((payment) => payment.intentId).filter((id): id is string => Boolean(id))
  const [observations, intents] = intentIds.length ? await Promise.all([
    database.select().from(paymentObservations).where(inArray(paymentObservations.intentId, intentIds)),
    database.select().from(paymentIntents).where(inArray(paymentIntents.id, intentIds)),
  ]) : [[], []]
  const observationByIntent = new Map(observations.map((observation) => [observation.intentId, observation]))
  const intentById = new Map(intents.map((intent) => [intent.id, intent]))
  const checkoutById = new Map(liveCheckouts.map((checkout) => [checkout.id, checkout]))
  const clearedByUser = new Map<string, ClearedSource[]>()
  const addSource = (userId: string, source: ClearedSource) => clearedByUser.set(userId, [...(clearedByUser.get(userId) ?? []), source])
  for (const payment of confirmedPayments) {
    const observation = payment.intentId ? observationByIntent.get(payment.intentId) : undefined
    if (!payment.planKey.startsWith('member_share_') || payment.provider !== 'gnosis-wxdai-direct' || payment.chainId !== 100 || !payment.transactionHash ||
      observation?.status !== 'confirmed' || !observation.minedAt || observation.transactionHash.toLowerCase() !== payment.transactionHash.toLowerCase()) continue
    const intent = payment.intentId ? intentById.get(payment.intentId) : undefined
    const quote = intent && verifiedMemberWxdaiQuote(intent, payment)
    if (!quote) continue
    addSource(payment.userId, { id: payment.id, rail: 'wxdai', amountMinor: quote.shareCreditMinorUnits,
      ...(quote.pricingPolicyVersion ? { paidMinor: quote.paidMinorUnits } : {}),
      clearedAt: observation.minedAt.toISOString(), evidence: payment.transactionHash })
  }
  for (const settlement of cardSettlements) {
    const checkout = checkoutById.get(settlement.checkoutId)
    if (!checkout || !checkout.planKey.startsWith('member_share_') || checkout.status !== 'captured' || checkout.orderId !== settlement.orderId ||
      checkout.amountMinor !== settlement.amountMinor || checkout.cumulativeRefundedSubtotalMinor !== 0) continue
    addSource(settlement.userId, { id: settlement.id, rail: 'shopify', amountMinor: settlement.amountMinor,
      clearedAt: settlement.settledAt.toISOString(), evidence: settlement.captureEventSha256 })
  }
  const pilotByUser = await loadPilotCredits(allUsers.map((user) => user.id), periodKey)
  for (const [userId, sources] of pilotByUser) for (const source of sources) addSource(userId, source)

  const rows = allUsers.map((user) => {
    const userWallets = activeWallets.filter((wallet) => wallet.userId === user.id)
    const userSnapshots = run ? snapshots.filter((snapshot) => snapshot.userId === user.id && userWallets.some((wallet) =>
      wallet.id === snapshot.walletLinkId && wallet.address.toLowerCase() === snapshot.walletAddress.toLowerCase() &&
      walletSnapshotIsCurrent(wallet.updatedAt, run.createdAt))) : []
    const credit = projectMonthlyShareCredit(periodKey, clearedByUser.get(user.id) ?? [], [])
    const amountMinorUnits = credit.clearedMinor
    const actualPaidMinorUnits = credit.sources.filter((source) => !source.pilotCreditId)
      .reduce((sum, source) => sum + (source.paidMinor ?? source.amountMinor), 0)
    const pilotCreditMinorUnits = credit.sources.filter((source) => source.pilotCreditId)
      .reduce((sum, source) => sum + source.amountMinor, 0)
    const pilotReceipts = credit.sources.filter((source) => source.pilotCreditId).map((source) => ({
      amountMinor: source.amountMinor, minedAt: source.clearedAt, transactionHash: source.evidence,
    }))
    const eligibleSnapshot = userSnapshots.find((snapshot) => snapshot.eligible && BigInt(snapshot.shareBalanceRaw) >= 100n * 10n ** 18n)
    const largestBalance = userSnapshots.reduce(
      (largest, snapshot) => BigInt(snapshot.shareBalanceRaw) > largest ? BigInt(snapshot.shareBalanceRaw) : largest,
      0n,
    )
    const isMember = Boolean(eligibleSnapshot)
    const shares = isMember && credit.eligibleMinor > 0
      ? subscriptionShares(credit.eligibleMinor)
      : 0
    const status = !userWallets.length
      ? 'No verified wallet'
      : !run || userSnapshots.length === 0
        ? 'Needs chain refresh'
        : !isMember
          ? 'Below 100 RG'
          : amountMinorUnits === 0
            ? 'No confirmed payment'
            : 'Ready for review'

    return {
      amountMinorUnits,
      actualPaidMinorUnits,
      pilotCreditMinorUnits,
      pilotReceipts,
      shareEligibleMinorUnits: credit.eligibleMinor,
      aboveCapMinorUnits: credit.excessMinor,
      balance: formatUnits(largestBalance, run?.tokenDecimals ?? 18),
      displayName: user.displayName ?? user.email ?? user.portalUserId,
      isMember,
      portalUserId: user.portalUserId,
      shares,
      status,
      wallets: [eligibleSnapshot?.walletAddress, ...userWallets.map((wallet) => wallet.address)].filter((address, index, all): address is string => Boolean(address) && all.indexOf(address) === index),
    }
  })

  return {
    activePayments: rows.filter((row) => row.actualPaidMinorUnits > 0).length,
    exceptions: rows.filter((row) => row.status !== 'Ready for review').length,
    periodKey,
    rows,
    run,
    totalShares: rows.reduce((sum, row) => sum + row.shares, 0),
  }
}
