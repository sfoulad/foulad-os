# Merchant capability coverage (generated)

Generated from the capability registry by `npx medusa exec ./src/scripts/mcp-matrix.ts`. Do not edit by hand.
`src/lib/foulad/__tests__/mcp-coverage.unit.spec.ts` fails the build when a merchant route or people-only capability has no MCP coverage or documented exemption.

- **Sedra app**: every capability is reachable through `POST /sedra/app/invoke/{capability}`; dedicated routes are listed.
- **API**: Agent API `POST /sedra/agent/invoke/{capability}` (same pipeline).
- **MCP**: `yes` = tool available to AI assistants; `approval` = the call creates an approval request; `proposal` = money action, approved and executed as the approving person; `no (exempt)` = people only (reason given).
- Platform administration capabilities are never offered to merchant AI and are not listed.

Totals: 154 merchant capabilities; 140 available to AI (14 only as approvals or proposals); 14 people only.

| Domain | Capability | Sedra app | API | MCP | Role / permission | Approval | Limitation / exemption | Tests |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| address | `address.resolve` | yes (invoke) | yes | yes | viewer | - | - | address |
| approvals | `approvals.list` | yes (invoke) | yes | yes | viewer | - | - | merchant-ai |
| billing | `billing.get` | yes (`GET billing`, `GET billing/invoices/[id]`) | yes | yes | manager | - | - | payments |
| bookings | `bookings.approve` | yes (invoke) | yes | yes | manager | dry_run + idempotency | - | - |
| bookings | `bookings.assign` | yes (invoke) | yes | yes | operator | dry_run + idempotency | - | - |
| bookings | `bookings.availability.search` | yes (invoke) | yes | yes | viewer | - | - | booking |
| bookings | `bookings.calendar` | yes (invoke) | yes | yes | viewer | - | - | booking |
| bookings | `bookings.cancel` | yes (invoke) | yes | no (exempt) | operator | dry_run + idempotency | AI assistants use bookings.cancel_request, which needs a person's approval. | booking |
| bookings | `bookings.cancel_request` | yes (invoke) | yes | approval | manager | AI: approval | - | booking |
| bookings | `bookings.check_in` | yes (invoke) | yes | yes | operator | dry_run + idempotency | - | booking |
| bookings | `bookings.complete` | yes (invoke) | yes | yes | operator | dry_run + idempotency | - | booking |
| bookings | `bookings.confirm` | yes (invoke) | yes | yes | operator | dry_run + idempotency | - | booking |
| bookings | `bookings.exceptions.add` | yes (invoke) | yes | yes | manager | dry_run + idempotency | - | - |
| bookings | `bookings.exceptions.remove` | yes (invoke) | yes | yes | manager | dry_run + idempotency | - | - |
| bookings | `bookings.get` | yes (invoke) | yes | yes | viewer | - | - | booking |
| bookings | `bookings.hold` | yes (invoke) | yes | yes | operator | dry_run + idempotency | - | booking |
| bookings | `bookings.list` | yes (invoke) | yes | yes | viewer | - | - | booking, compat-check |
| bookings | `bookings.locations.list` | yes (invoke) | yes | yes | viewer | - | - | merchant-ai |
| bookings | `bookings.locations.upsert` | yes (invoke) | yes | yes | manager | dry_run + idempotency | - | booking, onboarding |
| bookings | `bookings.no_show` | yes (invoke) | yes | yes | operator | dry_run + idempotency | - | booking |
| bookings | `bookings.note` | yes (invoke) | yes | yes | operator | dry_run + idempotency | - | - |
| bookings | `bookings.payment.record` | yes (invoke) | yes | no (exempt) | operator | dry_run + idempotency | AI assistants propose payments with payments.record, which a person approves. | - |
| bookings | `bookings.report` | yes (invoke) | yes | yes | viewer | - | - | booking, compat-check |
| bookings | `bookings.reschedule` | yes (invoke) | yes | yes | operator | dry_run + idempotency | - | - |
| bookings | `bookings.resources.list` | yes (invoke) | yes | yes | viewer | - | - | merchant-ai |
| bookings | `bookings.resources.upsert` | yes (invoke) | yes | yes | manager | dry_run + idempotency | - | booking |
| bookings | `bookings.schedule.get` | yes (invoke) | yes | yes | viewer | - | - | - |
| bookings | `bookings.schedule.set` | yes (invoke) | yes | yes | manager | dry_run + idempotency | - | booking |
| bookings | `bookings.services.list` | yes (invoke) | yes | yes | viewer | - | - | compat-check |
| bookings | `bookings.services.upsert` | yes (invoke) | yes | yes | manager | AI: approval for money terms of an existing service, a visible new service, or changing a service's visibility; dry_run + idempotency | - | booking |
| bookings | `bookings.staff.list` | yes (invoke) | yes | yes | viewer | - | - | merchant-ai |
| bookings | `bookings.staff.upsert` | yes (invoke) | yes | yes | manager | dry_run + idempotency | - | booking |
| bookings | `bookings.start` | yes (invoke) | yes | yes | operator | dry_run + idempotency | - | booking |
| business | `business.modules.list` | yes (`GET modules`) | yes | yes | viewer | - | - | app |
| business | `business.profile.update` | yes (`POST profile`) | yes | yes | owner | dry_run + idempotency | - | - |
| business | `business.sales_channels` | yes (`GET sales-channels`) | yes | yes | viewer | - | - | merchant-ai |
| business | `business.setup.status` | yes (`GET setup`) | yes | yes | viewer | - | - | - |
| business | `business.usage` | yes (`GET entitlements`) | yes | yes | viewer | - | - | merchant-ai |
| business | `business.verification.status` | yes (`GET verification`) | yes | yes | viewer | - | - | onboarding, onboarding-prod |
| catalog | `catalog.categories.create` | yes (invoke) | yes | yes | operator | dry_run + idempotency | - | qa-fixtures |
| catalog | `catalog.categories.list` | yes (invoke) | yes | yes | viewer | - | - | qa-fixtures |
| catalog | `catalog.prices.bulk_update` | yes (invoke) | yes | approval | manager | AI: approval | - | acceptance |
| catalog | `catalog.products.create` | yes (invoke) | yes | yes | operator | AI: approval for creating a product as published; dry_run + idempotency | - | acceptance, app, qa-fixtures |
| catalog | `catalog.products.delete` | yes (invoke) | yes | approval | manager | AI: approval | - | app |
| catalog | `catalog.products.get` | yes (invoke) | yes | yes | viewer | - | - | acceptance, core, merchant-ai, qa-fixtures |
| catalog | `catalog.products.search` | yes (invoke) | yes | yes | viewer | - | - | acceptance, app, compat-check, core, merchant-ai, offline-payments, qa-fixtures |
| catalog | `catalog.products.update` | yes (invoke) | yes | yes | operator | AI: approval for publishing a product; dry_run + idempotency | - | acceptance, app |
| catalog | `catalog.variants.create` | yes (invoke) | yes | yes | operator | AI: approval for new variants of a published product; dry_run + idempotency | - | core, merchant-ai |
| catalog | `catalog.variants.delete` | yes (invoke) | yes | approval | manager | AI: approval | - | core, merchant-ai |
| catalog | `catalog.variants.update` | yes (invoke) | yes | yes | operator | AI: approval for price changes; dry_run + idempotency | - | core, merchant-ai |
| checkout | `checkout.settings.get` | yes (`GET checkout-settings`) | yes | yes | viewer | - | - | - |
| checkout | `checkout.settings.set` | yes (`POST checkout-settings`) | yes | proposal | manager | AI: approval, runs as the approving person | - | - |
| customers | `customers.get` | yes (`GET customers/[id]`) | yes | yes | viewer | - | - | merchant-ai |
| customers | `customers.list` | yes (invoke) | yes | yes | viewer | - | - | acceptance, app, compat-check |
| customers | `customers.notes.update` | yes (`PATCH customers/[id]`, `POST customers/[id]`) | yes | yes | operator | dry_run + idempotency | - | merchant-ai |
| customers | `customers.search` | yes (`GET customers`) | yes | yes | viewer | - | - | merchant-ai |
| delivery | `delivery.options.create` | yes (invoke) | yes | yes | manager | AI: approval for adding an enabled delivery option; dry_run + idempotency | - | core, merchant-ai |
| delivery | `delivery.options.delete` | yes (invoke) | yes | yes | manager | AI: approval for removing a paid option while a cheaper one stays; dry_run + idempotency | - | core, merchant-ai |
| delivery | `delivery.options.list` | yes (invoke) | yes | yes | viewer | - | - | core |
| delivery | `delivery.options.update` | yes (invoke) | yes | yes | manager | AI: approval for fee changes, enabling an option, or hiding a paid option while a cheaper one stays; dry_run + idempotency | - | core, merchant-ai |
| devices | `devices.config.update` | yes (invoke) | yes | yes | manager | dry_run + idempotency | - | - |
| devices | `devices.list` | yes (invoke) | yes | yes | viewer | - | - | acceptance, compat-check |
| devices | `devices.vends.list` | yes (invoke) | yes | yes | viewer | - | - | - |
| domains | `domains.add` | yes (`POST domains`) | yes | yes | owner | dry_run + idempotency | - | - |
| domains | `domains.check` | yes (`POST domains/[id]/check`) | yes | yes | manager | dry_run + idempotency | - | - |
| domains | `domains.list` | yes (`GET domains`) | yes | yes | viewer | - | - | merchant-ai |
| finance | `finance.marketplace` | yes (`GET reports/marketplace`) | yes | yes | manager | - | - | merchant-ai |
| finance | `finance.offline_summary` | yes (invoke) | yes | yes | viewer | - | - | merchant-ai |
| finance | `finance.reconciliation` | yes (`GET payments/reconciliation`) | yes | yes | manager | - | - | merchant-ai |
| finance | `finance.sales_report` | yes (`GET reports/sales`) | yes | yes | viewer | - | - | merchant-ai |
| finance | `finance.transactions` | yes (`GET payments/transactions`, `GET reports/transactions`) | yes | yes | viewer | - | - | merchant-ai |
| inventory | `inventory.levels.list` | yes (invoke) | yes | yes | viewer | - | - | acceptance |
| inventory | `inventory.levels.set` | yes (invoke) | yes | yes | operator | dry_run + idempotency | - | acceptance, address, app, customer-accounts, merchant-ai, offline-payments |
| inventory | `inventory.stock_locations.list` | yes (invoke) | yes | yes | viewer | - | - | acceptance, address, app, customer-accounts, merchant-ai, offline-payments |
| locations | `locations.address.set` | yes (invoke) | yes | yes | manager | dry_run + idempotency | - | address |
| marketplace | `marketplace.payouts.summary` | yes (invoke) | yes | yes | viewer | - | - | app, compat-check |
| marketplace | `marketplace.vendor_orders.list` | yes (invoke) | yes | yes | viewer | - | - | app |
| marketplace | `marketplace.vendors.list` | yes (`GET marketplace/operator/listings`, `GET marketplace/operator/participants`) | yes | yes | manager | - | - | app, compat-check |
| marketplace | `marketplace.vendors.set_commission` | yes (invoke) | yes | approval | manager | AI: approval | - | - |
| marketplace | `marketplace.vendors.set_status` | yes (invoke) | yes | yes | manager | dry_run + idempotency | - | - |
| media | `media.delete` | yes (`DELETE media/[id]`) | yes | yes | manager | dry_run + idempotency | - | merchant-ai |
| media | `media.get` | yes (invoke) | yes | yes | viewer | - | - | merchant-ai |
| media | `media.import_url` | yes (invoke) | yes | yes | operator | dry_run + idempotency | - | merchant-ai |
| media | `media.replace_in_draft` | yes (invoke) | yes | yes | operator | dry_run + idempotency | - | merchant-ai |
| media | `media.search` | yes (`GET media`) | yes | yes | viewer | - | - | merchant-ai |
| media | `media.unused` | yes (`POST media/cleanup/preview`) | yes | yes | viewer | - | - | merchant-ai |
| media | `media.update` | yes (`PATCH media/[id]`, `POST media/[id]`) | yes | yes | operator | dry_run + idempotency | - | merchant-ai |
| media | `media.upload_url.create` | yes (`POST media`) | yes | yes | operator | dry_run + idempotency | - | merchant-ai |
| media | `media.usage` | yes (invoke) | yes | yes | viewer | - | - | merchant-ai |
| office | `office.personalisation.get` | yes (`GET office/personalisation`) | yes | yes | viewer | - | - | - |
| office | `office.personalisation.set` | yes (`POST office/personalisation`) | yes | no (exempt) | manager | dry_run + idempotency | Specialists' names and looks are the merchant's own choice, made in the Sedra app. | - |
| operations | `operations.audit_log` | yes (`GET ai/activity`) | yes | yes | manager | - | - | acceptance, core |
| operations | `operations.failed` | yes (invoke) | yes | yes | viewer | - | - | merchant-ai |
| orders | `orders.cancel` | yes (invoke) | yes | proposal | manager | AI: approval, runs as the approving person | - | core, merchant-ai |
| orders | `orders.create` | yes (invoke) | yes | yes | operator | dry_run + idempotency | - | core, merchant-ai, offline-payments, onboarding, onboarding-checklist-production, onboarding-qa-production |
| orders | `orders.delivery_location.get` | yes (`GET orders/[id]/delivery-location`) | yes | yes | operator | - | - | address |
| orders | `orders.delivery.mark_delivered` | yes (invoke) | yes | yes | operator | dry_run + idempotency | - | - |
| orders | `orders.fulfillment.create` | yes (invoke) | yes | yes | operator | dry_run + idempotency | - | acceptance, app |
| orders | `orders.get` | yes (invoke) | yes | yes | viewer | - | - | acceptance, app, core, gateways, merchant-ai, offline-payments |
| orders | `orders.list` | yes (invoke) | yes | yes | viewer | - | - | compat-check, core, merchant-ai, onboarding, onboarding-checklist-production, onboarding-qa-production |
| orders | `orders.note.update` | yes (invoke) | yes | yes | operator | dry_run + idempotency | - | merchant-ai |
| orders | `orders.refund` | yes (invoke) | yes | approval | manager | AI: approval | - | acceptance, gateways, gateways-sandbox |
| orders | `orders.shipment.create` | yes (invoke) | yes | yes | operator | dry_run + idempotency | - | merchant-ai |
| participation | `participation.apply` | yes (`POST marketplace/participations`) | yes | no (exempt) | owner | dry_run + idempotency | Joining a marketplace is a commercial commitment made by the owner in the Sedra app. | - |
| participation | `participation.leave` | yes (`POST marketplace/participations/[id]/withdraw`) | yes | no (exempt) | owner | dry_run + idempotency | Leaving a marketplace ends a commercial relationship; done by the owner in the Sedra app. | - |
| participation | `participation.list` | yes (`GET marketplace/participations`) | yes | yes | viewer | - | - | merchant-ai |
| participation | `participation.listings.list` | yes (`GET marketplace/listings`) | yes | yes | viewer | - | - | merchant-ai |
| participation | `participation.listings.submit` | yes (`POST marketplace/listings`) | yes | yes | manager | dry_run + idempotency | - | - |
| participation | `participation.listings.unpublish` | yes (`POST marketplace/listings/[id]/unpublish`) | yes | yes | manager | dry_run + idempotency | - | - |
| participation | `participation.marketplaces.list` | yes (invoke) | yes | yes | viewer | - | - | merchant-ai |
| payments | `payments.accounts.list` | yes (`GET payments/accounts`, `GET payments/accounts/[id]/events`) | yes | yes | manager | - | - | gateways-sandbox, payments |
| payments | `payments.confirm` | yes (invoke) | yes | proposal | viewer + payments.confirm (default manager) | AI: approval, runs as the approving person | - | offline-payments |
| payments | `payments.offline_methods.get` | yes (`GET payments/offline-methods`) | yes | yes | viewer | - | - | merchant-ai |
| payments | `payments.offline_methods.set` | yes (`POST payments/offline-methods`) | yes | no (exempt) | owner | dry_run + idempotency | Payment method settings and bank details are changed by the owner in the Sedra app. | merchant-ai, offline-payments |
| payments | `payments.record` | yes (invoke) | yes | proposal | viewer + payments.record (default manager) | AI: approval, runs as the approving person | - | merchant-ai, offline-payments |
| payments | `payments.records.attach` | yes (invoke) | yes | no (exempt) | viewer + payments.record (default manager) | dry_run + idempotency | Payment receipts are private documents downloaded by authorized staff in the Sedra app. | offline-payments |
| payments | `payments.records.list` | yes (invoke) | yes | yes | viewer | - | - | merchant-ai, offline-payments |
| payments | `payments.refund_record` | yes (invoke) | yes | proposal | viewer + payments.refund_record (default manager) | AI: approval, runs as the approving person | - | offline-payments |
| payments | `payments.reverse` | yes (invoke) | yes | proposal | viewer + payments.reverse (default owner) | AI: approval, runs as the approving person | - | offline-payments |
| payments | `payments.summary` | yes (`GET payments/summary`) | yes | yes | manager | - | - | payments |
| platform | `platform.capabilities` | yes (invoke) | yes | yes | viewer | - | - | merchant-ai |
| platform | `platform.whoami` | yes (invoke) | yes | yes | viewer | - | - | app |
| promotions | `promotions.create` | yes (invoke) | yes | yes | manager | AI: approval for creating an active promotion; dry_run + idempotency | - | app, merchant-ai, qa-fixtures |
| promotions | `promotions.list` | yes (invoke) | yes | yes | viewer | - | - | merchant-ai |
| promotions | `promotions.performance` | yes (invoke) | yes | yes | viewer | - | - | merchant-ai |
| promotions | `promotions.set_status` | yes (invoke) | yes | yes | manager | AI: approval for activating a promotion; dry_run + idempotency | - | merchant-ai |
| reports | `reports.business_overview` | yes (`GET dashboard`) | yes | yes | viewer | - | - | merchant-ai |
| reports | `reports.compare_businesses` | yes (invoke) | yes | yes | viewer | - | - | acceptance, compat-check |
| reports | `reports.daily_briefing` | yes (invoke) | yes | yes | viewer | - | - | app |
| reports | `reports.inventory` | yes (invoke) | yes | yes | viewer | - | - | compat-check |
| reports | `reports.product_performance` | yes (invoke) | yes | yes | viewer | - | - | merchant-ai |
| reports | `reports.sales_by_channel` | yes (invoke) | yes | yes | viewer | - | - | app, compat-check |
| reports | `reports.sales_summary` | yes (invoke) | yes | yes | viewer | - | - | acceptance, app, compat-check |
| storefront | `storefront.content.get` | yes (invoke) | yes | yes | viewer | - | - | compat-check |
| storefront | `storefront.content.update` | yes (invoke) | yes | yes | manager | dry_run + idempotency | - | app, qa-fixtures |
| team | `team.invitations.create` | yes (invoke) | yes | no (exempt) | owner | dry_run + idempotency | Team membership and permissions are changed by people only (privilege escalation). | app, core, mcp-oauth, offline-payments, onboarding, onboarding-checklist-production, onboarding-qa-production, payments, qa-fixtures |
| team | `team.invitations.list` | yes (invoke) | yes | no (exempt) | owner | - | Team membership and permissions are changed by people only (privilege escalation). | - |
| team | `team.invitations.revoke` | yes (invoke) | yes | no (exempt) | owner | dry_run + idempotency | Team membership and permissions are changed by people only (privilege escalation). | - |
| team | `team.members.list` | yes (invoke) | yes | no (exempt) | owner | - | Team member contact details stay with people; AI sees the team only through activity history. | compat-check, core, mcp-oauth, offline-payments |
| team | `team.members.remove` | yes (invoke) | yes | no (exempt) | owner | dry_run + idempotency | Team membership and permissions are changed by people only (privilege escalation). | mcp-oauth |
| team | `team.members.set_role` | yes (invoke) | yes | no (exempt) | owner | dry_run + idempotency | Team membership and permissions are changed by people only (privilege escalation). | core, merchant-ai |
| team | `team.permissions.list` | yes (invoke) | yes | no (exempt) | manager | - | Team membership and permissions are changed by people only (privilege escalation). | offline-payments |
| team | `team.permissions.set` | yes (invoke) | yes | no (exempt) | owner | dry_run + idempotency | Team membership and permissions are changed by people only (privilege escalation). | merchant-ai, offline-payments |
| tenant | `tenant.config.get` | yes (invoke) | yes | yes | viewer | - | - | compat-check |
| tenants | `tenants.list` | yes (invoke) | yes | yes | viewer | - | - | acceptance, compat-check |
| website | `website.apply_template` | yes (invoke) | yes | yes | manager | dry_run + idempotency | - | merchant-ai |
| website | `website.diff` | yes (`GET website/diff`) | yes | yes | viewer | - | - | merchant-ai |
| website | `website.discard_draft` | yes (`POST website/draft/discard`) | yes | yes | manager | dry_run + idempotency | - | - |
| website | `website.get` | yes (`GET website`) | yes | yes | viewer | - | - | compat-check, merchant-ai |
| website | `website.preview_link` | yes (`POST website/preview-token`) | yes | yes | manager | dry_run + idempotency | - | merchant-ai |
| website | `website.publish` | yes (`POST website/publish`) | yes | approval | manager | AI: approval | - | merchant-ai |
| website | `website.rollback` | yes (`POST website/rollback`) | yes | approval | manager | AI: approval | - | merchant-ai |
| website | `website.schema` | yes (invoke) | yes | yes | viewer | - | - | merchant-ai |
| website | `website.status` | yes (`GET website/address`) | yes | yes | viewer | - | - | merchant-ai |
| website | `website.update_draft` | yes (`POST website/draft`) | yes | yes | manager | dry_run + idempotency | - | merchant-ai |
| website | `website.versions.list` | yes (`GET website/versions`) | yes | yes | viewer | - | - | merchant-ai |

