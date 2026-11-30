# Operational runbook

## Daily health

- `GET https://api.sedra.one/sedra/health`:
  `database: ok`, job heartbeats (`expire-approvals` every 15 min, `retention`
  daily, `database-backup` daily 02:30 Bahrain), `memory_mb`, `version`.
- Medusa Admin → **Sedra**: approvals queue, AI audit log, failed operations.
- Railway → Observability dashboard and service metrics; Cloudflare → Workers observability.

## Common tasks

| Task | How |
| --- | --- |
| Approve or reject an AI request | Admin → Sedra → Approvals |
| Issue / revoke an AI credential | Admin → Sedra → AI assistants |
| New business | `POST /admin/foulad/tenants` (platform admin) |
| Register a vending machine | `POST /admin/foulad/devices` |
| On-demand backup | `POST /admin/foulad/backups/run` (platform admin) |
| Logs | `railway logs --service sedra-backend`; `npx wrangler tail foulad-os-mcp` |

## Incidents

- **API down:** check Railway deployment logs; restart the deployment; roll back if a recent deploy.
- **High memory:** the service is capped at 0.75 GB; Node heap at 384 MB. Look for traffic
  spikes in HTTP logs; scale by splitting worker mode (below) before raising limits.
- **Suspicious AI behaviour:** revoke the credential (immediate), review
  `operations.audit_log`, reject pending approvals.
- **Leaked secret:** rotate in Railway or Cloudflare, redeploy; API client and device
  secrets are revoked and re-issued.

## Shopper email recovery (support-led, ADR 0017)

When a shopper proves an address (email code, or Google/Apple with that address) that another registered account holds
without proof (for example a stock email-and-password registration), the shopper gets their own account with a
placeholder email (`email_conflict: true`, audit `customer.account.email_conflict`). Support moves the address only
after a fresh proof; a matching email alone never suffices.

1. **Ask the customer for a proof code.** They sign in again at sedra.one/account with the method that proves the
   address (within the last 10 minutes) and call `POST /sedra/customer/account/email-recovery/proof`. The code
   (`sdr_rcv_…`) works once, for 15 minutes. A password sign-in cannot create one.
2. **Preview.** A platform administrator, signed in to the Sedra app (never with API credentials or through MCP), calls
   `POST /sedra/app/admin/customers/email-recovery { proof_code, reason }`. The answer lists the sign-in method kinds
   of both accounts and what would be removed (no personal data); the code stays valid. If the other account has a
   Google or Apple method for the address that is not explicitly unverified (for example a Google Workspace account,
   also one stored before Sedra recorded verification) or a phone, the answer is `409 holder_verified`: do not
   recover; contact both people instead. Production needs Redis (`REDIS_URL`): without it recovery answers 503.
3. **Recover.** Repeat with `confirm: true`. The audit row is written first (if it cannot be written, nothing changes:
   `503 audit_unavailable`). The code works once. Every condition is checked again.
4. **What changes.** The claimant's placeholder becomes the proven address. The other account's address becomes
   `recovered.<hash>@customers.sedra.invalid`; nothing else changes (no deletion, no merge, no order moves). Its
   email-and-password (or unverified) methods for the address are removed, and its customer tokens are revoked by a
   server-only marker on its auth identities: Sedra customer routes, the store handoff and the stock
   `/store/customers/me*` routes refuse them (401); a new sign-in with a remaining Sedra method works. Refreshing does
   not help: a token refreshed with `/auth/token/refresh` keeps no sign-in time, so after a recovery the holder must sign
   in again (Apple, Google or an email code); tell them so if they contact support. Residual risk:
   other stock `/store` routes and cookie sessions accept an old token until it expires (at most a day).
5. **Records.** Audit rows `customer.email_recovery.proof` (claimant) and `admin.customers.email_recovery` (admin,
   reason, proof method, hashed account ids, time). The claimant is emailed (when email is configured; the result
   says `claimant_notified`), and the other account gets an in-account notice. Guest orders move only when the
   claimant claims them under the normal rules.

## Payment taken but checkout refused (checkout authentication policy)

