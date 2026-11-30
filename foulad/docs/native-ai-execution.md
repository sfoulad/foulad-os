# Native AI execution in Sedra Core

Status: **designed and partly implemented on `feat/living-office-core`; not merged, not deployed, no model calls.**
The repository contains the provider interface, a fake provider, a Claude adapter with no network client wired, the
usage ledger, ceilings and suspension logic, and unit tests. Nothing calls the Claude API. Shipping needs an
independent review and an owner-approved release.

Owner decisions (2026-11-30): business partner question 7 = yes. Sedra supports server-side native AI execution
alongside external MCP assistants and deterministic workflows, **initially for authorised internal test businesses
only**. All modes share the same assignment model, specialist identities, permissions, business memory and audit
trail (`docs/living-office-contracts.md`). Skills: `sedra-ai-execution`, `sedra-ai-credits`, `sedra-cost-control`.

## 1. Credits: what they may pay for

The Claude API credits included in the existing subscription are reserved exclusively for Sedra product
intelligence: the AI Business Partner, Living Office assignments, native merchant conversations, scheduled business
reviews, intelligent recommendations and evaluation of Claude Managed Agents. Never development, coding or QA.
No automatic purchases, credit reloads, extra usage or other additional spending, ever.

In code: `PURPOSES` (`native-ai/types.ts`) lists the allowed purposes (`business_partner`, `office_assignment`,
`merchant_conversation`, `scheduled_review`, `recommendation`, `managed_agents_evaluation`); any other purpose is
refused before anything is reserved. Development and tests use the fake provider only; real credits are used only
for end-to-end product-intelligence validation approved by the owner.

## 2. Provider interface (`native-ai/types.ts`)

Business logic speaks Sedra types only; no SDK type, model id format or header leaves an adapter.

```ts
interface AiProvider {
  readonly id: string
  modelFor(route: "default" | "cheaper" | "cheapest"): string
  run(task: AiTask, o?: { signal?: AbortSignal }): Promise<AiResult>
}
AiTask   = { run_id, tenant_id, purpose, route, effort: low|medium|high, system /* stable, cacheable */, tools: SedraTool[],
             messages /* per-request data last */, output_schema?, max_output_tokens }
AiResult = { status: completed|refused|failed, text, structured, tool_calls: [{ name, input }],
             usage: { input_tokens, output_tokens, cache_read_input_tokens, cache_creation_input_tokens },
             provider, model, provider_request_id, stop_reason, error? }
```

- Tools are Sedra capabilities. Tool calls the model asks for run through the capability pipeline (`invoke()`) as
  the business's own AI identity on channel `sedra_ai`, with the same scopes, roles, tenancy, idempotency,
  approvals and audit as any assistant. Model output is untrusted data; it never changes permissions, and money,
  publishing and other `humanApproval` actions stay approvals a person decides.
- **Fake provider** (`providers/fake.ts`): scripted results with recorded `usage`, optional delay that honours the
  abort signal, optional throw. The only provider tests, CI and development may use.
- **Claude provider** (`providers/claude.ts`), the first implementation. Routes: default `claude-opus-5-5`, cheaper
  `claude-sonnet-5-5`, cheapest `claude-haiku-5-5`. It has no HTTP client or SDK dependency: a `send` function must
  be injected when the owner approves the first live feature. A live-call guard refuses unless `ANTHROPIC_API_KEY`
  is present **and** the process is the production backend (same rule as `runtime-env.ts`), or the owner's one-off
  flag `SEDRA_CLAUDE_LIVE_CALLS=owner-approved` is set. Request mapping (`toClaudeRequest`): system prompt and tool
  list first with `cache_control`, `thinking: { type: "adaptive" }`, `output_config.effort`, `tool_choice: auto`,
  structured output only when a schema is given. **To verify** against Anthropic's current documentation before the
  first live run: the exact request fields (`output_config`, structured output format, cache_control placement,
  `metadata`), the usage field names, refusal `stop_reason`, the cache read/write price multipliers, rate limits,
  and server-side fallbacks (not used).

