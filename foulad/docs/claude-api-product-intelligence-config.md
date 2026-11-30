# Claude API configuration for Sedra product intelligence

Status: plan only. No SDK code, no key and no Claude API call exists in the repository yet. This page fixes
where the credential lives, who may spend it, and how spend is capped and watched, before any code is written.

## Owner rule

> "Our monthly Claude API credits are reserved exclusively for Sedra product intelligence, not development or QA."

Everything below follows from it: real Claude API calls happen only in the production Sedra backend, for features
merchants use. Development, QA, CI and the cloud development environment never make real calls.

## Credentials

| Credential | Purpose | Where it lives | Never in |
| --- | --- | --- | --- |
| `ANTHROPIC_API_KEY` (production runtime key) | Product intelligence calls from the Sedra backend | Railway, `sedra-backend` service variable only | the cloud dev environment, `dev.env`, GitHub (secrets or files), the Mac, the MCP gateway Worker, other Railway services |
| Staging runtime key (later, if staging exists) | Staging calls only | Separate workspace (or at least a separate key in its own workspace), its own Railway environment | production |
| Admin credential (Admin API key, or an `org:admin` OAuth token) | Read usage and cost; manage workspaces and keys | Owner only, kept apart from the runtime key; if automated monitoring is added, a separate secret on the monitoring job only | the backend service, any runtime environment |

- Create a **dedicated Claude Console workspace** (for example "Sedra production") used only by the production
  backend. Issue the runtime key in that workspace and no other key there, so the workspace's usage is exactly
  Sedra production usage.
- The runtime key is set by the owner directly in Railway. It is never pasted into chat, a PR, a log, or a
  local file, and never copied into development.
- Rotation: issue a new key in the same workspace, update the Railway variable, redeploy, then revoke the old key.
- The admin credential is a different kind of key (regular API keys are rejected by the Admin API) and is never
  used for model calls, which keeps runtime spend and organization control apart.

## Development and QA: fakes, never real calls

- Unit and e2e tests use a fake client and recorded fixtures (request shape in, canned response out). Fixtures
  are hand-written or recorded once by the owner in production conditions and committed without any key.
- Planned code guard (to be implemented with the first feature, not now): the backend's Claude client refuses to
  make a real call unless `isProductionRuntime()` (src/lib/foulad/runtime-env.ts) is true, **or** an explicit
  owner flag is set (for example `SEDRA_CLAUDE_LIVE_CALLS=owner-approved`, set by the owner only, for a one-off
  check). Without both a key and that condition it returns a clear "not configured" error, never a silent
  fallback. A unit test covers: no key, key in development without the flag, key with Railway markers.
- `ANTHROPIC_API_KEY` stays out of `/root/.config/sedra/dev.env`, `foulad/tools/cloud/dev-secrets.sh`, the
  environment setup script, CI workflows and `.env*` files. The inventory (environment-inventory.md) lists it as
  production-only.
- Coding assistants working on the repository use their own separate subscriptions; nothing here draws on the
  product credits.

## Limits set in the Claude Console

- **Workspace spend limit** on the production workspace, at or below the monthly credit allocation, so the
  workspace stops before it can spend beyond it.
- **Workspace rate limits** (requests and tokens per minute) below the organization limits, so a bug or a busy
  merchant cannot starve other work or burn the month in a day.
- A separate, smaller limit on any staging workspace.
- Spend alerts by email to the owner at 50%, 80% and 100% of the monthly limit.

## Monitoring

- Usage and cost come from the **Usage and Cost Analytics API** (beta; usage and cost endpoints grouped by
  workspace, API key and model), read with the admin credential, never with the runtime key.
- A daily owner report: tokens and cost per model and per day for the production workspace, against the spend
  limit. If automated, it runs outside the backend with its own admin credential.
- The backend logs per request only the model, input/output/cache token counts and the business id: never prompts
  with personal data, never the key.

## Per-business metering in Sedra

- Every product intelligence call is attributed to a business and metered in Sedra credits (the existing
  billing and entitlement modules), from the `usage` block of each response: input, output, cache-write and
  cache-read tokens, priced per model.
- Each plan includes a monthly credit allowance; a business that reaches it gets a clear "allowance used" answer
  until the next period or an upgrade, so one business cannot consume the shared monthly credits.
- Metering totals are reconciled daily against the Usage and Cost Analytics figures for the workspace.

## Models

| Route | Model | Use |
| --- | --- | --- |
| Default | `claude-opus-5-5` | Merchant-facing intelligence where quality matters (insights, recommendations, drafting) |
| Cheaper | `claude-sonnet-5-5` | Everyday tasks where Sonnet holds quality on the eval |
| Cheapest, high volume | `claude-haiku-5-5` | Classification, tagging, extraction, short summaries |

- Model choice is per route and decided by measurement on recorded fixtures, not by default downgrading. Use
  exact model ids, no date suffixes.
- `claude-opus-5-5` keeps thinking on; depth is controlled with `output_config.effort` (its default is `medium`;
  set it explicitly per route).

## Cost levers

- **Prompt caching**: keep the system prompt and tool definitions stable and first, put per-request data last,
  and check `usage.cache_read_input_tokens` stays above zero. Cached reads cost a fraction of normal input.
- **Message Batches**: anything that need not answer at once (nightly catalog analysis, weekly reports, bulk
  tagging) goes through the Batches API at 50% of the normal price; results arrive asynchronously.
- **Effort per route**: lower effort on simple routes before considering a smaller model.
- **Token hygiene**: send only the fields a task needs, cap `max_tokens` per route.

## Managed Agents (beta), for scheduled or long-running agents

For agents that run on a schedule or for a long time (for example a nightly store-health review), use Managed
Agents rather than hosting a loop in the backend:

- Agents and environments are versioned configuration; scheduled deployments fire sessions on a cron cadence.
- **Session budgets** (dollar-denominated, enforced by the platform) are set on every session as the hard cap.
- Credentials the agent needs (for example a Sedra API client scoped to one business) live in a **vault** as
  `environment_variable` credentials, substituted at egress, so the sandbox never holds them.
- Networking `limited` with only the Sedra API host allowed; web tools off unless a job needs them.
- Sessions bill runtime on top of tokens and keep history until deleted; they run in the same production
  workspace and count against the same spend limit and per-business metering.
- Managed Agents is beta: confirm current behaviour against the official documentation when the first agent is
  built.

## Owner checklist (when the first feature is ready)

1. Create the "Sedra production" workspace; set its spend limit, rate limits and alerts.
2. Issue the runtime key there; set `ANTHROPIC_API_KEY` on the Railway `sedra-backend` service only.
3. Keep an admin credential for usage and cost reports, separate from the runtime key.
4. Review the code guard and the fixture-based tests before the first deploy that uses the key.
