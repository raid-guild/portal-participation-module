# Entitlement service API

The participation module is the source of normalized participation
entitlements. Portal and Discord should consume capabilities from this API
instead of independently interpreting billing events or DAO membership.

## Discovery and authentication

- OpenAPI 3.1 discovery: `GET /.well-known/openapi.json`
- Equivalent API route: `GET /api/openapi`
- Health check: `GET /api/health`
- Protected routes use `Authorization: Bearer <service key>`.
- The key is server-only in `ENTITLEMENTS_SERVICE_KEY`; it must never use a
  `NEXT_PUBLIC_` name or be sent to a browser.

If no service key is configured, protected endpoints fail closed with `503`.
An invalid or missing key returns `401`.

## Initial endpoints

`GET /api/v1/entitlements/{portalUserId}` returns a versioned snapshot from the
subject, participation class, normalized billing status, source credentials,
and derived capabilities. DAO member status is canonical only when the latest
successful Gnosis snapshot marks a Portal-verified wallet as holding at least
100 RG.

`POST /api/v1/entitlements/reconcile` accepts a Portal user ID, one or both
targets (`portal`, `discord`), and a mode. `dry_run` returns the planned
replace-capabilities operations without contacting a consumer. `apply`
currently returns `501` until authenticated Portal and Discord connectors are
implemented.

`POST /api/v1/participation/cycles/import` accepts the versioned, provisional
weekly Participation Steward snapshot produced by Prism. It uses the separate
server-only `PARTICIPATION_METRICS_WRITE_KEY`, retains every Prism run for
history, joins rows to Portal users by verified Gnosis wallet, and appears only
in the app-admin report. Reusing a Prism run ID with the same artifact hash is
idempotent; reusing it with a different hash is rejected. This endpoint cannot
write billing evidence, membership status, capabilities, issuance periods, or
shares.

## Canonical DAO membership operations

Member share eligibility is derived from the Portal-verified Gnosis wallet, not
from a Portal credential or Discord role. An app admin can refresh the snapshot
from the admin page. Each run verifies the Baal `sharesToken()` address and
stores every balance against one confirmed block number and hash. The threshold
is 100 RG shares. Failed runs are retained and never replace the latest
successful report source.

With `MEMBERSHIP_AUTO_REFRESH_ENABLED=true`, the production Participation
server checks for new or changed verified Gnosis wallet links about once a
minute without waiting for an admin. It also refreshes the full snapshot about
every 15 minutes to catch balance changes. A wallet newly verified in
Portal must first arrive in a fresh **Launch Participation** handoff; an open
Participation session cannot fetch new Portal wallet claims by itself. A wallet
without matching current evidence stays pending until a successful run.
Failed Gnosis reads do not replace the last successful run, and repeated
launches do not create overlapping checks. This worker does not reconcile
payments, publish Discord roles, or issue shares.
If a verified link changes after an issuance review's pinned run, a later
revalidation can mark the review stale; the frozen evidence is never rewritten.

Enable this server-only flag on the Participation service and verify an
automatic successful run in Admin. The existing manual **Refresh chain data**
button remains available and shares the same lock.

The monthly admin CSV joins that snapshot to confirmed payment records. It is a
review artifact only and has no contract key or mint permission. For an initial
or emergency server-side refresh, run `pnpm dao:refresh ops:<operator>`.
Participation admins are assigned explicitly. After the intended account has
launched the module once, an authorized operator can run
`pnpm admin:grant <portal-user-id> <assigned-by>` from a checkout that has
secure access to the intended Participation database. The grant is audited
and uses the `participation_app_admin` role; Portal and DAO roles do not
grant Participation admin access. Independent issuance and proposal reviews
still require a second assigned admin.

## Integration direction

Start with pull-based reads from Portal and a manually invoked dry-run. Add a
small outbox and idempotent delivery worker before enabling `apply`. Each
consumer connector should:

1. map stable capability identifiers to its local roles or feature flags;
2. replace managed entitlements rather than append indefinitely;
3. ignore capabilities it does not recognize;
4. record the snapshot version and delivery result; and
5. retry idempotently without granting broader access.

For Discord, a bot or narrowly scoped service account should manage only the
roles owned by this module. For Portal, prefer a server-to-server endpoint with
a separate credential and an allowlist of writable entitlement fields.

## Current prototype limits

The service has a durable PostgreSQL schema for Portal-linked users, verified
wallets, billing evidence, payments, reproducible DAO membership snapshots,
issuance review, audit history, and an entitlement-delivery outbox. Stablecoin
payment ingestion and Portal and Discord apply connectors are not implemented,
so confirmed payments still require the pilot operations path and consumer
delivery remains dry-run only.
