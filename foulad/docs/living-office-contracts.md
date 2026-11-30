# Living Office: Core contracts for Sedra-Apple

Status: **implemented on branch `feat/living-office-core`, not merged, not deployed.** Nothing here is live on
api.sedra.one. Shipping needs an independent review and an owner-approved release. Until then Sedra-Apple builds
against this document and the unit tests, never against production.

Contract authority: Sedra-Apple's approved skill `sedra-living-office` (1.2.0) and the contract Sedra-Apple
confirmed on 2026-11-30 (states, feed fields, retry, ai-usage, rollout, budget isolation). Core implements it on its
**existing** assignment model (`memory.assignments.*`, table `foulad_business_assignment`) and continuity log
(`memory.activity.list`, table `foulad_business_activity`), extended additively. There is one model: no parallel
assignment table and no agent table. Specialists are a view over Core records.

Related: `docs/native-ai-execution.md` (budget, ledger, suspension), `docs/ai-business-partner.md` (business
memory), `lib/foulad/stable-cursor.ts` (cursors), `lib/foulad/office.ts` and `lib/foulad/capabilities/office.ts`
(implementation), `__tests__/living-office.unit.spec.ts` (the contract as tests).

## 1. Principles

- **Genuine activity only.** Every feed event is a row Core wrote when the change happened (an assignment created,
  started, completed, a condition detected by Core, a skipped schedule). Core never synthesises filler, never
  invents progress and never animates an assistant that is not executing. Heartbeats are liveness only and never
  appear as events.
- **Three execution modes, one model.** External MCP assistants (`assistant`), Sedra's native AI (`sedra_ai`) and
  deterministic Core workflows (`scheduled_workflow`) share the same assignments, specialist identities,
  permissions, business memory and audit trail. People's own tasks use the same table but are not Office events.
- **Core is the source of truth** for `stalled`, `disconnected` and `long_running`. The app never derives them; its
  30-minute safety net applies only when Core omits a state.
- **The AI budget only gates `sedra_ai` work.** When the native AI budget is suspended or exhausted, only work funded
  by Sedra's native AI credits stops (creation, retry, running). External assistants and workflows keep running and
  reporting normally; `ai-usage.state` never blocks them.
- **Rollout.** `capabilities.assign_work` is `false` everywhere except authorised internal test businesses
  (allow-list + test business + both kill switches; see native-ai-execution.md §5).

## 2. Data model additions (additive)

`foulad_business_assignment` (generated migration `Migration20261130060749`), all nullable or defaulted:

| Field | Type | Meaning |
| --- | --- | --- |
| `specialist` | text | Specialist key (§4). Null for work not given to a specialist (legacy rows). |
| `kind` | text | `general`, `report`, `fulfilment`, `briefing`, `review` (drives reading/packing animations). |
| `lifecycle` | enum | Stored lifecycle: `queued`, `started`, `in_progress`, `waiting_approval`, `blocked`, `failed`, `completed`, `cancelled`. |
| `execution_mode` | text | `person`, `external_assistant`, `sedra_ai`, `workflow`. Null rows derive it from `executor`. |
| `collaborators` | json | Other specialist keys working on it (meeting). |
| `schedule` | json | `{ at }` once or `{ rrule }` recurring, plus `timezone` (IANA). |
| `next_run_at` | timestamptz | Next occurrence (database time). |
| `recurrence_of` | text | For an occurrence: the recurring assignment it came from. |
| `last_report_at` | timestamptz | Last report or heartbeat from the executor (database time). Exposed as `last_heartbeat_at`. |
| `started_at` | timestamptz | When the executor reported `started`. |
| `expected_minutes` | integer | Expected duration, reported with `started`; otherwise the kind's default. |
| `lease_owner`, `lease_expires_at` | text, timestamptz | Worker lease for `sedra_ai` and `workflow` executions. |
| `condition`, `condition_at` | text, timestamptz | Condition Core last recorded (`stalled`, `disconnected`, `long_running`), once per episode. |
| `retry_count` | integer | Retries a person requested. |

Other additions: `foulad_business_activity.entity_type` gains `alert`; `foulad_business_workspace_settings` gains
`office` (json: personalisation); business-memory timestamps are written by the database (trigger
`foulad_stamp_db_time`, see §6). New module `ai-execution` (ledger and control): native-ai-execution.md.

### Mapping onto the existing status (one model, old clients keep working)

