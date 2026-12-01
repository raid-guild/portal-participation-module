# Shopify test member contribution operations

The test pilot is disabled by default. It does not charge a card or confer
access, billing status, membership, or RG shares. The non-member pass remains
deferred. The live checkout code is also disabled by default and requires an
independent flag and policy version in **both** apps. This document is only a
test-pilot runbook, not authorization to enable live card collection.

## Setup order

1. Store operator completes the product handoff in the Commerce repository.
   Obtain the exact shop domain, Product GID, and ten nonshipping variant GIDs.
2. Confirm the Shopify test gateway, webhook HMAC, Admin API access, and that
   Commerce's own `COMMERCE_CHECKOUT_MODE=shopify_test`.
3. Configure Commerce's `MEMBER_CONTRIBUTION_MODE=shopify_test`, product GID,
   amount-to-variant mapping, Portal issuer, Participation endpoint, and two
   dedicated service credentials.
4. Configure Participation's `MEMBER_CONTRIBUTION_MODE=shopify_test`, Commerce
   origin/shop domain, and the matching credentials. Never use `NEXT_PUBLIC_`
   for a service credential.
5. Migrate both databases before enabling the flag; start the existing Commerce
   worker, which handles Shopify webhook readback and retryable event delivery.
6. Pilot with an authenticated member whose latest successful Gnosis snapshot
   includes a Portal-verified, non-revoked wallet holding at least 100 RG.

Participation binds authorization to the Portal user, month, amount, wallet,
and membership run; Commerce receives only that server-to-server authorization.
The draft invoice is one-time. A timeout does **not** prove Shopify canceled
the invoice. An unknown create outcome stays held for manual review rather
than creating a second payable invoice.

Any Commerce timeout, rejected or malformed checkout response, review state,
or invoice URL from a shop other than the configured exact
`COMMERCE_SHOP_DOMAIN` persists a terminal Participation `needs_review`
checkout with a safe `error_code`. The dashboard stops polling and tells the
member not to retry or pay again; an operator must reconcile the Commerce and
Shopify records before changing anything. Never clear this by creating a new
authorization for the same month.
An idempotent Commerce `creating` response for that authorization is different:
it means another request is still preparing the invoice. Participation keeps
the authorization `creating`, returns HTTP 202, and the dashboard polls until
the first request publishes the pending invoice or an operator investigates.
If either app still has `creating` after 15 minutes, it changes to
`needs_review` (`CHECKOUT_PREPARATION_STALE` in Participation or
`DRAFT_PREPARATION_STALE` in Commerce). This is a durable hold, not a timeout
release. It does not make a second invoice or permit another wxDAI/card month.

For a stuck checkout, ask the member for the random reference shown beside
`needs_review` on the dashboard, then locate that Participation authorization
ID in `member_contribution_checkouts`. Match the Commerce row by
`authorization_id`; if Commerce has a checkout ID, search Shopify draft order
notes or the `rg_commerce_checkout_id` custom attribute for that exact ID.
Check invoice/order payment and refund state in Shopify Admin before any
manual correction. If the Commerce response was lost, a draft may exist even
when `shopify_draft_id` is blank. Never clear the hold solely because the
authorization expired or because no draft ID was persisted. Escalate an
unknown provider result for independent finance review; do not ask the member
to retry or pay again.

## Evidence and safety

- Participation test checkouts/events are in `member_contribution_*`, never
  `payments`, `payment_intents`, `subscriptions`, issuance sources, or metrics.
- Commerce has separate `member_contribution_*` tables and outbox. It must not
  issue a Field Guide PDF, merchandise discount, collectible, or receipt email.
- A browser return URL never confirms a payment. Commerce verifies the Shopify
  webhook HMAC and reads the exact draft/order from Shopify Admin.
- The event inbox accepts only the allowlisted test shop, test environment,
  known authorization and amount. Duplicate events are idempotent; conflicting
  evidence is rejected.
- Monitor Commerce outbox rows in `needs_review` and checkout rows in
  `needs_review`; these require operator investigation. Do not mark a live
  payment confirmed to clear a test exception.
- Participation serializes test event processing per authorization and keeps
  refund/dispute/review states sticky. Commerce claims an outbox row before its
  network call; abandoned claims are retried after a two-minute lease, with
  the receiver's event ID providing idempotency. A retry is not permission to
  create a second invoice or economic event.
- Monitor Commerce `member_contribution_outbox` for `status='needs_review'`
  and for `status='pending' AND attempts>=8`. Network errors, HTTP 429, and
  HTTP 5xx retry indefinitely with a capped one-hour backoff. Other HTTP 4xx
  errors stop automatic delivery for operator review; after correcting the
  underlying mismatch or credential, an operator must explicitly requeue the
  same outbox event, never create a new economic event. Alert on either query
  and on aged `creating`/`needs_review` checkouts; the retry mechanism is not
  itself an alerting service.

The dormant live path stores environment-scoped receipts and holds an unresolved
invoice across later months. It does not credit the real payment ledger, grant
access, or enter issuance. A paid invoice, refund, dispute, or unknown draft
outcome requires independent operator settlement review. The live Commerce
worker must keep reconciling held invoices and delivering events even after new
checkout creation is disabled. Before activation, separately approve merchant
terms, tax, gross/net settlement policy, refunds and disputes, and a reviewed
issuance validator for verified *live* card evidence.
