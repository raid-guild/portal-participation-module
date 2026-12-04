import { and, eq, isNotNull, isNull } from 'drizzle-orm'

import { currentPeriodKey } from '../admin/report'
import { getLatestSuccessfulMembershipRun, GNOSIS_CHAIN_ID, isCanonicalMember, walletSnapshotIsCurrent } from '../dao/membership'
import { getDatabase } from '../db/client'
import { daoMembershipSnapshots, payments, walletLinks } from '../db/schema'
import type { BillingStatus, ParticipationCredential } from '../domain/participation'

export async function getParticipantDashboardState(
  userId: string,
  portalCredentials: ParticipationCredential[],
) {
  const database = getDatabase()
  const run = await getLatestSuccessfulMembershipRun()
  const [snapshots, activeWallets, confirmedPayments] = await Promise.all([
    run
      ? database
          .select({ eligible: daoMembershipSnapshots.eligible, balance: daoMembershipSnapshots.shareBalanceRaw, walletId: daoMembershipSnapshots.walletLinkId,
            walletAddress: daoMembershipSnapshots.walletAddress })
          .from(daoMembershipSnapshots)
          .where(
            and(
              eq(daoMembershipSnapshots.runId, run.id),
              eq(daoMembershipSnapshots.userId, userId),
            ),
          )
      : Promise.resolve([]),
    database.select({ id: walletLinks.id, address: walletLinks.address, updatedAt: walletLinks.updatedAt })
      .from(walletLinks).where(and(eq(walletLinks.userId, userId), eq(walletLinks.chainId, GNOSIS_CHAIN_ID),
        isNotNull(walletLinks.verifiedAt), isNull(walletLinks.revokedAt))),
    database
      .select({ amountMinorUnits: payments.amountMinorUnits, planKey: payments.planKey })
      .from(payments)
      .where(
        and(
          eq(payments.userId, userId),
          eq(payments.periodKey, currentPeriodKey()),
          eq(payments.status, 'confirmed'),
        ),
      ),
  ])
  const currentSnapshots = snapshots.filter((snapshot) => activeWallets.some((wallet) =>
    wallet.id === snapshot.walletId && wallet.address.toLowerCase() === snapshot.walletAddress.toLowerCase() &&
    Boolean(run && walletSnapshotIsCurrent(wallet.updatedAt, run.createdAt))))
  const canonicalMember = Boolean(run && currentSnapshots.some((snapshot) =>
    snapshot.eligible && isCanonicalMember(BigInt(snapshot.balance), BigInt(run.thresholdRaw))))
  const membershipPending = activeWallets.length > 0 &&
    activeWallets.some((wallet) => !run || !walletSnapshotIsCurrent(wallet.updatedAt, run.createdAt) ||
      !snapshots.some((snapshot) => snapshot.walletId === wallet.id))
  const credentials: ParticipationCredential[] = portalCredentials.filter(
    (credential) => credential !== 'raidguild_member',
  )
  if (canonicalMember) credentials.unshift('raidguild_member')
  const eligiblePayments = canonicalMember
    ? confirmedPayments.filter((item) => item.planKey.startsWith('member_share_'))
    : confirmedPayments
  const amountMinorUnits = eligiblePayments.reduce((sum, item) => sum + item.amountMinorUnits, 0)
  const billingStatus: BillingStatus = amountMinorUnits > 0 ? 'active' : 'not_started'

  return {
    amountUSD: Math.min(amountMinorUnits / 100, 200),
    billingStatus,
    canonicalMember,
    credentials,
    hasMembershipSnapshot: currentSnapshots.length > 0,
    membershipPending,
  }
}
