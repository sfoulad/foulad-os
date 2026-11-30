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

## 3. Catalogue

### 3.1 Khalid (manager): management, performance, coordination, approvals, risk, strategy

#### `manager.daily_briefing@1` · Daily business briefing
- **Purpose**: one morning summary per business day: yesterday's sales, open orders, bookings today, pending
  approvals, stock alerts. **Benefit**: the owner starts the day with real numbers, without opening several screens.
- **Triggers**: relative deadline, `next_run_at` = next business day at `briefing_time` in business time. Each
  completed run creates the next deadline. Skipped on days with no activity since the last briefing.
- **Needs**: `reports.daily_briefing` (EXISTS), `approvals.list`, dashboard attention items; no integration.
- **Class** deterministic · **Authority** observe · **Prio** P0 · **Cov** EXISTS (capability exists; the skill
  schedules and delivers it)
- **Config**: `briefing_time (time_of_day, 07:00)`, `skip_quiet_days (boolean, true)`, `include_bookings (boolean, true)`
- **Approval/escalation**: none.
- **Outputs**: a briefing record (memory entry, kind context) and a link to the brief.
- **Dedupe**: `manager.daily_briefing:<local_date>` · **Fail**: report error → run `failed`, no partial briefing.
- **Notify**: workforce / passive / `tpl.manager.daily_briefing.ready`
- **Office**: queued (waiting for the time) → started → completed (reading animation).
- **Audit**: figures and their source report ids.

#### `manager.weekly_review@1` · Weekly or monthly performance review
- **Purpose**: the review pack per `review_cadence`. **Benefit**: a regular look at objectives and KPIs.
- **Triggers**: relative deadline from the business's last completed period (EXISTS job logic, moved into the skill
  runner).
