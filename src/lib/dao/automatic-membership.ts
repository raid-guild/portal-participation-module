import { and, desc, eq, isNotNull, isNull } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Client } from 'pg'

import { getDatabase } from '../db/client'
import * as schema from '../db/schema'
import { daoMembershipRuns, daoMembershipSnapshots, walletLinks } from '../db/schema'
import { GNOSIS_CHAIN_ID, refreshDaoMembership } from './membership'
import { MembershipRefreshError, publicMembershipRefreshError } from './membership-errors'

const REFRESH_INTERVAL_MS = 15 * 60_000
const RETRY_COOLDOWN_MS = 60_000
const LOCK_NAMESPACE = 0x5247
const LOCK_ID = 0x44414f

export function membershipRefreshDue(input: {
  lastAttemptAt: Date | null
  lastSuccessAt: Date | null
  pendingWallet: boolean
  now?: Date
}): boolean {
  const now = input.now?.getTime() ?? Date.now()
  if (input.lastAttemptAt && now - input.lastAttemptAt.getTime() < RETRY_COOLDOWN_MS) return false
  return input.pendingWallet || !input.lastSuccessAt || now - input.lastSuccessAt.getTime() >= REFRESH_INTERVAL_MS
}

async function automaticRefreshDue(): Promise<boolean> {
  const database = getDatabase()
  const [[latest], [success]] = await Promise.all([
    database.select({ createdAt: daoMembershipRuns.createdAt }).from(daoMembershipRuns)
      .orderBy(desc(daoMembershipRuns.createdAt)).limit(1),
    database.select({ id: daoMembershipRuns.id, createdAt: daoMembershipRuns.createdAt })
      .from(daoMembershipRuns).where(eq(daoMembershipRuns.status, 'succeeded'))
      .orderBy(desc(daoMembershipRuns.createdAt)).limit(1),
  ])
  const activeWallets = await database.select({ id: walletLinks.id, updatedAt: walletLinks.updatedAt })
    .from(walletLinks).where(and(eq(walletLinks.chainId, GNOSIS_CHAIN_ID),
      isNotNull(walletLinks.verifiedAt), isNull(walletLinks.revokedAt)))
  const snapshotWalletIds = success ? new Set((await database.select({ walletLinkId: daoMembershipSnapshots.walletLinkId })
    .from(daoMembershipSnapshots).where(eq(daoMembershipSnapshots.runId, success.id)))
    .map((row) => row.walletLinkId)) : new Set<string>()
  const pendingWallet = activeWallets.some((wallet) => !success || !snapshotWalletIds.has(wallet.id) ||
    wallet.updatedAt.getTime() > success.createdAt.getTime())
  return membershipRefreshDue({
    lastAttemptAt: latest?.createdAt ?? null,
    lastSuccessAt: success?.createdAt ?? null,
    pendingWallet,
  })
}

/** A session-level Postgres lock serializes the timer, CLI, and admin actions across instances. */
export async function coordinatedMembershipRefresh(initiatedBy: string, automatic = false) {
  if (!process.env.DATABASE_URL) throw new MembershipRefreshError('DATABASE_URL is not configured.')
  const lockClient = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5_000,
    query_timeout: 10_000 })
  let lockLost = false
  // pg emits idle connection failures as EventEmitter errors. Without a
  // listener, one disconnected lock session could terminate the whole server.
  lockClient.on('error', () => {
    lockLost = true
    console.error('DAO membership refresh lost its database lock connection.')
  })
  let locked = false
  let connected = false
  try {
    await lockClient.connect()
    connected = true
    const result = await lockClient.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1, $2) AS locked', [LOCK_NAMESPACE, LOCK_ID],
    )
    locked = result.rows[0]?.locked === true
    if (!locked) {
      if (automatic) return null
      throw new MembershipRefreshError('A DAO membership refresh is already running.')
    }
    if (automatic && !await automaticRefreshDue()) return null
    const assertLockHeld = () => {
      if (lockLost) throw new MembershipRefreshError('DAO membership refresh lost its database lock.')
    }
    // The writes use the same session as the advisory lock. A disconnected
    // runner cannot publish a snapshot while another instance holds the lock.
    assertLockHeld()
    return await refreshDaoMembership(initiatedBy, { database: drizzle(lockClient, { schema }), assertLockHeld })
  } finally {
    try {
      if (locked && connected && !lockLost) await lockClient.query('SELECT pg_advisory_unlock($1, $2)', [LOCK_NAMESPACE, LOCK_ID])
    } finally {
      if (connected) await lockClient.end()
    }
  }
}

const workerKey = Symbol.for('raidguild.participation.daoMembershipWorker')

export function startAutomaticMembershipWorker() {
  const state = globalThis as typeof globalThis & { [workerKey]?: ReturnType<typeof setInterval> }
  if (state[workerKey]) return
  const tick = () => {
    void coordinatedMembershipRefresh('service:automatic', true).catch((error: unknown) => {
      console.error('Automatic membership refresh:', publicMembershipRefreshError(error))
    })
  }
  const timer = setInterval(tick, 60_000)
  timer.unref()
  state[workerKey] = timer
  tick()
}