`status` (todo / in_progress / blocked / done / cancelled) stays the compatible summary that `memory.assignments.*`,
the brief and existing clients read. Every lifecycle write also writes the mapped status:

| lifecycle | status | Note |
| --- | --- | --- |
| queued | todo | |
| started | in_progress | |
| in_progress | in_progress | |
| waiting_approval | blocked | `blocker` = "Waiting for your approval" (or the executor's note); the approval is in `refs`. |
| blocked | blocked | `blocker` required. |
| failed | blocked | `blocker` = failure note. A failure shows as blocked with a blocker note to old clients (consolidation decision C1). |
| completed | done | `completed_at`, `progress` 100. |
| cancelled | cancelled | |

Reading rule (`lifecycleOf`): if the stored lifecycle maps to the stored status, it is used; otherwise (a row
written before the Living Office, or a later status change through `memory.assignments.save`) the lifecycle is
derived from the status (todo→queued, in_progress→in_progress, blocked→blocked, done→completed,
cancelled→cancelled). `memory.assignments.save` also rewrites `lifecycle` whenever it changes `status`.

## 3. App-facing states (exact strings)

`state` is exactly one of: `queued`, `started`, `in_progress`, `waiting_approval`, `blocked`, `failed`,
`completed`, `stalled`, `disconnected`, `long_running`, `cancelled` (the app accepts and ignores `cancelled`).

`state` = a Core-derived condition while the assignment is running, else the stored lifecycle.

### Heartbeat and execution conditions

Heartbeat timeout: **5 minutes by default**, configurable with `SEDRA_OFFICE_HEARTBEAT_TIMEOUT_MIN` (1-60). Worker
lease for `sedra_ai` and `workflow`: 3 x the timeout (15 minutes by default), renewed by every report or heartbeat.
Expected duration when not reported: briefing 10, report 30, review 30, general 60, fulfilment 120 minutes.

Conditions apply only while running (lifecycle `started` or `in_progress`) and never to `person` executions
(people's tasks become overdue instead). Checked in this order:

| State | Rule |
| --- | --- |
| `disconnected` | Positive evidence the executor is gone. External assistant: its AI connection is revoked, disabled or no longer on the business. Sedra AI / workflow: the worker lease expired (no heartbeat for 3 x timeout), or the worker released it on shutdown (`lease_expires_at` = now). |
| `stalled` | No report or heartbeat within the timeout, without evidence of loss. |
| `long_running` | Heartbeats still arrive (within the timeout), but time since `started_at` exceeds the expected duration. |
| `failed` | Terminal error reported by the executor (`failed` with a note). Final for the executor. |
| `completed` | Reported with evidence (a note or refs). |

`state_since` gives the instant the condition began (timeout or lease expiry, or start + expected duration).

Transitions:

- Executor reports (`office.assignment.report`): queued → started | waiting_approval | blocked | failed | completed;
  started/in_progress → heartbeat | progress (→ in_progress) | waiting_approval | blocked | failed | completed;
  waiting_approval/blocked → started | progress | blocked/waiting_approval | failed | completed;
  failed, completed, cancelled → nothing (409 `invalid_transition`; from failed: 409 `retry_requires_person`).
- Any report or heartbeat clears a condition (stalled → its lifecycle again; Core records `resumed_after`).
- A person cancels (any non-final state → cancelled) or retries (§5.4: failed | stalled | disconnected → queued).
- Core's job (every 5 minutes) records each new condition once per episode as an event (`assignment.stalled`,
  `assignment.disconnected`, `assignment.long_running`, origin `system`). The stored lifecycle is not changed.
- **No automatic retries.** Nothing Core does re-runs an assignment. Safe automatic repetition is limited to
  idempotent, cheap steps (native-ai-execution.md §7).

## 4. Specialists

Stable keys shared by every execution mode (proposal, Q1): `manager`, `orders`, `fulfilment`, `finance`, `catalog`,
`bookings`, `marketing`, `customers`. Core's table (`SPECIALISTS` in `office.ts`) gives each one its role names
(en/ar), default display name, usual kinds, the dashboard attention kinds it owns (paper stacks: e.g.
`unfulfilled_orders` → fulfilment, `low_stock`/`out_of_stock` → catalog, `pending_payments` → finance,
`upcoming_bookings` → bookings, `awaiting_offline_payment` → orders) and the notification `data.type` values sent on
its behalf (`order` → orders, `booking` → bookings, `business_review`/`approval`/`application`/`onboarding` →
manager). Commerce-driven pending work keeps coming from `GET /sedra/app/businesses/{t}/dashboard` attention items.

Personalisation: per business, display name (1-24 letters, digits, spaces, `.'-`) and palette indices from fixed
lists (`skin` 0-7, `hair` 0-11, `hair_style` 0-7, `shirt` 0-15, `accessory` 0-7; sizes to confirm, Q4), plus the
seasonal decorations switch. No free colours, no images.

## 5. HTTP contract (field level)

All routes exist at `/sedra/app/businesses/{t}/office/...` and the legacy `/foulad/...` alias, behave identically,
use the app session, and run through the capability pipeline (same scopes, roles, tenancy, idempotency, audit as
MCP). Errors use the standard envelope `{ error: { code, message, details: { reason, ... } } }`.

### 5.1 GET …/office/feed?cursor&limit — `office.feed` (viewer+)

`limit` 1-100 (default 50). Without `cursor`: the most recent events as context (not the full history) and a cursor
positioned after them. `cursor=start`: the full history from the oldest. With a cursor: events strictly after it,
oldest first.

```
{
  as_of,                         // database time, ISO 8601
  business_time: { timezone, local_date, local_time, weekday, period: morning|afternoon|evening|night },
  heartbeat: { timeout_minutes, lease_minutes, expected_minutes_by_kind },
  capabilities: { assign_work, cancel_work, retry_work, personalise, report_progress, view_ai_usage },
  ai_execution: { available, reason },          // reason when unavailable (see native-ai-execution.md)
  ai_usage: { period, state: active|warning|suspended, reason },
  specialists: [{
    key, role: { en, ar }, name /* personalised or null */, default_name: { en, ar }, palette /* or null */,
    assistant: { connected, sedra_ai, external },   // specialist-level desk (empty when !connected)
    attention_kinds, notification_types,
    counts: { queued, active, waiting_approval, blocked, failed, stalled, disconnected, long_running, completed_today, upcoming },
    assignments: [Assignment],                     // open ones, up to 10
    upcoming: [{ id, title, next_run_at, schedule }],
    recent_completed: [{ id, title, completed_at, result_note, refs }]
  }],
  unassigned_open_assignments,                     // open work with no specialist (legacy)
  approvals: { pending, linked_to_assignments },
  seasonal_decorations,
  events: [Event], next_cursor, has_more
}
```

`assign_work` is true only for a manager or owner (a person) of an allow-listed internal test business with native
AI available. `specialists[].assistant.connected` is true when native AI is available or the business has an active
AI connection; it is separate from an assignment's `disconnected` state.

**Assignment**

```
{ id, version, specialist, title, instruction, kind,
  state /* §3 */, state_since, lifecycle, status /* legacy summary */, progress,
  started_at, last_heartbeat_at, expected_duration_s /* when known */, retry_count,
  blocker /* blocked, failed, waiting_approval */,
  execution_mode, source /* assistant | sedra_ai | scheduled_workflow | null for people's tasks */,
  executor, assignee: { type, id }, collaborators, recurring, schedule, next_run_at, recurrence_of,
  priority, due_at, completed_at, result_note, refs, created_by: { type, label }, created_at, updated_at }
```

**Event**

```
{ id, at, type, entity: { type, id }, summary, specialist, state, lifecycle, progress, kind,
  severity /* info|warning */, note, refs,
  source /* commerce_event | scheduled_workflow | assistant | sedra_ai */,
  origin /* system | ai_recommendation | assistant */,
  actor: { type: person|assistant|system, id, label } }
```

- `type`: `assignment.<event>` with event `queued`, `scheduled`, `started`, `progress`, `waiting_approval`,
  `blocked`, `failed`, `completed`, `cancelled`, `retry_requested`, `due`, `stalled`, `disconnected`,
  `long_running`; `alert.<kind>` (e.g. `alert.occurrence_skipped`); `recommendation.*`, `review.*`, `plan.*`,
  `decision.*` written by assistants, Sedra AI or Core jobs.
- `source` is the work stream: an assignment event takes its assignment's stream (a person cancelling Sedra AI
  work is a `sedra_ai` event with `actor.type` person); other records take the writer's stream (Sedra AI →
  `sedra_ai`, external assistant → `assistant`, Core job → `scheduled_workflow`). Records outside these streams
  (people's own tasks, memory edits) are not Office events; they stay in `memory.activity.list`. A page can
  therefore hold fewer events than `limit`: keep paging while `has_more` is true.
- `origin`: `ai_recommendation` for recommendations not written by a person; `assistant` for events written by an
  external assistant or Sedra AI; `system` otherwise (Core jobs, alerts, people's actions in the app). The app treats
  unknown values as an assistant, never as Sedra.
- `commerce_event` is reserved: Core does not emit commerce events into this feed yet (Q6).

**Ordering and cursor semantics** (same stable cursor as the Business Partner brief, `stable-cursor.ts`): events are
ordered by (database timestamp, id); `next_cursor` is opaque; a page returns events strictly after the cursor's
pair; ties are broken by id in byte order; the watermark stays 5 s behind the database clock and carries the ids of
newer events already delivered, so an event that commits late is still delivered and none is delivered twice.
Malformed cursors return 400 `invalid_input`. Retention (business setting) may delete old events; a cursor older
than retention simply continues after it.

### 5.2 POST …/office/assignments — `office.assignments.create` (manager+, people only)

Body: `{ specialist, instruction (1-2000), title?, kind?, schedule?: { at | rrule, timezone }, priority?, due_at? }`.
Send `Idempotency-Key` to make retries of the HTTP call safe. Returns `{ assignment }` (state `queued`,
`execution_mode` `sedra_ai`; a recurring one has `recurring: true` and `next_run_at`). Customer personal data in
the instruction is removed before storage.

Supported RRULE subset: `FREQ=DAILY|WEEKLY|MONTHLY`, `INTERVAL` 1-31, `BYDAY` (weekly), `BYMONTHDAY` 1-28 (monthly),
`BYHOUR`, `BYMINUTE`; wall-clock time in `timezone` (example: daily briefing at 07:00 business time
`FREQ=DAILY;BYHOUR=7;BYMINUTE=0`, `Asia/Bahrain`). Anything else: 400 `invalid_schedule`.

Errors: 403 `native_ai_unavailable` (`details.detail`: `disabled_by_environment`, `disabled`, `not_allowed`,
`not_test_business`, `credits_unverified`); 409 `ai_budget_suspended` (platform ceiling reached); 409
`ai_budget_exhausted` (this business's cap); 409 `plan_limit_reached` (20 open Sedra AI assignments, 10 recurring,
until plan entitlements exist); 403 for roles below manager or AI credentials.

### 5.3 POST …/office/assignments/{id}/cancel — `office.assignments.cancel` (manager+, people only)

Body `{ if_version?, reason? }`. Any non-final assignment → `cancelled`; a recurring one stops (`next_run_at` null).
409 `invalid_transition` when already completed or cancelled.

### 5.4 POST …/office/assignments/{id}/retry — `office.assignments.retry` (manager+, people only)

Body `{ reason (required, 1-500), if_version? }`. Allowed only when `state` is `failed`, `stalled` or
`disconnected`; anything else 409 `retry_not_allowed` with `details.state`. The assignment returns to `queued`,
`retry_count` + 1, lease, condition and blocker cleared; event `assignment.retry_requested` with the reason. For
`sedra_ai` work the budget gate applies (409 `ai_budget_suspended` / `ai_budget_exhausted`, 403
`native_ai_unavailable`). Never automatic.

### 5.5 POST …/office/assignments/{id}/report — `office.assignment.report` (operator+)

Body `{ event: started|heartbeat|progress|waiting_approval|blocked|failed|completed, progress?, note?, approval_id?,
refs?, collaborators?, expected_minutes?, if_version? }`. People report their own work here; assistants call the MCP
tool `office_assignment_report`; Sedra AI calls it on the `sedra_ai` channel. Rules: an external assistant reports
only on assignments given to it (403 `not_executor`), Sedra AI only on `sedra_ai` assignments; `blocked` and
`failed` need `note`; `completed` needs `note` or `refs`; `waiting_approval` needs a pending `approval_id` of this
business. `heartbeat` changes no version and writes no event.

### 5.6 GET …/office/ai-usage — `office.ai_usage` (manager+)

```
{ period: "YYYY-MM", used, cap, unit: "usd", state: active|warning|suspended, reason?,
  settled, reserved, remaining, native_ai: { available, reason }, as_of }
```

`used` includes runs in progress (reserved). `state`: `suspended` when the platform suspended native execution
(`reason` `ai_budget_suspended`) or this business reached its cap (`ai_budget_exhausted`); `warning` at 80% of the
business cap or when a platform warning level was raised; else `active`. The state concerns `sedra_ai` work only.

### 5.7 GET/POST …/office/personalisation — `office.personalisation.get` (viewer+) / `.set` (manager+, people only)

GET returns `{ specialists: { [key]: { display_name?, palette? } }, seasonal_decorations, palette_limits, keys }`.
POST `{ specialists?: { [key]: { display_name?, palette? } | null }, seasonal_decorations? }` (null restores the
defaults). Recorded as `settings.office_personalised` in the continuity log (not an Office event).

### MCP

`office.feed` and `office.assignment.report` are ordinary capabilities (scopes `memory:read` / `memory:write`), so
assistants can use them; they keep using `memory.assignments.save` to plan work. Creating, cancelling and retrying
Sedra AI work and personalisation are people-only (documented exemptions in `mcp-coverage.ts`). How the MCP gateway
lists the new tools, and their merchant-facing wording, are to verify and need the owner's approval before release.

## 6. Timestamps and cursors

Business-memory timestamps (`created_at`, `updated_at`) are written by Postgres only (trigger
`foulad_stamp_db_time`, millisecond precision, `Migration20261130090000`), so feed ordering and cursors never mix app
and database clocks. Verified on a real Postgres: the trigger overrides app-supplied timestamps on insert and update.

## 7. Permissions and audit

| Capability | Action | Scope | Min role | AI |
| --- | --- | --- | --- | --- |
| `office.feed` | read | memory:read | viewer | yes |
| `office.assignment.report` | write | memory:write | operator | own work only |
| `office.assignments.create` | write | memory:write | manager | no (people only) |
| `office.assignments.cancel` | write | memory:write | manager | no (people only) |
| `office.assignments.retry` | write | memory:write | manager | no (people only) |
| `office.ai_usage` | read | memory:read | manager | read |
| `office.personalisation.get` / `.set` | read / write | memory:read / write | viewer / manager | read / no |

Every call is audited by the pipeline (actor, business, capability, request id). Every change also writes a
continuity-log row with provenance (person, assistant or system; assistant label; channel `sedra_ai` for native
execution). Instructions, notes and reasons are screened for customer personal data before storage. Reads are
marked untrusted content.

## 8. Owner decisions needed

1. Plan limits for Sedra AI assignments (now 20 open, 10 recurring per business) and their plan mapping.
2. Specialist catalogue (keys and attention mapping) once Sedra-Apple confirms Q1.
3. Default per-business AI cap (now $5 per month) and per-run cap (now $1): native-ai-execution.md §8.

## 9. Questions for Sedra-Apple

1. **Specialist keys.** Are `manager`, `orders`, `fulfilment`, `finance`, `catalog`, `bookings`, `marketing`,
   `customers` the keys your office uses, and is the attention-kind and notification-type mapping in §4 right?
2. **Heartbeat.** Default 5 minutes (configurable), lease 15 minutes, expected durations per kind as in §3: any
   kind you need different values for?
3. **`disconnected` and `long_running`.** Core emits them as `state` values exactly as you confirmed, and also as
   events `assignment.disconnected` / `assignment.long_running`. Please confirm the event names, and that
   `long_running` counts as "working" (typing) with a warning badge rather than the red "!".
4. **Palette list sizes.** Core validates `skin` < 8, `hair` < 12, `hair_style` < 8, `shirt` < 16, `accessory` < 8.
   Please send the real sizes of your fixed lists.
5. **People's tasks.** Core leaves people's own tasks and memory edits out of `events` (no stream). Do you want
   them as a separate list (not animated), or not at all?
6. **Commerce events.** `commerce_event` is reserved. Do you want Core to write one-shot events (e.g.
   `order_fulfilled` for the packing animation) into this feed, or keep reading the dashboard and notifications?
7. **Initial load.** Without a cursor the feed returns the latest `limit` events as context, not the full history.
   Is that what the office needs on first open?
8. **ai-usage units.** Amounts are US dollars (`unit: "usd"`) with up to 4 decimals. Do you prefer credits or
   cents?
9. **`waiting_approval`.** Core sets `blocker` to "Waiting for your approval" and links the approval in `refs`.
   Does the hand-raised (amber) state need anything else, such as the approval's summary inline?
10. **Collaborators.** `collaborators` (specialist keys) drives the meeting state. Who sets it in your flows: the
    executor's report only, or also the merchant when assigning?