## 3. Usage ledger (`modules/ai-execution`, table `foulad_ai_run`)

One row per run, attributed to exactly one business. Amounts are integer **usd_e4** (ten-thousandths of a dollar,
10000 = $1.00), always rounded up.

| Field | Meaning |
| --- | --- |
| `tenant_id`, `period` (`YYYY-MM`, UTC) | Business and credit period. |
| `purpose`, `assignment_id`, `specialist` | What it was for (cost by specialist and assignment). |
| `trigger_type` (person / assistant / schedule / system), `trigger_id` | Who caused it. |
| `provider`, `model`, `effort` | Cost by model. |
| `status` | `reserved` → `running` → `succeeded` / `refused` / `failed` / `abandoned`. |
| `reserved_usd_e4` | Worst-case reservation made before the call (pre-flight estimate only). |
| `actual_usd_e4` | Actual cost: the provider's usage fields x the configured per-model prices. |
| `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_write_tokens`, `runtime_ms` | From the response. |
| `request_id` (joins the security audit log), `provider_request_id`, `stop_reason`, `error`, `settled_at` | Trace. |

Per-model prices: defaults in `pricing.ts` (Opus 5.5 $4/$20, Sonnet 5.5 $2/$10, Haiku 5.5 $0.10/$0.50 per million
input/output tokens; cache read 0.1x and cache write 1.25x of input: **to verify**), overridable per model by the
owner in the execution control (`model_prices`). Unknown models are refused, never guessed.

Cost reporting (`GET /sedra/app/admin/native-ai/usage?period=`): committed cost and tokens by business,
specialist, assignment and model, the effective cap and the warning level. Monthly reconciliation with Anthropic's
Usage and Cost API uses the owner's separate admin credential, outside the backend.

## 4. Ceilings, warnings and suspension (`native-ai/control.ts`)

Owner parameters: execution may use **at most 80% of the verified monthly included credits**; the other **20% is a
safety reserve execution never touches**. One shared pool for all specialists (no fixed allocation per specialist);
per-business caps still apply for tenant isolation. The monthly credit amount is configuration the owner sets from
the verified figure; it is never assumed (no value = no execution).

- `effective cap` = min(owner's optional platform ceiling, credits - reserve), reserve = max(20% of credits,
  configured margin). A configured margin below 20% is ignored.
- **Admission** of each run (in this order): environment kill switch, runtime kill switch, allow-list, internal test
  business, not suspended, credits verified, worst-case cost <= per-run ceiling, platform committed + worst case <=
  effective cap (otherwise denied and execution suspended), business committed + worst case <= business cap
  (otherwise `ai_budget_exhausted`). "Committed" = actual cost of settled runs + reservations of open ones.
- **Atomic reservation**: totals are read and the reservation inserted in one transaction under a Postgres advisory
  lock (`pg_advisory_xact_lock(hashtext('foulad_ai_ledger'))`), so parallel runs can never overspend the shared pool.
  The actual cost is settled afterwards from the response's usage. Tested with 40 parallel reservations on Postgres.
- **Warnings** at 50%, 75% and 90% of the effective cap (40%, 60%, 72% of the credits), raised once per period
  (`warned_level`, `warned_period`) and shown in the platform usage report.
- **Automatic suspension** after every settlement when the committed cost reaches the cap, and already when the
  headroom below it can no longer hold one maximum-size run, so no run can cross it. Suspension is sticky
  (`suspended_at`, `suspended_reason`: `credit_ceiling_reached` or `credit_safety_margin`) until the owner resumes it
  (for example in a new period with newly verified credits).
- Per business: default cap `tenant_ceiling_usd_e4` (now $5), overrides per business; `office.ai_usage` reports
  `state` active / warning (>= 80% of the business cap or a platform warning) / suspended.
- **Only `sedra_ai` work is gated.** A suspended or exhausted budget stops creating, retrying and running Sedra AI
  work. External MCP assistants and deterministic workflows keep running and reporting normally (tested).