Rare case ([ADR 0016](adr/0016-checkout-authentication-policy.md)): a guest started paying, then the business
switched to "sign-in required" (or customer sign-in went offline) before the payment provider's webhook arrived.
Completion is refused (`Reason: sign_in_required` or `Reason: sign_in_unavailable` in the backend log) and no
order exists. Payment sessions created after the switch are refused up front, so only sessions started before it
are affected.

1. **Find it.** Search the backend logs (`railway logs --service sedra-backend`) for `Reason: sign_in_` and note
   the cart id, or list carts with a paid session and no order (read-only, platform admin):
   ```sql
   select c.id as cart_id, c.email, ps.id as session_id, ps.provider_id, ps.status, ps.amount, ps.currency_code,
          p.id as payment_id, p.captured_at, p.canceled_at,
          (select coalesce(sum(r.amount), 0) from refund r where r.payment_id = p.id and r.deleted_at is null) as refunded
   from cart c
   join cart_payment_collection cpc on cpc.cart_id = c.id and cpc.deleted_at is null
   join payment_session ps on ps.payment_collection_id = cpc.payment_collection_id and ps.deleted_at is null
   left join payment p on p.payment_session_id = ps.id and p.deleted_at is null
   left join order_cart oc on oc.cart_id = c.id and oc.deleted_at is null
   where oc.order_id is null and c.completed_at is null and ps.status in ('authorized', 'captured')
   order by ps.created_at desc limit 50;
   ```
   The provider's own reference (for example the Tap charge id) is in `payment_session.data`.
2. **Captured payment.** Cart completion refunds it automatically (refund note "Refunded due to cart completion
   failure"). If `refunded` is lower than the captured amount, the automatic refund failed (logged as `Error was
   thrown trying to refund payment`): refund the remainder with the core Admin API (platform administrators
   only), `POST /admin/payments/{payment_id}/refund` with `{ "amount": …, "note": "Checkout refused: sign-in
   policy (ADR 0016)" }`, then check reconciliation. If the Admin API refund also fails, refund in the provider's
   portal and keep its refund reference in the ticket.
3. **Authorized only (no Sedra payment record).** Sedra never authorized the session, so nothing is held in Sedra;
   the provider's authorization hold lapses on the provider's schedule. If the shopper asks, void it in the
   provider's merchant portal using the reference from step 1.
4. **Audit trail.** Record the cart id, session id, provider reference, amount, action and who did it in the
   incident ticket. Refunds made through Sedra or the Admin API are stored as `refund` rows on the payment (with
   the note); actions taken in a provider portal exist only there and in the ticket. Tell the business which
   shopper was refunded so they can ask them to sign in and order again.

**Same procedure for a refused delivery option** (`Reason: delivery_option_unavailable`): the shopper paid, then
the business disabled or removed the chosen delivery option (or pickup point) before the webhook completed the
cart. The backend logs a warning `cart completion refused: Reason: delivery_option_unavailable cart=… cause=…
option=… tenant=…` and writes an audit row (`capability = 'checkout.complete.delivery_option_refused'`,
`status = 'denied'`, `input_redacted` holds the cart id, cause and option id, `tenant_id` the business). Find it
with the query in step 1 or in the audit log, follow steps 2 to 4 (refund note "Checkout refused: delivery option
no longer available"), and tell the business which shopper was refunded so they can order again with another
option.

## Restore

```bash
# 1 fetch (Cloudflare account access required; the bucket is private)
npx wrangler r2 object get foulad-os-backups/db/foulad-os-<ts>.dump.enc --file foulad-os-<ts>.dump.enc --remote
# 2+3 decrypt and restore into an EMPTY Postgres 18 database
BACKUP_ENCRYPTION_KEY=<key> TARGET_DATABASE_URL=postgres://... foulad/tools/backup/restore.sh foulad-os-<ts>.dump.enc
# 4 point DATABASE_URL at the restored database and redeploy
```
Restore drill executed 2026-11-28: production backup restored into a fresh Postgres 18
with all tenants, products, orders, customers and audit rows present.

## Scaling path

1. Split processes: a second Railway service from the same image with
   `MEDUSA_WORKER_MODE=worker`, and set the API to `server` (+~$2–3/mo).
2. Raise API limits, then add replicas (needs Redis-backed rate limiting, which is planned).
3. Postgres: Railway Pro for volume backups, PITR and HA when revenue justifies it.
