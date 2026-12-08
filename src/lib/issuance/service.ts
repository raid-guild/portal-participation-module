import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { getAddress } from 'viem'

import { PARTICIPATION_APP_ADMIN_ROLE } from '../admin/role'
import { getMembershipConfig, walletSnapshotIsCurrent } from '../dao/membership'
import { getDatabase } from '../db/client'
import {
  appRoleAssignments, auditEvents, daoMembershipRuns, daoMembershipSnapshots,
  issuanceReviewDecisions, issuanceReviewSnapshots, issuanceReviewSources,
  memberContributionCheckouts, memberContributionSettlements, paymentIntents, paymentObservations, payments, walletLinks,
  memberPilotCredits,
} from '../db/schema'
import { canonicalSha256 } from '../immutable/canonical'
import { buildIssuancePayloadV2, getIssuancePolicy, issuancePayloadHash, issuanceSourceManifest, periodCutoff, type IssuanceInput, type IssuancePayload, type IssuanceCreditSource } from './build'
import { verifiedMemberWxdaiQuote } from '../payments/member-contribution-pricing'
import { validPilotCredit } from '../payments/pilot-credit'

export class IssuanceReviewError extends Error {
  constructor(message: string, readonly status = 409) { super(message) }
}

export function assertIndependentReviewer(creatorUserId: string, reviewerUserId: string) {
  if (creatorUserId === reviewerUserId) throw new IssuanceReviewError('The creator cannot review their own snapshot.', 403)
}

export function snapshotIsStale(snapshot: {
  payloadSha256: string; policyVersion: string; paymentBasis: string
}, currentPayloadHash: string, activePolicy = getIssuancePolicy()): boolean {
  return snapshot.payloadSha256 !== currentPayloadHash ||
    snapshot.policyVersion !== activePolicy.version || snapshot.paymentBasis !== activePolicy.paymentBasis
}

type DbTransaction = Parameters<Parameters<ReturnType<typeof getDatabase>['transaction']>[0]>[0]

async function requireCurrentAdmin(transaction: DbTransaction, userId: string) {
  const [role] = await transaction.select({ id: appRoleAssignments.id }).from(appRoleAssignments).where(and(
    eq(appRoleAssignments.userId, userId), eq(appRoleAssignments.role, PARTICIPATION_APP_ADMIN_ROLE),
  )).limit(1)
  if (!role) throw new IssuanceReviewError('Current app-admin role required.', 403)
}

