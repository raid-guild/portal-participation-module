# Live member contributions: release gates

This is a member-only, one-time monthly contribution, not a subscription or a
non-member pass. Do not change the shared storefront payment mode for this
rollout. The deployed feature must remain disabled until the merchant and
operator complete the checks below.

## Before accepting a real card

- Have the merchant explicitly approve the offering and its share-related
  economics, who collects the funds, tax treatment, and support/refund copy.
- Assign an operator to reconcile capture, processor fees, payouts, treasury
  receipts, refunds, and disputes. A Shopify capture is not treasury settlement.
- Verify the private product and all ten mapped USD variants under the existing
  shop, along with the Admin API scopes, webhook verification and worker.
- Apply and rehearse migrations on isolated copies of both databases, including
  the existing `needs_review` test records. Do not delete or relabel them.
- Exercise an isolated test purchase and refund. Confirm the exact invoice,
  order, transaction, and refund evidence reconcile across services. Verify no
  test or live member contribution affects access, wxDAI billing, or issuance.
- Confirm the cap holds under concurrent checkout on both rails, that unresolved
  live invoices hold their slot across periods, and that a browser return alone
  cannot confirm a payment.
- Start live collection only with explicit approval for a controlled member
  checkout and an operator prepared to reconcile it. Keep non-member passes off.

## Recovery and pause

Stop new member checkouts independently of the storefront. Continue processing
provider evidence for invoices already issued. Do not release a reservation on
timeout, local expiry, or month rollover: the Shopify invoice may still be
payable. Treat an unknown result as a reconciliation hold and confirm its
provider disposition before allowing another payment.

For verification, use Shopify's [order transaction lifecycle](https://shopify.dev/docs/api/admin-graphql/latest/objects/OrderTransaction)
and [draft order fields](https://shopify.dev/docs/api/admin-graphql/latest/input-objects/DraftOrderInput).
Review [Shopify's test-mode guidance](https://help.shopify.com/en/manual/checkout-settings/test-orders/payments-test-mode)
before scheduling any provider tests: test mode can interrupt live card orders.
