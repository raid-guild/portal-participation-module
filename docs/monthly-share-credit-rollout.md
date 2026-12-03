# Monthly contributions and proposed share credit

Members may make multiple one-time contributions. The $200 per UTC calendar
month limit applies to contribution credit before any wxDAI payment discount,
not to how much a member can contribute across the month. Individual selections
remain $20–$200 in $20 increments. At the proposed $2.50 rate, the monthly
maximum is 80 RG for review. No payment issues shares.

Members can make multiple completed card contributions, with at most one
potentially payable Shopify invoice at a time. Unknown draft outcomes stay held
for manual resolution; a known captured order in later refund or dispute review
does not block a new invoice. Verified wxDAI transfers are independent.

## Optional 3% wxDAI discount

With `WXDAI_MEMBER_DISCOUNT_ENABLED=true`, new direct wxDAI quotes charge
97% of the selected amount. A $200 selection costs 194 wxDAI and uses $200
of the monthly share-credit cap. A $100 card contribution and a $100 wxDAI
selection (97 wxDAI paid) use the same $200 cap if both clear in that month.
The leaderboard and payment receipts show what was actually paid; the share
review uses the amount before discount, subject to the cap.

The flag defaults to off. It affects new quotes only: previously issued quotes
retain their original amounts and must be paid as quoted. Existing payment
records and frozen reviews are not rewritten. This configuration does not
approve an issuance policy, change card settlement, or submit a DAO proposal.
Before enabling in production, confirm the DAO has approved using pre-discount
credit for issuance. Reviews with discounted sources require an approved gross
issuance policy version ending in `+wxdai-discount-v1`. Changing the active
policy version can make existing frozen reviews stale; do not switch it while
relying on a review under the old version.

## What counts

- A wxDAI payment counts only after the app verifies its Gnosis transfer and
  required confirmations.
- A live Shopify capture is not settlement. Finance must reconcile that
  payment against a settlement record and attest to the actual UTC settlement
  date. The payment remains in its original checkout history but is considered
  for share credit in the settlement month.
- This is a manual app-admin attestation, not automated bank verification.
  A mistaken immutable attestation has no self-service correction flow yet;
  escalate it for an audited correction before using the affected period.
- Under the gross-principal policy, exclude taxes and refunded principal;
  processor fees are a separate reconciliation item. The pre-discount credit
  applies only to verified, server-issued discounted wxDAI quotes. Unverified
  settlements, test payments, and pending checkouts do not count.
- Money over the cap does not earn additional shares, carry over, or trigger
  an automatic refund. Do not promise share issuance until DAO review is complete.

## Before rollout

Verify on isolated data that multiple contributions can clear without duplicate
receipts, and that pending invoices, delayed settlement, refunds and disputes
produce the correct monthly view. Include an amount over $200 and a settlement
that crosses a UTC month boundary.

With the discount on, verify that the payment request for a $200 selection is
exactly 194 wxDAI, that the receipt shows 194 wxDAI, and that the monthly
review allocates no more than $200 credit. Verify an outstanding full-price
quote still requests its original amount after the flag changes. Switch the
flag off to stop offering the discount on new quotes without affecting existing
payments or quotes.

Reconcile Shopify evidence against the merchant settlement before recording
it in Participation. Never enter the charge date just to move the contribution
into an earlier month. Independently review the frozen monthly source records
and refresh any revision invalidated by later evidence. Nothing in this rollout
changes regular storefront checkout, grants membership, or enables non-member
passes. The new allocation-based frozen reviews are exportable for independent
review, but cannot generate an app-prepared governance proposal.
