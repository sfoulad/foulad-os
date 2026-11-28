# ADR 0009: Marketplace via vendor seats and per-vendor order shares (no child orders)
Status: accepted

**Context.** Medusa's marketplace recipe creates child orders per vendor. That
duplicates orders and complicates payment capture and refunds for a single customer
payment.

**Decision.** Keep one Medusa order. A `foulad_marketplace` module stores vendors and
`vendor_order` shares (items, subtotal, commission, payout, status). Vendor access is a
`vendor_id` on the tenant membership, so capabilities are denied to vendor seats unless
marked `vendorAware`, and vendor-aware handlers filter to the vendor (fail-closed).

**Consequences.** Simple payments and refunds, and one storefront checkout. Vendor
visibility is enforced centrally. Commission is on line value before order-level
discounts (documented). Automated payouts need a PSP with split payments later.
