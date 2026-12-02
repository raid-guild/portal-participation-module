import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm'

import { currentPeriodKey } from '../admin/report'
import { getLatestSuccessfulMembershipRun, getMembershipConfig, GNOSIS_CHAIN_ID, MEMBERSHIP_THRESHOLD_SHARES } from '../dao/membership'
import { getDatabase } from '../db/client'
import { daoMembershipSnapshots, memberContributionLeaderboardOptIns, users, walletLinks } from '../db/schema'
import { loadClearedMemberSources } from '../payments/cleared-member-sources'
import { projectMonthlyShareCredit } from '../payments/monthly-share-credit'

export type LeaderboardEntry = { rank: number; name: string; amountMinor: number }

export class LeaderboardError extends Error {
  constructor(message: string, readonly status = 400) { super(message) }
}

export function leaderboardPeriod(now = new Date()) { return currentPeriodKey(now) }

export function requireCurrentConsentPeriod(requestedPeriod: unknown, now: Date): string {
  const currentPeriod = leaderboardPeriod(now)
  if (requestedPeriod !== currentPeriod) throw new LeaderboardError('The month changed. Refresh before opting in.', 409)
  return currentPeriod
}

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
      eq(walletLinks.userId, daoMembershipSnapshots.userId)))
  return new Set(rows.filter((row) => row.eligible && row.snapshotAddress.toLowerCase() === row.walletAddress.toLowerCase() &&
    BigInt(row.balance) >= minimum).map((row) => row.userId))
}

export async function isCanonicalLeaderboardMember(userId: string): Promise<boolean> {
  return (await canonicalMemberIds([userId])).has(userId)
}

export async function getOwnLeaderboardOptIn(userId: string, periodKey = leaderboardPeriod()) {
  const [row] = await getDatabase().select({ displayName: memberContributionLeaderboardOptIns.displayName })
    .from(memberContributionLeaderboardOptIns).where(and(eq(memberContributionLeaderboardOptIns.userId, userId),
      eq(memberContributionLeaderboardOptIns.periodKey, periodKey))).limit(1)
  return row ?? null
}

export async function optIntoLeaderboard(userId: string, name: unknown, requestedPeriod: unknown, now = new Date()) {
  const periodKey = requireCurrentConsentPeriod(requestedPeriod, now)
  if (typeof name !== 'string') throw new LeaderboardError('Enter a display name.', 422)
  const displayName = name.trim().replace(/\s+/g, ' ')
  if (!displayName || displayName.length > 80 || /[\x00-\x1f\x7f]/.test(displayName) || displayName.includes('@') || /0x[a-f0-9]{40}/i.test(displayName)) {
    throw new LeaderboardError('Use a public name of 1–80 characters, without an email or wallet address.', 422)
  }
  if (!await isCanonicalLeaderboardMember(userId)) throw new LeaderboardError('Verified DAO membership is required to opt in.', 403)
  await getDatabase().insert(memberContributionLeaderboardOptIns).values({ userId, periodKey, displayName })
    .onConflictDoUpdate({ target: [memberContributionLeaderboardOptIns.userId, memberContributionLeaderboardOptIns.periodKey], set: { displayName } })
}

export async function optOutOfLeaderboard(userId: string, requestedPeriod: unknown, now = new Date()) {
  const periodKey = requireCurrentConsentPeriod(requestedPeriod, now)
  await getDatabase().delete(memberContributionLeaderboardOptIns).where(and(eq(memberContributionLeaderboardOptIns.userId, userId),
    eq(memberContributionLeaderboardOptIns.periodKey, periodKey)))
}

export async function getMemberContributionLeaderboard(viewerId: string, now = new Date()): Promise<LeaderboardEntry[]> {
  if (!await isCanonicalLeaderboardMember(viewerId)) throw new LeaderboardError('Verified DAO membership is required.', 403)
  const periodKey = leaderboardPeriod(now)
  const optIns = await getDatabase().select({ userId: memberContributionLeaderboardOptIns.userId, name: memberContributionLeaderboardOptIns.displayName })
    .from(memberContributionLeaderboardOptIns).innerJoin(users, eq(users.id, memberContributionLeaderboardOptIns.userId))
    .where(eq(memberContributionLeaderboardOptIns.periodKey, periodKey))
  const memberIds = await canonicalMemberIds(optIns.map((row) => row.userId))
  const participants = optIns.filter((row) => memberIds.has(row.userId))
  const clearedByUser = await loadClearedMemberSources(participants.map((row) => row.userId), periodKey)
  return rankMemberContributions(participants.map((row) => ({
    name: row.name,
    amountMinor: projectMonthlyShareCredit(periodKey, clearedByUser.get(row.userId) ?? [], []).eligibleMinor,
  })))
}