- **Needs**: `memory.reviews.prepare` (EXISTS), KPI measurement (EXISTS).
- **Class** deterministic · **Authority** prepare · **Prio** P1 · **Cov** EXISTS
- **Config**: `cadence (enum weekly|monthly|off, weekly)`
- **Approval/escalation**: a manager completes the review (`memory.reviews.complete`).
- **Outputs**: review pack; notification to managers and owners.
- **Dedupe**: `manager.weekly_review:<period_start>` · **Fail**: retried as idempotent (unique per period).
- **Notify**: workforce / active / `tpl.manager.review.ready`
- **Office**: queued → started → completed (deliver one-shot to the manager's desk).
- **Audit**: period, measured KPIs.

#### `manager.approval_expiry_watch@1` · Approval about to expire
- **Purpose**: warn once before a pending approval expires. **Benefit**: no AI or assistant proposal is lost silently.
- **Triggers**: `foulad.approval.created` → deadline `expires_at - expiry_lead`. At the deadline: still pending
  and not viewed in the last 2 hours (core §7.1).
- **Needs**: `approvals.list`; ADDITIVE `viewed_at` on the approval request (core §7.1).
- **Class** deterministic · **Authority** observe · **Prio** P0 · **Cov** NEW (needs the viewed fields)
- **Config**: `expiry_lead (duration, 2h)`
- **Approval/escalation**: escalates to owners if the approver role is manager and no manager is reachable.
- **Outputs**: one notification; nothing changes on the approval.
- **Dedupe**: `approval_expiring:<approval_id>` · **Fail**: skipped if already decided.
- **Notify**: approvals / time_sensitive / `tpl.manager.approval.expiring` (specialist per capability routing)
- **Office**: queued (until deadline) → completed; the specialist shows needsMerchant while the approval is pending.
- **Audit**: approval id, viewed_at checked.

#### `manager.approval_backlog@1` · Pending approvals digest
- **Purpose**: one digest when pending approvals pile up. **Benefit**: decisions are not left waiting.
- **Triggers**: event `foulad.approval.created`; condition: pending count >= `backlog_threshold` or the oldest is
  older than `max_age`.
- **Needs**: `approvals.list`.
- **Class** deterministic · **Authority** observe · **Prio** P1 · **Cov** REUSE
- **Config**: `backlog_threshold (integer, 5, 1-50)`, `max_age (duration, 24h)`
- **Approval/escalation**: none.
- **Outputs**: digest grouped by specialist.
- **Dedupe**: `manager.approval_backlog:<local_date>` · **Fail**: no digest.
- **Notify**: approvals / active / `tpl.manager.approvals.backlog`
- **Office**: started → completed.
- **Audit**: approval ids included.

#### `manager.workforce_health@1` · Workforce run monitor
- **Purpose**: report skill runs that failed, stalled or disconnected. **Benefit**: automation errors are seen and
  fixed (benchmark: workflow error alerts).
- **Triggers**: events `assignment_failed`, `assignment_stalled`, `assignment_disconnected` (EXISTS, PR #45).
- **Needs**: `office.feed`, `office.assignments.retry` (people only).
- **Class** deterministic · **Authority** observe · **Prio** P0 · **Cov** REUSE
- **Config**: `notify_on_failed (boolean, true)`, `notify_on_stalled (boolean, true)`
- **Approval/escalation**: a person retries or cancels; never automatic.
- **Outputs**: notification with the affected run and its last step.
- **Dedupe**: `workforce_health:<assignment_id>:<state>` · **Fail**: none (observe only).
- **Notify**: workforce / active / `tpl.manager.workforce.issue`
- **Office**: the affected specialist shows failed/stalled (EXISTS); this skill only notifies.
- **Audit**: run id, state, state_since.

#### `manager.objective_pace_watch@1` · Objective pace
- **Purpose**: tell the owner when an active objective falls behind its expected pace. **Benefit**: early
  correction.
- **Triggers**: events `payment_received`, `order_placed` (debounced to one evaluation per business per hour);
  condition: progress < expected pace − `tolerance`, crossing (fires once per crossing).
- **Needs**: `memory.objectives.progress` (EXISTS KPI measurement).
- **Class** deterministic · **Authority** recommend · **Prio** P1 · **Cov** REUSE
- **Config**: `tolerance (percentage, 10)`
- **Approval/escalation**: recommendations are accepted or rejected by a person (EXISTS).
- **Outputs**: a recommendation linked to the objective.
- **Dedupe**: `objective_pace:<objective_id>:<week>` · **Fail**: KPI unavailable → skipped.
- **Notify**: workforce / active / `tpl.manager.objective.behind`
- **Office**: started → completed.
- **Audit**: measured value, expected value, formula.

#### `manager.sales_anomaly_watch@1` · Sales anomaly
- **Purpose**: detect an unusual drop or spike in daily sales against a moving average (statistics, not AI).
  **Benefit**: notices a broken checkout or a viral product the same day.
- **Triggers**: relative deadline at `check_time` business time each day there was any activity in the last 14
  days; condition: |today − 28-day same-weekday mean| > `sigma` x std.
- **Needs**: `reports.sales_summary`.
- **Class** deterministic · **Authority** observe · **Prio** P2 · **Cov** REUSE
- **Config**: `sigma (decimal, 2.5, 1-5)`, `check_time (time_of_day, 14:00)`
- **Approval/escalation**: none.
- **Outputs**: alert with the figures.
- **Dedupe**: `sales_anomaly:<local_date>` · **Fail**: insufficient history (< 4 weeks) → skipped.
- **Notify**: workforce / active / `tpl.manager.sales.anomaly`
- **Office**: started → completed.
- **Audit**: series used, mean, std.

#### `manager.large_order_review@1` · Large order review
- **Purpose**: flag orders above an amount or quantity threshold, and optionally hold fulfilment for a manager's
  look. **Benefit**: protects against costly mistakes and fraud (benchmark: flag large orders).
- **Triggers**: `order.placed`; condition: total >= `amount_threshold` or any line quantity >= `qty_threshold`.
- **Needs**: `orders.get`; a fulfilment hold uses an order note and an assignment for sales (no Medusa hold state).
- **Class** deterministic · **Authority** prepare (hold = approval_required) · **Prio** P1 · **Cov** REUSE
- **Config**: `amount_threshold (decimal, 200 BHD)`, `qty_threshold (integer, 20)`, `request_hold (boolean, false)`
- **Approval/escalation**: hold release by a manager.
- **Outputs**: note on the order, a sales assignment "review before fulfilment".
- **Dedupe**: `large_order:<order_id>` · **Fail**: order not found → skipped.
- **Notify**: orders / active / `tpl.manager.order.large`
- **Office**: queued → completed.
- **Audit**: thresholds and values.

#### `manager.setup_readiness@1` · Business setup readiness
- **Purpose**: guide the owner through incomplete setup (verification, payments, delivery options, website).
  **Benefit**: faster time to first sale.
- **Triggers**: events on the business (`business.profile.update`, payment account changes, website publish);
  condition: `business.setup.status` has open steps; relative deadline of 2 days after the last progress.
- **Needs**: `business.setup.status`.
- **Class** deterministic · **Authority** recommend · **Prio** P2 · **Cov** REUSE
- **Config**: `reminder_after (duration, 2d)`
- **Approval/escalation**: none.
- **Outputs**: next-step recommendation.
- **Dedupe**: `setup_readiness:<step>` · **Fail**: none.
- **Notify**: workforce / passive / `tpl.manager.setup.next_step`
- **Office**: queued → completed.
- **Audit**: open steps.

#### `manager.policy_guard@1` · Policy guard
- **Purpose**: check proposed changes (discounts, prices, publishing) against the business's active policies before
  approval. **Benefit**: consistent decisions.
- **Triggers**: `foulad.approval.created` for capabilities in scope.
- **Needs**: `memory.policies.check` (EXISTS).
- **Class** deterministic · **Authority** observe · **Prio** P2 · **Cov** REUSE
- **Config**: `scope (choice from capability list, pricing and promotions)`
- **Approval/escalation**: adds a policy warning to the approval preview; a person decides.
- **Outputs**: warning attached to the approval.
- **Dedupe**: `policy_guard:<approval_id>` · **Fail**: policy check unavailable → no warning, logged.
- **Notify**: none (shown in the approval).
- **Office**: completed (no animation for an instant check).
- **Audit**: policy ids evaluated.

#### `manager.handoff_coordinator@1` · Cross-specialist hand-off
- **Purpose**: start the dependent skill run when another completes (for example a reorder report → a purchasing
  approval). **Benefit**: coordinated work without manual steps.
- **Triggers**: dependency (`assignment_completed` of a run another skill depends on).
- **Needs**: registry dependency triggers (core §6.1).
- **Class** deterministic · **Authority** delegated (starts runs only) · **Prio** P2 · **Cov** NEW
- **Config**: none beyond the skills involved.
- **Approval/escalation**: the started run follows its own authority.
- **Outputs**: new run with `depends_on`.
- **Dedupe**: `handoff:<from_assignment_id>:<to_skill>` · **Fail**: target skill disabled → recorded, no run.
- **Notify**: none.
- **Office**: Apple `handover` one-shot on the real `assignment_completed` event.
- **Audit**: both run ids.

#### `manager.strategic_insights@1` · Monthly strategic insights
- **Purpose**: a short narrative of what changed and three recommendations, from the monthly review pack.
  **Benefit**: strategic perspective for an owner without an analyst.
- **Triggers**: dependency on `manager.weekly_review@1` completing a monthly period.
- **Needs**: review pack, native AI (internal test business first).
- **Class** AI (fallback: the deterministic pack with rule-based highlights) · **Authority** recommend · **Prio** P3
  · **Cov** REUSE
- **Config**: `enabled (boolean, false)`
- **Approval/escalation**: the run's approval threshold (EXISTS, $0.25); recommendations decided by people.
- **Outputs**: narrative and recommendations (`memory.recommendations.propose`).
- **Dedupe**: `strategic_insights:<period>` · **Fail**: budget denied → fallback highlights.
- **Notify**: workforce / passive / `tpl.manager.insights.ready`
- **Office**: started → in_progress (heartbeats) → completed.
- **Audit**: AI run id, cost, fallback used.

### 3.2 Sara (sales): sales, orders, bookings, fulfilment, delivery, pickup, exceptions

#### `sales.new_order_check@1` · New order check
- **Purpose**: on every new order, check what could block it: delivery address completeness, payment status,
  stock reservation, delivery option. **Benefit**: problems found at order time, not at packing time.
- **Triggers**: `order.placed`.
- **Needs**: `orders.get`, `orders.delivery_location.get`, `inventory.levels.list`.
- **Class** deterministic · **Authority** observe · **Prio** P0 · **Cov** REUSE
- **Config**: `check_address (boolean, true)`, `check_stock (boolean, true)`
- **Approval/escalation**: creates a sales assignment when a check fails.
- **Outputs**: pass (no notification) or an assignment with the exact blocker.
- **Dedupe**: `new_order_check:<order_id>` · **Fail**: retried (idempotent read), then failed.
- **Notify**: orders / active / `tpl.sales.order.issue` (only on a failed check)
- **Office**: completed on pass; blocked with the note when something is missing.
- **Audit**: checks and results.

#### `sales.preparation_deadline@1` · Preparation deadline
- **Purpose**: make sure orders and bookings are prepared in time (core §6.5).
- **Triggers**: `order.placed` → deadline `placed + prep_window`; `foulad.booking.status_changed` to confirmed →
  deadline `starts_at − booking_lead`. Stopped by `order.fulfillment_created` or check-in.
- **Needs**: `orders.get`, `bookings.get`.
- **Class** deterministic · **Authority** observe · **Prio** P0 · **Cov** NEW (deadline dispatch)
- **Config**: `prep_window (duration, 24h)`, `booking_lead (duration, 2h)`
- **Approval/escalation**: none.
- **Outputs**: reminder; paper stacks (EXISTS attention item).
- **Dedupe**: `prep_deadline:<order_or_booking_id>` · **Fail**: cancelled order → cancelled run.
- **Notify**: orders / active / `tpl.sales.prep.due`
- **Office**: queued (deadline) → completed; the open order is shown as paper stacks, not as typing.
- **Audit**: deadline, stop event.

#### `sales.fulfilment_backlog@1` · Fulfilment backlog
- **Purpose**: one alert when unfulfilled orders cross a threshold. **Benefit**: capacity problems seen early.
- **Triggers**: `order.placed`, `order.fulfillment_created`; condition: unfulfilled count crosses
  `backlog_threshold` upward (once per crossing).
- **Needs**: dashboard attention `unfulfilled_orders` (EXISTS).
- **Class** deterministic · **Authority** observe · **Prio** P1 · **Cov** REUSE
- **Config**: `backlog_threshold (integer, 10)`
- **Approval/escalation**: none.
- **Outputs**: alert with the oldest orders.
- **Dedupe**: `fulfilment_backlog:<episode_start>` · **Fail**: none.
- **Notify**: orders / active / `tpl.sales.backlog`
- **Office**: completed; paper stacks show the count (EXISTS).
- **Audit**: counts.

#### `sales.delivery_confirmation@1` · Delivery confirmation follow-up
- **Purpose**: ask the team to confirm delivery when a shipment has no delivery after N days. **Benefit**: accurate
  order states and faster settlement of cash on delivery.
- **Triggers**: `shipment.created` → deadline `+ confirm_after`; stopped by `delivery.created`.
- **Needs**: `orders.get`, `orders.delivery.mark_delivered` (a person or delegated).
- **Class** deterministic · **Authority** prepare · **Prio** P1 · **Cov** REUSE
- **Config**: `confirm_after (duration, 3d)`
- **Approval/escalation**: marking delivered is done by a person (or delegated by the owner).
- **Outputs**: assignment "confirm delivery" with the order.
- **Dedupe**: `delivery_confirm:<fulfillment_id>` · **Fail**: order cancelled → cancelled.
- **Notify**: orders / active / `tpl.sales.delivery.confirm`
- **Office**: queued → waiting for the person (assignment todo).
- **Audit**: shipment and delivery event ids.

#### `sales.courier_tracking@1` · Courier tracking sync
- **Purpose**: update delivery status from the courier and flag delays. **Benefit**: proactive delay handling.
- **Triggers**: courier webhook events.
- **Needs**: a courier integration with tracking numbers and webhooks.
- **Class** deterministic · **Authority** observe · **Prio** P2 · **Cov** BLOCKED (no courier integration or
  tracking data in Core)
- **Config**: `delay_after (duration, 2d)`
- **Approval/escalation**: none.
- **Outputs**: delivery state updates, delay alerts.
- **Dedupe**: `tracking:<tracking_number>:<status>` · **Fail**: webhook verification failure → rejected.
- **Notify**: orders / active / `tpl.sales.delivery.delayed`
- **Office**: carrying/handover one-shots on real tracking events.
- **Audit**: courier event ids.

#### `sales.pickup_ready@1` · Ready for pickup
- **Purpose**: tell the customer an order is ready for pickup. **Benefit**: fewer calls and faster collection.
- **Triggers**: `order.fulfillment_created` with a pickup delivery option.
- **Needs**: a customer channel (email, SMS or WhatsApp) with transactional consent; `delivery.options.list`.
- **Class** deterministic · **Authority** approval_required (external communication) · **Prio** P2 · **Cov**
  BLOCKED (no active customer messaging channel: email adapter inactive, no SMS or WhatsApp provider)
- **Config**: `send_automatically (boolean, false)`, `pickup_window (duration, 3d)`
- **Approval/escalation**: per message until the owner delegates it.
- **Outputs**: customer message (template), reminder at the end of the window.
- **Dedupe**: `pickup_ready:<fulfillment_id>` · **Fail**: channel unavailable → assignment for the team to call.
- **Notify**: orders / passive / `tpl.sales.pickup.sent`
- **Office**: waiting_approval → completed.
- **Audit**: message template id and recipient channel (no message body with personal data).

#### `sales.booking_reminders@1` · Booking reminders (team)
- **Purpose**: remind staff of upcoming appointments. **Benefit**: fewer missed appointments.
- **Triggers**: booking confirmed → deadline `starts_at − lead` (replaces the polling job with deadlines).
- **Needs**: `bookings.get` (EXISTS job `booking-reminders`).
- **Class** deterministic · **Authority** delegated (team notifications only) · **Prio** P0 · **Cov** EXISTS
- **Config**: `lead (duration, 1h)`
- **Approval/escalation**: none.
- **Outputs**: staff notification.
- **Dedupe**: `booking_reminder:<booking_id>:<lead>` · **Fail**: booking cancelled → cancelled.
- **Notify**: bookings / active / `tpl.sales.booking.upcoming`
- **Office**: queued → completed.
- **Audit**: booking id.

#### `sales.order_exception_watch@1` · Order exceptions
- **Purpose**: open a sales task for every order exception: edit requested, claim, exchange, cancelled fulfilment.
  **Benefit**: no exception is forgotten.
- **Triggers**: `order-edit.requested`, `order.claim_created`, `order.exchange_created`, `order.fulfillment_canceled`.
- **Needs**: `orders.get`.
- **Class** deterministic · **Authority** observe · **Prio** P1 · **Cov** REUSE
- **Config**: `include_edits (boolean, true)`
- **Approval/escalation**: none.
- **Outputs**: assignment per exception.
- **Dedupe**: `order_exception:<order_id>:<event>:<event_id>` · **Fail**: none.
- **Notify**: orders / active / `tpl.sales.order.exception`
- **Office**: queued (todo for the team) → completed when resolved.
- **Audit**: event ids.

#### `sales.cancellation_request@1` · Customer cancellation request
- **Purpose**: prepare the decision on a customer's cancellation request. **Benefit**: fast, consistent answers.
- **Triggers**: `foulad.customer.request` with kind cancel.
- **Needs**: `orders.get`, `orders.cancel` (approval for AI; people decide).
- **Class** deterministic · **Authority** approval_required · **Prio** P0 · **Cov** REUSE
- **Config**: `auto_prepare (boolean, true)`
- **Approval/escalation**: a manager approves or rejects; reminder at 24 hours.
- **Outputs**: an approval request to cancel, with order state and refund implications.
- **Dedupe**: `cancel_request:<order_id>:<request_id>` · **Fail**: order already shipped → assignment with the
  reason, no approval.
- **Notify**: orders / active / `tpl.sales.cancel.requested`
- **Office**: waiting_approval → completed or cancelled.
- **Audit**: request id, decision.

#### `sales.booking_no_show@1` · No-show follow-up
- **Purpose**: record no-shows and recommend a deposit policy when they repeat. **Benefit**: fewer lost slots.
- **Triggers**: `foulad.booking.status_changed` to `no_show`; condition: customer no-shows >= `repeat_threshold`
  in 90 days.
- **Needs**: `bookings.list`, `customers.notes.update`.
- **Class** deterministic · **Authority** recommend · **Prio** P2 · **Cov** REUSE
- **Config**: `repeat_threshold (integer, 2)`
- **Approval/escalation**: policy recommendation decided by a person.
- **Outputs**: note on the customer (business-private), recommendation.
- **Dedupe**: `no_show:<booking_id>` · **Fail**: none.
- **Notify**: bookings / passive / `tpl.sales.booking.no_show`
- **Office**: completed.
- **Audit**: booking ids counted.

#### `sales.vendor_fulfilment_sla@1` · Marketplace vendor SLA
- **Purpose**: for marketplace operators, flag vendor shares not fulfilled within the SLA. **Benefit**: protects
  the marketplace's service level.
- **Triggers**: `order.placed` (vendor shares created) → deadline `+ vendor_sla`; stopped by fulfilment.
- **Needs**: `marketplace.vendor_orders.list`.
- **Class** deterministic · **Authority** observe · **Prio** P2 · **Cov** REUSE
- **Config**: `vendor_sla (duration, 48h)`
- **Approval/escalation**: repeated breaches → recommendation to the operator.
- **Outputs**: alert per late vendor share.
- **Dedupe**: `vendor_sla:<vendor_order_id>` · **Fail**: none.
- **Notify**: orders / active / `tpl.sales.vendor.late`
- **Office**: queued → completed.
- **Audit**: vendor order ids.

#### `sales.daily_demand_outlook@1` · Tomorrow's demand outlook
- **Purpose**: estimate tomorrow's orders and bookings from moving averages and confirmed bookings, with an optional
  short narrative. **Benefit**: staffing and preparation planned ahead.
- **Triggers**: dependency on `manager.daily_briefing@1`.
- **Needs**: `reports.sales_summary`, `bookings.calendar`.
- **Class** hybrid (statistics; optional AI narrative; fallback: the table) · **Authority** observe · **Prio** P3 ·
  **Cov** REUSE
- **Config**: `include_narrative (boolean, false)`
- **Approval/escalation**: AI step under the approval threshold and budget.
- **Outputs**: outlook table (and narrative).
- **Dedupe**: `demand_outlook:<local_date>` · **Fail**: fallback table.
- **Notify**: workforce / passive / `tpl.sales.outlook.ready`
- **Office**: started → completed.
- **Audit**: averages used, AI run id if any.
