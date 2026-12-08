import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}

export const participationCredentialEnum = pgEnum('participation_credential', [
  'raidguild_member',
  'cohort_grad',
  'cohort_participant',
])

export const billingStatusEnum = pgEnum('billing_status', [
  'active',
  'past_due',
  'canceled',
  'not_started',
])

export const paymentRailEnum = pgEnum('payment_rail', [
  'fiat_recurring',
  'stablecoin_direct',
])

export const paymentStatusEnum = pgEnum('payment_status', [
  'pending',
  'observed',
  'confirmed',
  'expired',
  'failed',
  'refunded',
])

export const issuanceStatusEnum = pgEnum('issuance_status', [
  'draft',
  'review',
  'proposed',
  'executed',
  'canceled',
])

export const deliveryStatusEnum = pgEnum('delivery_status', [
  'pending',
  'delivered',
  'failed',
  'canceled',
])

export const daoMembershipRunStatusEnum = pgEnum('dao_membership_run_status', [
  'running',
  'succeeded',
  'failed',
])

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    portalUserId: text('portal_user_id').notNull(),
    portalProfileId: text('portal_profile_id'),
    email: text('email'),
    displayName: text('display_name'),
    credentials: participationCredentialEnum('credentials').array().notNull().default([]),
    credentialSyncedAt: timestamp('credential_synced_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [uniqueIndex('users_portal_user_id_unique').on(table.portalUserId)],
)

