# Monthly member contribution leaderboard

The board shows only **rank, Portal display name, and contribution amount** to
verified RaidGuild members. Verified members with qualifying payments appear
without opting in. The board shows the current UTC calendar month only. No
prior-month board or public export is available.

The board reflects payments, not month-end settlement. Verified wxDAI uses its
Gnosis transfer month; a live Shopify card payment uses its verified original
capture month, even if treasury settlement is still pending. Taxes, unpaid
invoices, test or unverified payments, and disputed payments do not count.
Verified principal refunds reduce the original payment. Zero totals are omitted,
displayed amounts are capped at $200, and equal amounts tie.

The board does not show payer identities beyond a safe Portal display name.
It never uses an email address or wallet address as a fallback and does not
publish payment methods, receipts or transaction data. Payment settlement,
access, share review, and issuance are unchanged by this display.

Deploy the backward-compatible Participation reader before the Commerce
producer. Older Shopify events did not carry verified card-method evidence;
they remain out of the board until Commerce reconciliation delivers that proof.
Do not create a second checkout or manually mark a capture settled to make it
appear. Verify the board stays private with a non-member session, and verify
payment and share-review totals independently.
