# Sedra Living Workforce: e-commerce skill catalogue (planning only)

Status: **architecture and catalogue only. No implementation.** This extends `living-workforce-core.md` (PR #47).
It uses that proposal's registry, runs-as-assignments, outbox and subscriber, run log, identities and notification
contract, and PR #45's assignment lifecycle, permissions, approvals, budget controls and activity feed. Nothing here
creates a competing system. Every skill is event- or condition-driven, with relative deadlines created dynamically
as `next_run_at` on its run. There is no fixed cron.

Ownership:
- **Core** owns the skill registry, specialist identities, event processing, execution, permissions and state.
- **Sedra-Apple** owns the native workspaces, skill discovery and the configuration UI, execution history,
  notifications and the Office presentation.

Premium and professional, never a game: POLICY §2a, `sedra-apple-development`, `sedra-living-office`.

## 1. Benchmark

Public documentation read on 2026-11-30 (no paid calls). Medusa material is read from the local docs in this
repository (`www/apps/resources/app/recipes/commerce-automation`, `www/apps/book/app/learn/fundamentals/
events-and-subscribers`).

| Source | Established capabilities | What Sedra takes from it |
| --- | --- | --- |
| Shopify Flow (product page and workflow examples) | Trigger → condition → action model; conditions that compare with prior values so a workflow fires only when a threshold is first crossed; templates. Examples: low-stock alerts, hide or republish by inventory, demand for out-of-stock items, flag large quantities, fulfillment holds, risk-based capture or cancel and restock, payment reminders on or after the due date, abandoned checkout recovery, welcome discounts, post-purchase follow-ups, lifetime-spend tiers, large-discount alerts, alerts on negative reviews, alerts on workflow errors | Threshold-crossing semantics (fire once per episode); payment reminders; holds on risky or large orders; error-monitoring skill; templates as starter skills |
| Klaviyo flows | Flows triggered by list, segment, metric (e.g. order placed), date property, price drop or low inventory; time delays; branching; profile filters; smart sending (frequency control); statuses draft / manual / live; recipient activity "waiting / needs review"; welcome, abandoned cart, post-purchase, win-back and birthday flows | Relative delays as deadlines; frequency control (Sedra dedupe and quiet hours); "needs review" maps to approval_required; marketing flows gated on consent |
| Gorgias (help centre landing page returned no text; product features page read) | One inbox across email, chat, SMS, WhatsApp and social; ticket routing and assignment; order actions inside the conversation (cancel, discount); an AI agent for routine tickets with hand-off to people; revenue attribution | Support skills need a support inbox Sedra does not have (BLOCKED); order actions stay approvals; AI drafts replies only with a person's approval |
| Medusa commerce automation recipe | Event subscribers and scheduled jobs; restock notifications from product and inventory events; automated customer notifications for orders, returns and exchanges through the Notification Module; third-party ticketing through custom modules and workflows | Subscribe to Medusa events (verified below); notifications through Sedra's push and inbox (the email provider is inactive) |
| Medusa events and subscribers | Asynchronous subscribers per event, outside the original flow; payloads carry ids; the list of emitted events | The Living Workforce dispatcher consumes these through the continuity-log outbox |
| Stripe payments features | Payment methods; Radar fraud scores and rules; automated dispute handling; full and partial refunds; payouts and reconciliation reports; smart retries for failed recurring payments; accounting integrations | Reconciliation and settlement monitoring skills; fraud and risk signals are BLOCKED until a live provider gives them; no automatic retries of charges (owner rule) |
| Odoo reordering rules | Min/max on forecasted stock; automatic or manual trigger; vendor lead time and horizon days; quantity multiples; preferred vendor; a replenishment report listing what to reorder now | Reorder point = statistics (velocity x lead time + safety stock), not AI; a replenishment report skill; purchase orders BLOCKED (no supplier or purchasing data) |

Contracts published from this catalogue use Sedra names only.

## 2. Conventions

### 2.1 Event sources (verified against the code)

Medusa events below are declared in `packages/core/utils/src/core-flows/events.ts` **and** emitted by
`packages/core/core-flows`, checked in this repository:

- **Orders:** `order.placed`, `order.updated`, `order.canceled`, `order.completed`, `order.fulfillment_created`,
  `order.fulfillment_canceled`, `order.return_requested`, `order.return_received`, `order.claim_created`,
  `order.exchange_created`, `order-edit.requested`.
- **Shipping:** `shipment.created`, `delivery.created`.
- **Payments:** `payment.captured`, `payment.refunded`.
- **Carts and customers:** `cart.created`, `cart.updated`, `customer.created`, `customer.updated`.
- **Inventory:** `inventory-level.created`, `inventory-level.updated`, `inventory-item.*`, `reservation-item.*`.
- **Catalogue and promotions:** `product.updated`, `product-variant.updated`, `promotion.*`, `price-list.*`.

Sedra events (emitted by Core today): `foulad.approval.created`, `foulad.booking.status_changed`,
`foulad.customer.request` (cancel or return request from a customer account), `foulad.application.*`. Living
Office activity rows: `order_placed`, `order_fulfilled`, `payment_received`, `refund`, `assignment_*`,
`recommendation_*`, `review_*`.

**Not emitted anywhere** (marked where a skill needs them):
- payment failure / authorisation failure (no `payment.failed` event; live gateways are off);
- cart abandonment (no event; derived as a deadline after `cart.updated` with no `order.placed`);
- offline payment recorded by Sedra (`payments.record`; no event today: NEW activity row);
- support ticket events, review events, courier tracking events, purchase order or supplier events (no such modules).

### 2.2 Field legend (every skill block uses these lines)

- **Id**: `specialist_area.skill@major`; runs pin the version (core §6.1).
- **Class**:
  - `deterministic` uses rules, templates, queries and statistics only;
  - `hybrid` is deterministic with one optional AI step that has a deterministic fallback;
  - `AI` means the main value needs judgement, and it still has a deterministic fallback.
- **Authority** (default; merchants can lower it, and raise it only within delegation):
  - `observe` records and informs;
  - `recommend` proposes a recommendation (`memory.recommendations.propose`);
  - `prepare` drafts the action or record for a person;
  - `approval_required` requests the action through the existing approval flow;
  - `delegated` executes within the specialist's delegated capabilities without a per-action approval.
- **Config**: only the eight native parameter types of core §6.1.1. Each entry is `name (type, default)`.
- **Dedupe**: the open-run dedupe key (core §5.3). **Fail**: the safe failure mode.
- **Notify**: `category / urgency / template id`. Urgency follows core §7.1: `time_sensitive` only for payment
  failures, approvals about to expire and stock-outs of selling items.
- **Office**: the lifecycle states the run shows. Each state maps to real work. A run waiting for a deadline is
  `queued` with `next_run_at`, never "working".
- **Audit**: the run log (core §6.3) always records the inputs, decision, outputs and cost. Only extras are listed.
- **Prio / Cov**:
  - Priority P0-P3.
  - Coverage `EXISTS` (the behaviour exists today; the skill wraps it), `REUSE` (built from existing capabilities
    and events), `NEW` (new Core logic, no external dependency), `BLOCKED` (needs a missing capability, named).

High-impact actions are `approval_required` by default, with these safeguards: amount and recipient in the
approval preview, the per-business cap, and an audit trail. High-impact here means spending, refunds, external
customer communication, pricing and customer data. Deterministic skills keep running when AI credits are
exhausted; only AI steps are gated, and they fall back.