## App routes without MCP equivalent (documented exemptions)

| Route | Reason |
| --- | --- |
| `GET ai/connections` | Issuing, connecting or revoking credentials and AI assistants is done by the owner in the Sedra app. |
| `POST ai/connections` | Issuing, connecting or revoking credentials and AI assistants is done by the owner in the Sedra app. |
| `POST ai/connections/[id]/revoke` | Issuing, connecting or revoking credentials and AI assistants is done by the owner in the Sedra app. |
| `POST ai/connections/[id]` | Issuing, connecting or revoking credentials and AI assistants is done by the owner in the Sedra app. |
| `GET api-clients` | Issuing, connecting or revoking credentials and AI assistants is done by the owner in the Sedra app. |
| `POST api-clients` | Issuing, connecting or revoking credentials and AI assistants is done by the owner in the Sedra app. |
| `POST api-clients/[id]/revoke` | Issuing, connecting or revoking credentials and AI assistants is done by the owner in the Sedra app. |
| `GET storefront-key` | Issuing, connecting or revoking credentials and AI assistants is done by the owner in the Sedra app. |
| `POST domains/[id]/primary` | Changing the primary domain or removing a domain affects the live website address; owner action in the Sedra app. |
| `POST domains/[id]/remove` | Changing the primary domain or removing a domain affects the live website address; owner action in the Sedra app. |
| `GET experience` | Sedra app screen configuration; not a business operation. |
| `POST marketplace/operator/listings/[id]/moderate` | Marketplace operator decisions (admitting, suspending, moderating sellers) are made by people in the Sedra app. |
| `POST marketplace/operator/participants/[id]/decide` | Marketplace operator decisions (admitting, suspending, moderating sellers) are made by people in the Sedra app. |
| `POST marketplace/operator/participants/[id]/suspend` | Marketplace operator decisions (admitting, suspending, moderating sellers) are made by people in the Sedra app. |
| `POST modules/[module]` | Switching business features on or off is an owner decision in the Sedra app. |
| `POST payments/accounts` | Payment gateway credentials and activation are owner actions in the Sedra app; secrets never reach AI. |
| `POST payments/accounts/[id]` | Payment gateway credentials and activation are owner actions in the Sedra app; secrets never reach AI. |
| `POST payments/accounts/[id]/disable` | Payment gateway credentials and activation are owner actions in the Sedra app; secrets never reach AI. |
| `POST payments/accounts/[id]/enable` | Payment gateway credentials and activation are owner actions in the Sedra app; secrets never reach AI. |
| `POST payments/accounts/[id]/remove` | Payment gateway credentials and activation are owner actions in the Sedra app; secrets never reach AI. |
| `POST payments/accounts/[id]/verify` | Payment gateway credentials and activation are owner actions in the Sedra app; secrets never reach AI. |
| `GET payments/records/[id]/attachment` | Payment receipts are private documents downloaded by authorized staff in the Sedra app. |
| `POST website/address` | Changing the free sedra.one address changes the public URL; owner action in the Sedra app. |
| `GET orders/[id]/location-shares` | Shared location links reveal a customer's address; they are created and managed by people in the Sedra app. |
| `POST orders/[id]/location-shares` | Shared location links reveal a customer's address; they are created and managed by people in the Sedra app. |
| `POST orders/[id]/location-shares/[share]/revoke` | Shared location links reveal a customer's address; they are created and managed by people in the Sedra app. |
| `POST verification` | Business verification (licence details, authority, legal declaration, private documents, submission) is completed by the business owner in the Sedra app; AI can read the status with business.verification.status. |
| `POST verification/documents` | Business verification (licence details, authority, legal declaration, private documents, submission) is completed by the business owner in the Sedra app; AI can read the status with business.verification.status. |
| `POST verification/documents/[id]/link` | Business verification (licence details, authority, legal declaration, private documents, submission) is completed by the business owner in the Sedra app; AI can read the status with business.verification.status. |
| `POST verification/submit` | Business verification (licence details, authority, legal declaration, private documents, submission) is completed by the business owner in the Sedra app; AI can read the status with business.verification.status. |