- When execution is unavailable, features fall back to the deterministic Sedra result (brief, review pack, report)
  and say AI was unavailable; scheduled Sedra AI occurrences are skipped with an `alert.occurrence_skipped` event.

## 5. Allow-list and kill switches

Native execution runs for a business only when **all** hold:

1. Environment kill switch: the backend's `SEDRA_NATIVE_AI=enabled` (deploy-level; absent = off).
2. Runtime kill switch: execution control `enabled = true` (default false).
3. The business is in `allowed_tenants`, **and** it is an internal test business (`qa-` handle or the platform
   flag `test_business`); the control refuses to allow-list any other business.
4. Not suspended, and verified credits are configured.

The control lives in `foulad_ai_execution_control` (one row, `key = "global"`, versioned) and is changed only by
platform administrators: `GET/POST /sedra/app/admin/native-ai/control` (`if_version` required, audited as
`native_ai.control.set`). Turning either switch off stops new runs immediately; runs in flight settle normally. The
Living Office reports `capabilities.assign_work = false` for every business that does not pass all checks.

## 6. Production key isolation

As in `docs/claude-api-product-intelligence-config.md` (branch `chore/dev-environment-isolation`): the runtime key
`ANTHROPIC_API_KEY` is set by the owner on the Railway `sedra-backend` service only, in a dedicated "Sedra
production" Console workspace with its own spend limit (at or below the 80% ceiling), rate limits and alerts. It is
never in the cloud development environment, `dev.env`, GitHub, the MCP gateway Worker, the app or any other
service; the usage/cost admin credential is separate. The adapter's live-call guard refuses outside production. The
app makes no model calls; native work runs in Core only.

## 7. Execution, heartbeats and retries

- A Sedra AI assignment run: availability check → atomic reservation → provider call with a timeout (default 120 s,
  aborted on expiry) → settlement from usage → suspension and warning checks. Refusals are normal outcomes. Each
  step reports through `office.assignment.report` on channel `sedra_ai`: `started` (with expected duration),
  `heartbeat`s while working (renewing a 15-minute lease), `waiting_approval`, `blocked`, `failed`, `completed`.
- Heartbeat timeout 5 minutes by default (configurable); conditions `stalled`, `disconnected`, `long_running` as in
  living-office-contracts.md §3.
- **No automatic retries** of model calls, assignment runs or any step that spends credits or changes business
  data in a non-idempotent way. A timeout or provider error is settled as `failed` (charged its full reservation,
  since usage is unknown) and the assignment shows `failed`; a stopped process leaves a reservation that keeps
  counting until `abandonStale` closes it as `abandoned` (charged in full) and the assignment shows `stalled` then
  `disconnected`. Only a person retries (`office.assignments.retry`, reason required).
- Steps that may repeat automatically, with a bound, because they are idempotent and cheap: reads (business data,
  the brief, the feed); the Living Office job's schedule materialisation and condition sweep (each guarded by a
  compare-and-set on the version, so a repeat changes nothing); ledger settlement (a second settlement is refused
  with `already_settled`); heartbeats (no event, no version change). Capability writes repeat safely only with the
  same idempotency key (pipeline ledger).

## 8. Owner decisions needed

1. The verified monthly credit amount to configure (execution stays off until it is set).
2. Default per-business cap (now $5 per month), per-run cap (now $1), and the first allow-listed test businesses.
3. Whether the cost threshold that requires a person's approval before a run (skill `sedra-ai-credits`) applies to
   all runs or only above an amount.
4. Managed Agents evaluation: not ZDR eligible; whether merchant data may be processed there.

## 9. Not built yet

The worker that executes queued Sedra AI assignments (prompting, tool loop, the business's own AI identity), Message
Batches, Managed Agents, platform-admin notifications for warnings, and reconciliation with Anthropic's usage API.
Each follows this design and needs the owner's approval before any live call.