// Consent is scoped to one UTC month. No row means private by default.
export const memberContributionLeaderboardOptIns = pgTable(
  'member_contribution_leaderboard_opt_ins',
  {
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    periodKey: text('period_key').notNull(),
    displayName: text('display_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('member_contribution_leaderboard_opt_ins_user_period_unique').on(table.userId, table.periodKey),
    index('member_contribution_leaderboard_opt_ins_period_idx').on(table.periodKey),
    check('member_contribution_leaderboard_opt_ins_period_check', sql`${table.periodKey} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
    check('member_contribution_leaderboard_opt_ins_name_check', sql`length(trim(${table.displayName})) between 1 and 80`),
  ],
)

export const portalLaunches = pgTable(
  'portal_launches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    jwtId: text('jwt_id').notNull(),
    portalUserId: text('portal_user_id').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('portal_launches_jwt_id_unique').on(table.jwtId),
    index('portal_launches_expires_at_idx').on(table.expiresAt),
  ],
)

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('sessions_token_hash_unique').on(table.tokenHash),
    index('sessions_user_id_idx').on(table.userId),
    index('sessions_expires_at_idx').on(table.expiresAt),
  ],
)

export const appRoleAssignments = pgTable(
  'app_role_assignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    assignedBy: text('assigned_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('app_role_assignments_user_role_unique').on(table.userId, table.role),
  ],
)

export const walletLinks = pgTable(
  'wallet_links',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    chainId: integer('chain_id').notNull(),
    address: text('address').notNull(),
    verificationSource: text('verification_source').notNull().default('portal_launch'),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('wallet_links_chain_address_unique').on(table.chainId, table.address),
    index('wallet_links_user_id_idx').on(table.userId),
  ],
)

export const daoMembershipRuns = pgTable(
  'dao_membership_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    chainId: integer('chain_id').notNull(),
    daoAddress: text('dao_address').notNull(),
    sharesTokenAddress: text('shares_token_address').notNull(),
    cutoffBlockNumber: bigint('cutoff_block_number', { mode: 'bigint' }),
    cutoffBlockHash: text('cutoff_block_hash'),
    thresholdRaw: numeric('threshold_raw', { precision: 78, scale: 0 }).notNull(),
    tokenDecimals: integer('token_decimals'),
    status: daoMembershipRunStatusEnum('status').notNull().default('running'),
    initiatedBy: text('initiated_by').notNull(),
    walletCount: integer('wallet_count').notNull().default(0),
    eligibleCount: integer('eligible_count').notNull().default(0),
    error: text('error'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('dao_membership_runs_status_created_idx').on(table.status, table.createdAt)],
)

export const daoMembershipSnapshots = pgTable(
  'dao_membership_snapshots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id').notNull().references(() => daoMembershipRuns.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    walletLinkId: uuid('wallet_link_id').notNull().references(() => walletLinks.id, { onDelete: 'restrict' }),
    walletAddress: text('wallet_address').notNull(),
    shareBalanceRaw: numeric('share_balance_raw', { precision: 78, scale: 0 }).notNull(),
    eligible: boolean('eligible').notNull(),
    observedAt: timestamp('observed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('dao_membership_snapshots_run_wallet_unique').on(table.runId, table.walletLinkId),
    index('dao_membership_snapshots_run_idx').on(table.runId),
    index('dao_membership_snapshots_user_idx').on(table.userId),
  ],
)

export const participationMetricImports = pgTable(
  'participation_metric_imports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schemaVersion: integer('schema_version').notNull(),
    snapshotKey: text('snapshot_key').notNull(),
    cycleKey: text('cycle_key').notNull(),
    windowStartsAt: timestamp('window_starts_at', { withTimezone: true }).notNull(),
    windowEndsAt: timestamp('window_ends_at', { withTimezone: true }).notNull(),
    generatedAt: timestamp('generated_at', { withTimezone: true }).notNull(),
    sourceSystem: text('source_system').notNull(),
    sourceTaskKey: text('source_task_key').notNull(),
    sourceRunId: text('source_run_id').notNull(),
    artifactSha256: text('artifact_sha256').notNull(),
    contentSha256: text('content_sha256'),
    status: text('status').notNull().default('provisional'),
    memberCount: integer('member_count').notNull(),
    matchedCount: integer('matched_count').notNull(),
    unmatchedCount: integer('unmatched_count').notNull(),
    importedAt: timestamp('imported_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('participation_metric_imports_source_run_unique').on(
      table.sourceSystem,
      table.sourceRunId,
    ),
    index('participation_metric_imports_snapshot_idx').on(
      table.snapshotKey,
      table.generatedAt,
    ),
    index('participation_metric_imports_cycle_idx').on(table.cycleKey, table.generatedAt),
    check('participation_metric_imports_schema_check', sql`${table.schemaVersion} = 1`),
    check('participation_metric_imports_source_check', sql`${table.sourceSystem} = 'prism'`),
    check('participation_metric_imports_status_check', sql`${table.status} = 'provisional'`),
    check(
      'participation_metric_imports_counts_check',
      sql`${table.memberCount} >= 0 and ${table.matchedCount} >= 0 and ${table.unmatchedCount} >= 0 and ${table.memberCount} = ${table.matchedCount} + ${table.unmatchedCount}`,
    ),
  ],
)

export const participationMetricLines = pgTable(
  'participation_metric_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    importId: uuid('import_id').notNull().references(() => participationMetricImports.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    walletAddress: text('wallet_address').notNull(),
    displayName: text('display_name'),
    engagementScore: integer('engagement_score').notNull(),
    stewardshipScore: integer('stewardship_score').notNull(),
    contributionScore: integer('contribution_score').notNull(),
    totalScore: integer('total_score').notNull(),
    evidenceRefs: text('evidence_refs').array().notNull().default([]),
    auditFlags: text('audit_flags').array().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('participation_metric_lines_import_wallet_unique').on(
      table.importId,
      table.walletAddress,
    ),
    index('participation_metric_lines_user_idx').on(table.userId, table.createdAt),
    index('participation_metric_lines_import_idx').on(table.importId),
    check('participation_metric_lines_engagement_check', sql`${table.engagementScore} in (0, 20)`),
    check('participation_metric_lines_stewardship_check', sql`${table.stewardshipScore} in (0, 60)`),
    check('participation_metric_lines_contribution_check', sql`${table.contributionScore} in (0, 70)`),
    check(
      'participation_metric_lines_total_check',
      sql`${table.totalScore} = ${table.engagementScore} + ${table.stewardshipScore} + ${table.contributionScore} and ${table.totalScore} between 0 and 150`,
    ),
  ],
)

export const participationMetricApprovals = pgTable(
  'participation_metric_approvals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    importId: uuid('import_id').notNull().references(() => participationMetricImports.id, { onDelete: 'restrict' }),
    contentSha256: text('content_sha256').notNull(),
    approvedByUserId: uuid('approved_by_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    approvedAt: timestamp('approved_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('participation_metric_approvals_import_unique').on(table.importId)],
)

export const issuanceReviewSnapshots = pgTable(
  'issuance_review_snapshots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    periodKey: text('period_key').notNull(),
    revision: integer('revision').notNull(),
    supersedesId: uuid('supersedes_id'),
    cutoffAt: timestamp('cutoff_at', { withTimezone: true }).notNull(),
    membershipRunId: uuid('membership_run_id').notNull().references(() => daoMembershipRuns.id, { onDelete: 'restrict' }),
    policyVersion: text('policy_version').notNull(),
    paymentBasis: text('payment_basis').notNull(),
    payload: jsonb('payload').notNull(),
    payloadSha256: text('payload_sha256').notNull(),
    createdByUserId: uuid('created_by_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('issuance_review_snapshots_period_revision_unique').on(table.periodKey, table.revision),
    index('issuance_review_snapshots_period_idx').on(table.periodKey, table.createdAt),
    check('issuance_review_snapshots_basis_check', sql`${table.paymentBasis} in ('gross', 'net', 'unresolved')`),
  ],
)

export const issuanceReviewSources = pgTable(
  'issuance_review_sources',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    snapshotId: uuid('snapshot_id').notNull().references(() => issuanceReviewSnapshots.id, { onDelete: 'restrict' }),
    paymentId: uuid('payment_id').notNull().references(() => payments.id, { onDelete: 'restrict' }),
    included: boolean('included').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('issuance_review_sources_snapshot_payment_unique').on(table.snapshotId, table.paymentId)],
)

export const issuanceReviewDecisions = pgTable(
  'issuance_review_decisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    snapshotId: uuid('snapshot_id').notNull().references(() => issuanceReviewSnapshots.id, { onDelete: 'restrict' }),
    payloadSha256: text('payload_sha256').notNull(),
    reviewerUserId: uuid('reviewer_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    decision: text('decision').notNull(),
    note: text('note').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('issuance_review_decisions_snapshot_unique').on(table.snapshotId),
    uniqueIndex('issuance_review_decisions_snapshot_reviewer_unique').on(table.snapshotId, table.reviewerUserId),
    check('issuance_review_decisions_decision_check', sql`${table.decision} in ('approved', 'rejected')`),
  ],
)

export const issuanceProposalArtifacts = pgTable(
  'issuance_proposal_artifacts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    snapshotId: uuid('snapshot_id').notNull().references(() => issuanceReviewSnapshots.id, { onDelete: 'restrict' }),
    snapshotSha256: text('snapshot_sha256').notNull(),
    artifactSha256: text('artifact_sha256').notNull(),
    builderUserId: uuid('builder_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    submitterAddress: text('submitter_address').notNull(),
    artifact: jsonb('artifact').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('issuance_proposal_artifacts_hash_unique').on(table.artifactSha256),
    index('issuance_proposal_artifacts_snapshot_idx').on(table.snapshotId, table.createdAt),
  ],
)

export const issuanceProposalDecisions = pgTable(
  'issuance_proposal_decisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    artifactId: uuid('artifact_id').notNull().references(() => issuanceProposalArtifacts.id, { onDelete: 'restrict' }),
    artifactSha256: text('artifact_sha256').notNull(),
    reviewerUserId: uuid('reviewer_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    decision: text('decision').notNull(),
    note: text('note').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('issuance_proposal_decisions_artifact_unique').on(table.artifactId),
    check('issuance_proposal_decisions_decision_check', sql`${table.decision} in ('approved', 'rejected')`),
  ],
)

// Shopify test evidence is deliberately separate from the live payments and
// subscriptions ledgers. A test capture can never affect billing or issuance.
export const memberContributionCheckouts = pgTable(
  'member_contribution_checkouts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    portalIssuer: text('portal_issuer').notNull(),
    portalUserId: text('portal_user_id').notNull(),
    walletLinkId: uuid('wallet_link_id').notNull().references(() => walletLinks.id, { onDelete: 'restrict' }),
    membershipRunId: uuid('membership_run_id').notNull().references(() => daoMembershipRuns.id, { onDelete: 'restrict' }),
    periodKey: text('period_key').notNull(),
    planKey: text('plan_key').notNull(),
    amountMinor: integer('amount_minor').notNull(),
    requestId: uuid('request_id').notNull(),
    environment: text('environment').notNull().default('shopify_test'),
    policyVersion: text('policy_version'),
    settlementStatus: text('settlement_status').notNull().default('unreconciled'),
    status: text('status').notNull().default('creating'),
    commerceCheckoutId: text('commerce_checkout_id'),
    checkoutUrl: text('checkout_url'),
    orderId: text('order_id'),
    cumulativeRefundedSubtotalMinor: integer('cumulative_refunded_subtotal_minor').notNull().default(0),
    cumulativeRefundedTaxMinor: integer('cumulative_refunded_tax_minor').notNull().default(0),
    taxMinor: integer('tax_minor').notNull().default(0),
    errorCode: text('error_code'),
    authorizedAt: timestamp('authorized_at', { withTimezone: true }).notNull().defaultNow(),
    authorizationExpiresAt: timestamp('authorization_expires_at', { withTimezone: true }).notNull(),
    capturedAt: timestamp('captured_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('member_contribution_checkouts_user_environment_request_unique').on(table.userId, table.environment, table.requestId),
    uniqueIndex('member_contribution_checkouts_commerce_unique').on(table.commerceCheckoutId),
    uniqueIndex('member_contribution_checkouts_environment_order_unique').on(table.environment, table.orderId),
    check('member_contribution_checkouts_amount_check', sql`${table.amountMinor} between 2000 and 20000 and ${table.amountMinor} % 2000 = 0`),
    check('member_contribution_checkouts_status_check', sql`${table.status} in ('creating','pending','captured','refunded','disputed','needs_review')`),
    check('member_contribution_checkouts_environment_check', sql`${table.environment} in ('shopify_test','shopify_live')`),
  ],
)

export const memberContributionEvents = pgTable(
  'member_contribution_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sourceEventId: text('source_event_id').notNull(),
    checkoutId: uuid('checkout_id').notNull().references(() => memberContributionCheckouts.id, { onDelete: 'restrict' }),
    eventType: text('event_type').notNull(),
    payload: jsonb('payload').notNull(),
    payloadSha256: text('payload_sha256').notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('member_contribution_events_source_unique').on(table.sourceEventId)],
)

// An administrator's immutable assertion that a live, captured card order has
// settled into the treasury. Capture alone never grants share credit.
export const memberContributionSettlements = pgTable(
  'member_contribution_settlements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    checkoutId: uuid('checkout_id').notNull().references(() => memberContributionCheckouts.id, { onDelete: 'restrict' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    orderId: text('order_id').notNull(),
    amountMinor: integer('amount_minor').notNull(),
    captureEventSha256: text('capture_event_sha256').notNull(),
    treasuryReference: text('treasury_reference').notNull(),
    settledAt: timestamp('settled_at', { withTimezone: true }).notNull(),
    attestedByUserId: uuid('attested_by_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('member_contribution_settlements_checkout_unique').on(table.checkoutId),
    uniqueIndex('member_contribution_settlements_order_unique').on(table.orderId),
    check('member_contribution_settlements_amount_check', sql`${table.amountMinor} > 0`),
  ],
)

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    planKey: text('plan_key').notNull(),
    rail: paymentRailEnum('rail').notNull(),
    provider: text('provider').notNull(),
    providerCustomerReference: text('provider_customer_reference'),
    providerSubscriptionReference: text('provider_subscription_reference'),
    status: billingStatusEnum('status').notNull().default('not_started'),
    currentPeriodStartsAt: timestamp('current_period_starts_at', { withTimezone: true }),
    currentPeriodEndsAt: timestamp('current_period_ends_at', { withTimezone: true }),
    cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
    ...timestamps,
  },
  (table) => [
    index('subscriptions_user_id_idx').on(table.userId),
    uniqueIndex('subscriptions_provider_reference_unique').on(
      table.provider,
      table.providerSubscriptionReference,
    ),
  ],
)

export const paymentIntents = pgTable(
  'payment_intents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    walletLinkId: uuid('wallet_link_id').references(() => walletLinks.id, { onDelete: 'set null' }),
    provider: text('provider').notNull(),
    providerReference: text('provider_reference').notNull(),
    rail: paymentRailEnum('rail').notNull(),
    planKey: text('plan_key').notNull(),
    periodKey: text('period_key').notNull(),
    currency: text('currency').notNull(),
    amountMinorUnits: integer('amount_minor_units').notNull(),
    amountAtomic: numeric('amount_atomic', { precision: 78, scale: 0 }),
    chainId: integer('chain_id'),
    expectedSender: text('expected_sender'),
    recipient: text('recipient'),
    tokenAddress: text('token_address'),
    status: paymentStatusEnum('status').notNull().default('pending'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('payment_intents_provider_reference_unique').on(
      table.provider,
      table.providerReference,
    ),
    index('payment_intents_user_period_idx').on(table.userId, table.periodKey),
  ],
)

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    intentId: uuid('intent_id').references(() => paymentIntents.id, { onDelete: 'restrict' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    provider: text('provider').notNull(),
    providerPaymentReference: text('provider_payment_reference').notNull(),
    rail: paymentRailEnum('rail').notNull(),
    planKey: text('plan_key').notNull(),
    periodKey: text('period_key').notNull(),
    currency: text('currency').notNull(),
    amountMinorUnits: integer('amount_minor_units').notNull(),
    amountAtomic: numeric('amount_atomic', { precision: 78, scale: 0 }),
    chainId: integer('chain_id'),
    transactionHash: text('transaction_hash'),
    blockNumber: bigint('block_number', { mode: 'bigint' }),
    payerWalletAddress: text('payer_wallet_address'),
    status: paymentStatusEnum('status').notNull(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('payments_provider_reference_unique').on(
      table.provider,
      table.providerPaymentReference,
    ),
    uniqueIndex('payments_transaction_hash_unique').on(table.chainId, table.transactionHash),
    uniqueIndex('payments_intent_id_unique').on(table.intentId),
    index('payments_user_period_idx').on(table.userId, table.periodKey),
  ],
)

export const paymentObservations = pgTable(
  'payment_observations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    intentId: uuid('intent_id').notNull().references(() => paymentIntents.id, { onDelete: 'restrict' }),
    chainId: integer('chain_id').notNull(),
    transactionHash: text('transaction_hash').notNull(),
    status: text('status').notNull().default('pending'),
    confirmations: integer('confirmations').notNull().default(0),
    blockNumber: bigint('block_number', { mode: 'bigint' }),
    blockHash: text('block_hash'),
    minedAt: timestamp('mined_at', { withTimezone: true }),
    attemptCount: integer('attempt_count').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    lastError: text('last_error'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('payment_observations_chain_hash_unique').on(table.chainId, table.transactionHash),
    uniqueIndex('payment_observations_intent_unique').on(table.intentId),
    index('payment_observations_due_idx').on(table.status, table.nextAttemptAt),
    check('payment_observations_status_check', sql`${table.status} in ('pending', 'confirming', 'confirmed', 'rejected', 'needs_review')`),
  ],
)

// A narrow, append-only accounting attribution for a verified pre-pilot receipt.
// The actual on-chain date is never rewritten to make it look like a new payment.
export const memberPilotCredits = pgTable('member_pilot_credits', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  authorizedByUserId: uuid('authorized_by_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  walletLinkId: uuid('wallet_link_id').notNull().references(() => walletLinks.id, { onDelete: 'restrict' }),
  chainId: integer('chain_id').notNull(),
  transactionHash: text('transaction_hash').notNull(),
  senderAddress: text('sender_address').notNull(),
  recipientAddress: text('recipient_address').notNull(),
  tokenAddress: text('token_address').notNull(),
  blockNumber: bigint('block_number', { mode: 'bigint' }).notNull(),
  blockHash: text('block_hash').notNull(),
  transferLogIndex: integer('transfer_log_index').notNull(),
  minedAt: timestamp('mined_at', { withTimezone: true }).notNull(),
  accountingPeriodKey: text('accounting_period_key').notNull(),
  amountMinor: integer('amount_minor').notNull(),
  reason: text('reason').notNull(),
  evidenceSha256: text('evidence_sha256').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('member_pilot_credits_chain_hash_unique').on(table.chainId, table.transactionHash),
  uniqueIndex('member_pilot_credits_single_period_unique').on(table.accountingPeriodKey),
  check('member_pilot_credits_hash_lower_check', sql`${table.transactionHash} = lower(${table.transactionHash})`),
  check('member_pilot_credits_period_check', sql`${table.accountingPeriodKey} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
  check('member_pilot_credits_amount_check', sql`${table.amountMinor} > 0 and ${table.amountMinor} <= 20000`),
  check('member_pilot_credits_oneoff_check', sql`
    ${table.chainId} = 100 AND ${table.accountingPeriodKey} = '2026-12' AND ${table.amountMinor} = 2000
    AND encode(sha256(convert_to(${table.transactionHash} || ':' || lower(${table.senderAddress}), 'UTF8')), 'hex')
      = 'b3ea83b919cf683bc32395f089204b71ee1e522e56008bf0744d1964df048de9'
    AND ${table.minedAt} = timestamptz '2026-11-18 02:27:10+00'
    AND ${table.blockNumber} = 49336068 AND ${table.transferLogIndex} = 41
    AND lower(${table.blockHash}) = '0x0b6df42092416890f5301570895492fe5bfa1c848f24791924bcf59437bbeb95'
    AND lower(${table.tokenAddress}) = '0xe91d153e0b41518a2ce8dd3d7944fa863463a97d'
    AND lower(${table.recipientAddress}) = '0x181ebdb03cb4b54f4020622f1b0eacd67a8c63ac'`),
])

export const paymentEvents = pgTable(
  'payment_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    provider: text('provider').notNull(),
    eventReference: text('event_reference').notNull(),
    eventType: text('event_type').notNull(),
    payload: jsonb('payload').notNull(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    processingError: text('processing_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('payment_events_provider_reference_unique').on(
      table.provider,
      table.eventReference,
    ),
  ],
)

export const issuancePeriods = pgTable(
  'issuance_periods',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    periodKey: text('period_key').notNull(),
    cutoffAt: timestamp('cutoff_at', { withTimezone: true }).notNull(),
    status: issuanceStatusEnum('status').notNull().default('draft'),
    proposalId: text('proposal_id'),
    transactionHash: text('transaction_hash'),
    createdBy: text('created_by').notNull(),
    ...timestamps,
  },
  (table) => [uniqueIndex('issuance_periods_period_key_unique').on(table.periodKey)],
)

export const issuanceLines = pgTable(
  'issuance_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    issuancePeriodId: uuid('issuance_period_id').notNull().references(() => issuancePeriods.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    paymentId: uuid('payment_id').notNull().references(() => payments.id, { onDelete: 'restrict' }),
    recipientAddress: text('recipient_address').notNull(),
    eligibleAmountMinorUnits: integer('eligible_amount_minor_units').notNull(),
    sharePriceMinorUnits: integer('share_price_minor_units').notNull(),
    shareAmount: numeric('share_amount', { precision: 78, scale: 18 }).notNull(),
    status: issuanceStatusEnum('status').notNull().default('draft'),
    exclusionReason: text('exclusion_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('issuance_lines_period_user_unique').on(table.issuancePeriodId, table.userId),
    uniqueIndex('issuance_lines_payment_unique').on(table.paymentId),
  ],
)

export const entitlementDeliveries = pgTable(
  'entitlement_deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
    target: text('target').notNull(),
    snapshotVersion: integer('snapshot_version').notNull(),
    capabilities: text('capabilities').array().notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    status: deliveryStatusEnum('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('entitlement_deliveries_idempotency_key_unique').on(table.idempotencyKey),
    index('entitlement_deliveries_pending_idx').on(table.status, table.createdAt),
  ],
)

export const auditEvents = pgTable(
  'audit_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    actorType: text('actor_type').notNull(),
    actorId: text('actor_id'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    details: jsonb('details').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('audit_events_entity_idx').on(table.entityType, table.entityId, table.createdAt),
    index('audit_events_actor_idx').on(table.actorType, table.actorId, table.createdAt),
  ],
)