async function currentPayload(transaction: DbTransaction, periodKey: string, cutoffAt: Date, membershipRunId?: string, policy = getIssuancePolicy()) {
  const [run] = await transaction.select().from(daoMembershipRuns).where(membershipRunId
    ? eq(daoMembershipRuns.id, membershipRunId)
    : eq(daoMembershipRuns.status, 'succeeded')).orderBy(desc(daoMembershipRuns.completedAt)).limit(1)
  if (!run || run.status !== 'succeeded' || !run.cutoffBlockNumber || !run.cutoffBlockHash || !run.tokenDecimals || !run.completedAt || run.completedAt < cutoffAt) {
    throw new IssuanceReviewError('A successful membership run completed after the monthly cutoff is required.')
  }
  const chainConfig = getMembershipConfig()
  if (run.chainId !== 100 || getAddress(run.daoAddress) !== chainConfig.daoAddress || getAddress(run.sharesTokenAddress) !== chainConfig.sharesTokenAddress) {
    throw new IssuanceReviewError('Membership run does not match the configured RaidGuild DAO and shares token.')
  }
  const [allPayments, settlements, checkouts, snapshots, wallets, pilotRows, allObservations] = await Promise.all([
    transaction.select().from(payments),
    transaction.select().from(memberContributionSettlements),
    transaction.select().from(memberContributionCheckouts).where(eq(memberContributionCheckouts.environment, 'shopify_live')),
    transaction.select().from(daoMembershipSnapshots).where(eq(daoMembershipSnapshots.runId, run.id)),
    transaction.select().from(walletLinks),
    transaction.select().from(memberPilotCredits).where(eq(memberPilotCredits.accountingPeriodKey, periodKey)),
    transaction.select({ chainId: paymentObservations.chainId, transactionHash: paymentObservations.transactionHash }).from(paymentObservations),
  ])
  const intentIds = allPayments.map((payment) => payment.intentId).filter((id): id is string => Boolean(id))
  const [observations, intents] = intentIds.length ? await Promise.all([
    transaction.select().from(paymentObservations).where(inArray(paymentObservations.intentId, intentIds)),
    transaction.select().from(paymentIntents).where(inArray(paymentIntents.id, intentIds)),
  ]) : [[], []]
  const observationByIntent = new Map(observations.map((observation) => [observation.intentId, observation]))
  const intentById = new Map(intents.map((intent) => [intent.id, intent]))
  const checkoutById = new Map(checkouts.map((checkout) => [checkout.id, checkout]))
  const sources: IssuanceCreditSource[] = allPayments.filter((payment) => payment.planKey.startsWith('member_share_')).map((payment) => {
    const observation = payment.intentId ? observationByIntent.get(payment.intentId) : undefined
    const intent = payment.intentId ? intentById.get(payment.intentId) : undefined
    const quote = intent && verifiedMemberWxdaiQuote(intent, payment)
    const minedAt = observation?.minedAt?.toISOString() ?? null
    const valid = payment.status === 'confirmed' && payment.rail === 'stablecoin_direct' && payment.provider === 'gnosis-wxdai-direct' &&
      payment.chainId === 100 && Boolean(payment.transactionHash) && Boolean(payment.blockNumber) &&
      observation?.status === 'confirmed' && observation.transactionHash.toLowerCase() === payment.transactionHash?.toLowerCase() && Boolean(quote)
    return {
      id: payment.id, rail: 'wxdai', userId: payment.userId,
      periodKey: minedAt?.slice(0, 7) ?? payment.periodKey, planKey: payment.planKey,
      status: valid ? 'confirmed' : 'contested', amountMinorUnits: quote?.shareCreditMinorUnits ?? payment.amountMinorUnits,
      ...(quote?.pricingPolicyVersion ? { paidMinorUnits: quote.paidMinorUnits, pricingPolicyVersion: quote.pricingPolicyVersion } : {}),
      currency: payment.currency, clearedAt: minedAt,
      evidence: valid ? payment.transactionHash : null,
      evidenceHash: canonicalSha256({ paymentId: payment.id, status: payment.status, transactionHash: payment.transactionHash,
        blockNumber: payment.blockNumber?.toString(), observationStatus: observation?.status, blockHash: observation?.blockHash,
        minedAt, ...(quote?.pricingPolicyVersion ? { pricingPolicyVersion: quote.pricingPolicyVersion,
          providerReference: intent?.providerReference, paidMinorUnits: quote.paidMinorUnits,
          shareCreditMinorUnits: quote.shareCreditMinorUnits, amountAtomic: payment.amountAtomic } : {}) }),
    } as IssuanceCreditSource
  })
  for (const settlement of settlements) {
    const checkout = checkoutById.get(settlement.checkoutId)
    if (!checkout) continue
    const valid = checkout.status === 'captured' && checkout.orderId === settlement.orderId &&
      checkout.amountMinor === settlement.amountMinor && checkout.cumulativeRefundedSubtotalMinor === 0
    sources.push({ id: settlement.id, rail: 'shopify', userId: settlement.userId,
      periodKey: settlement.settledAt.toISOString().slice(0, 7), planKey: checkout.planKey,
      status: valid ? 'confirmed' : checkout.status, amountMinorUnits: settlement.amountMinor, currency: 'USD',
      clearedAt: settlement.settledAt.toISOString(), evidence: valid ? settlement.captureEventSha256 : null,
      evidenceHash: canonicalSha256({ settlementId: settlement.id, checkoutId: checkout.id, checkoutStatus: checkout.status,
        refundedMinor: checkout.cumulativeRefundedSubtotalMinor, orderId: checkout.orderId,
        captureEventSha256: settlement.captureEventSha256, treasuryReference: settlement.treasuryReference }),
    })
  }
  for (const pilot of pilotRows) {
    const valid = validPilotCredit(pilot) && wallets.some((wallet) => wallet.id === pilot.walletLinkId &&
      wallet.userId === pilot.userId && wallet.chainId === 100 && Boolean(wallet.verifiedAt) && !wallet.revokedAt &&
      wallet.address.toLowerCase() === pilot.senderAddress.toLowerCase()) &&
      !allPayments.some((payment) => payment.chainId === pilot.chainId && payment.transactionHash?.toLowerCase() === pilot.transactionHash) &&
      !allObservations.some((observation) => observation.chainId === pilot.chainId && observation.transactionHash.toLowerCase() === pilot.transactionHash)
    sources.push({ id: pilot.id, rail: 'wxdai', userId: pilot.userId, periodKey: pilot.accountingPeriodKey,
      planKey: 'member_share_20', status: valid ? 'confirmed' : 'contested', amountMinorUnits: pilot.amountMinor,
      currency: 'USD', clearedAt: pilot.minedAt.toISOString(), evidence: valid ? pilot.transactionHash : null,
      evidenceHash: canonicalSha256({ pilotId: pilot.id, evidenceSha256: pilot.evidenceSha256,
        walletLinkId: pilot.walletLinkId, blockHash: pilot.blockHash, authorizedByUserId: pilot.authorizedByUserId }),
      accountingPeriodKey: pilot.accountingPeriodKey, pilotCreditId: pilot.id, pilotTransactionHash: pilot.transactionHash,
    })
  }
  const input: IssuanceInput = {
    periodKey, cutoffAt: cutoffAt.toISOString(), policy,
    run: {
      id: run.id, chainId: run.chainId, daoAddress: run.daoAddress,
      sharesTokenAddress: run.sharesTokenAddress,
      cutoffBlockNumber: run.cutoffBlockNumber.toString(), cutoffBlockHash: run.cutoffBlockHash,
      thresholdRaw: run.thresholdRaw, tokenDecimals: run.tokenDecimals,
    },
    payments: [],
    snapshots: snapshots.map((snapshot) => ({
      userId: snapshot.userId, walletLinkId: snapshot.walletLinkId,
      walletAddress: snapshot.walletAddress, shareBalanceRaw: snapshot.shareBalanceRaw,
      eligible: snapshot.eligible,
    })),
    wallets: wallets.filter((wallet) => walletSnapshotIsCurrent(wallet.updatedAt, run.createdAt)).map((wallet) => ({
      id: wallet.id, userId: wallet.userId, address: wallet.address, chainId: wallet.chainId,
      verifiedAt: wallet.verifiedAt?.toISOString() ?? null,
      revokedAt: wallet.revokedAt?.toISOString() ?? null,
    })),
  }
  return { payload: buildIssuancePayloadV2({ ...input, sources }) }
}

