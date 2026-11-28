# Marketplace (option b) and own stores (option a)

| | Own store (a) | Marketplace vendor (b) |
| --- | --- | --- |
| Business record | Its own `foulad_tenant` (`mode: single`) | A `foulad_vendor` inside a `mode: marketplace` tenant |
| Storefront | Its own brand and storefront key | Listed in the marketplace's storefront with other vendors |
| Catalog | All of the tenant's products | Products linked to the vendor (`foulad_vendor` ↔ product link) |
| Orders | Whole orders | Its **share**: only its lines, subtotal, commission, payout |
| Customers, promotions, storefront content, refunds | Managed by the owner | Managed by the marketplace operator (vendors are blocked) |
| How people join | Application `own_store` → approved → business provisioned | Application `marketplace_vendor` → approved → vendor seat |

## Order split without duplicate orders

The customer pays once and gets one Medusa order (one payment, one checkout). On
`order.placed` a background job writes one `foulad_vendor_order` per vendor:

- `item_ids`: that vendor's lines;
- `subtotal` = Σ unit price × quantity of those lines (before order-level discounts, shipping and VAT);
- `commission` = subtotal × vendor `commission_rate` / 100 (operator revenue);
- `payout` = subtotal − commission (owed to the vendor);
- `status`: `open` → `fulfilled` when all its lines are fulfilled; `canceled` if the order is canceled.

Vendors fulfil only their own lines (enforced). `marketplace.payouts.summary` totals
what is payable (fulfilled shares) and pending. **Payout transfer is not automated**
(no PSP split-payment integration yet); settle from your payment provider and
reconcile with this report.

Verified live (app suite): a two-vendor order split into shares of 13.000 BHD
(commission 1.950, payout 11.050 at 15%) and the other vendor's share, with each vendor
seeing only its lines and payout.