export async function freezeIssuanceReview(periodKey: string, creatorUserId: string) {
  let cutoffAt: Date
  try { cutoffAt = periodCutoff(periodKey) }
  catch { throw new IssuanceReviewError('Period must use a valid YYYY-MM.', 400) }
  if (cutoffAt > new Date()) throw new IssuanceReviewError('The UTC participation month must close before freezing a review.')
  const database = getDatabase()
  return database.transaction(async (transaction) => {
    await requireCurrentAdmin(transaction, creatorUserId)
    await transaction.execute(sql`select pg_advisory_xact_lock(hashtext(${periodKey}), 91843)`)
    const [previous] = await transaction.select().from(issuanceReviewSnapshots).where(eq(issuanceReviewSnapshots.periodKey, periodKey))
      .orderBy(desc(issuanceReviewSnapshots.revision)).limit(1)
    const { payload } = await currentPayload(transaction, periodKey, cutoffAt)
    const payloadSha256 = issuancePayloadHash(payload)
    const [previousDecision] = previous ? await transaction.select().from(issuanceReviewDecisions)
      .where(eq(issuanceReviewDecisions.snapshotId, previous.id)).limit(1) : []
    if (previous?.payloadSha256 === payloadSha256 && !previousDecision) return previous
    const [snapshot] = await transaction.insert(issuanceReviewSnapshots).values({
      periodKey, revision: (previous?.revision ?? 0) + 1,
      supersedesId: previous?.id ?? null, cutoffAt,
      membershipRunId: payload.membership.id, policyVersion: payload.policy.version,
      paymentBasis: payload.policy.paymentBasis, payload, payloadSha256,
      createdByUserId: creatorUserId,
    }).returning()
    const sources = issuanceSourceManifest(payload)
    if (sources.length) await transaction.insert(issuanceReviewSources).values(sources.map((source) => ({
      snapshotId: snapshot.id, ...source,
    })))
    await transaction.insert(auditEvents).values({
      action: 'issuance_review.frozen', actorType: 'portal_user', actorId: creatorUserId,
      entityType: 'issuance_review_snapshot', entityId: snapshot.id,
      details: { periodKey, revision: snapshot.revision, payloadSha256, blockers: payload.blockers },
    })
    return snapshot
  })
}

export async function listIssuanceReviews() {
  return getDatabase().select().from(issuanceReviewSnapshots).orderBy(desc(issuanceReviewSnapshots.createdAt)).limit(36)
}

export async function getIssuanceReviewInTransaction(transaction: DbTransaction, snapshotId: string) {
  const [snapshot] = await transaction.select().from(issuanceReviewSnapshots).where(eq(issuanceReviewSnapshots.id, snapshotId)).limit(1)
  if (!snapshot) throw new IssuanceReviewError('Frozen issuance review not found.', 404)
  const [latest] = await transaction.select().from(issuanceReviewSnapshots).where(eq(issuanceReviewSnapshots.periodKey, snapshot.periodKey))
    .orderBy(desc(issuanceReviewSnapshots.revision)).limit(1)
  const decisions = await transaction.select().from(issuanceReviewDecisions).where(eq(issuanceReviewDecisions.snapshotId, snapshotId))
  let stale = false
  try {
    const { payload: current } = await currentPayload(
      transaction, snapshot.periodKey, snapshot.cutoffAt, snapshot.membershipRunId,
      (snapshot.payload as IssuancePayload).policy,
    )
    stale = snapshotIsStale(snapshot, issuancePayloadHash(current))
  } catch {
    stale = true
  }
  const activePolicy = getIssuancePolicy()
  if (activePolicy.version !== snapshot.policyVersion || activePolicy.paymentBasis !== snapshot.paymentBasis) stale = true
  return { snapshot, decisions, stale, latest: latest?.id === snapshot.id }
}

export async function getIssuanceReview(snapshotId: string) {
  return getDatabase().transaction((transaction) => getIssuanceReviewInTransaction(transaction, snapshotId))
}

export async function reviewIssuanceSnapshot(snapshotId: string, reviewerUserId: string, decision: 'approved' | 'rejected', note: string) {
  const database = getDatabase()
  return database.transaction(async (transaction) => {
    await requireCurrentAdmin(transaction, reviewerUserId)
    await transaction.execute(sql`select pg_advisory_xact_lock(hashtext(${snapshotId}), 91844)`)
    const [snapshot] = await transaction.select().from(issuanceReviewSnapshots).where(eq(issuanceReviewSnapshots.id, snapshotId)).limit(1)
    if (!snapshot) throw new IssuanceReviewError('Frozen issuance review not found.', 404)
    assertIndependentReviewer(snapshot.createdByUserId, reviewerUserId)
    const [latest] = await transaction.select().from(issuanceReviewSnapshots).where(eq(issuanceReviewSnapshots.periodKey, snapshot.periodKey))
      .orderBy(desc(issuanceReviewSnapshots.revision)).limit(1)
    if (latest?.id !== snapshot.id) throw new IssuanceReviewError('This revision was superseded.')
    const payload = snapshot.payload as IssuancePayload
    if (decision === 'approved' && payload.blockers.length) throw new IssuanceReviewError(`Approval blocked: ${payload.blockers.join(' ')}`)
    if (decision === 'approved') {
      const activePolicy = getIssuancePolicy()
      if (activePolicy.version !== snapshot.policyVersion || activePolicy.paymentBasis !== snapshot.paymentBasis) {
        throw new IssuanceReviewError('Issuance policy changed; freeze a new revision.')
      }
      const { payload: current } = await currentPayload(transaction, snapshot.periodKey, snapshot.cutoffAt, snapshot.membershipRunId, payload.policy)
      if (snapshotIsStale(snapshot, issuancePayloadHash(current), activePolicy)) throw new IssuanceReviewError('Frozen review is stale; create a new revision.')
    }
    const [existing] = await transaction.select().from(issuanceReviewDecisions).where(eq(issuanceReviewDecisions.snapshotId, snapshot.id)).limit(1)
    if (existing) throw new IssuanceReviewError('This revision already has an independent decision; freeze a new revision to change it.')
    const [record] = await transaction.insert(issuanceReviewDecisions).values({
      snapshotId: snapshot.id, payloadSha256: snapshot.payloadSha256,
      reviewerUserId, decision, note: note.trim(),
    }).returning()
    await transaction.insert(auditEvents).values({
      action: `issuance_review.${decision}`, actorType: 'portal_user', actorId: reviewerUserId,
      entityType: 'issuance_review_snapshot', entityId: snapshot.id,
      details: { payloadSha256: snapshot.payloadSha256, note: note.trim() },
    })
    return record
  })
}
