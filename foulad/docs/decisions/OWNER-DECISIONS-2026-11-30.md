# Owner decisions, 2026-11-30

One file to decide from. Each question gives the question in plain language, the recommendation, the rationale,
the alternatives, the cost, the architectural consequences and what the code does today. Reply per number with
"agree" or your choice.

Policy applied to every answer:

- **Zero additional spending.** Any recurring or one-off cost is named, and anything above $0 needs your approval.
- **Live payments stay off.**
- **Claude credits are for Sedra product intelligence only**, never for development or QA.

Production is `foulad/main` at `be2a2f132e`. Nothing in this file has been changed in code, DNS or any console.

## Already decided (recorded, not asked again)

| Item | Decision |
| --- | --- |
| Business Partner Q7 | **Yes, native execution.** Server-side AI execution alongside MCP assistants and deterministic workflows, for authorized **internal test businesses first**. It shares one assignment model, specialist identities, permissions, memory and audit. |
| AI budget | Up to **80%** of the verified monthly included Claude credits, with a **20% reserve**. **No auto-reload.** One shared initial budget. Costs measured by business, specialist, assignment and model. |
| Assignment heartbeat | A **5-minute** heartbeat timeout, configurable. States distinguished: stalled, disconnected, long-running, failed, completed. |
| Retries | **No automatic retries** of expensive or non-idempotent assignments. |
| Developer portal | The MCP direct sign-in docs (`feat/mcp-oauth-login-docs` in the portal repository) stay **unpublished until direct sign-in is verified in production**. |
| Email provider preference | Cloudflare Email Service (the handoff records this choice). Only the integration path and DNS details remain (E4, E5). |

## One-page summary

Cost column: "$0" means no new recurring or one-off cost. "Approval" means it would cost money and needs your yes.

| # | Question | Recommendation | Cost | Reversible |
| --- | --- | --- | --- | --- |
| C1 | Role name: constitution says `staff`, code says `operator` | Fix the constitution to `operator` | $0 | Yes |
| C2 | Where secrets live | Add the protected GitHub environments `production-qa` and `production-deploy` to the constitution | $0 | Yes |
| C3 | Developer sign-in in production | Remove it. Production QA uses only the separate, narrowly scoped QA credential | $0 | Yes |
| C4 | `feeds.ts` adapter that does not exist | Mark product feeds "planned"; remove the file name | $0 | Yes |
| C5 | compat-check run against production | Move it into the `production-qa` workflow | $0 | Yes |
| BP1 | Memory access for AI connections | New connections by preset; existing ones offered, never auto-granted | $0 | Yes |
| BP2 | Memory about individual customers | Not now; keep removing personal data | $0 | Yes |
| BP3 | Who decides | Manager minimum; optional `memory.decide` permission later | $0 | Yes |
| BP4 | Approval expiry 24 h | Keep 24 h; the proposal itself stays open | $0 | Yes |
| BP5 | Tasks for assistants and people | Assistants may own tasks; assigning a person needs approval | $0 | Yes |
| BP6 | Retention and "forget" | Keep by default; per-business retention; owner-only forget | $0 | Setting yes; a forget is permanent by design |
| BP7 | Native assistant | **Decided: yes**, internal test businesses first | Within the decided AI budget | Yes (gate) |
| BP8 | Approval screen | Generic now; dedicated screen later with Sedra-Apple | $0 | Yes |
| AS1 | Third-party code | External-only; no Workers for Platforms | $0 (WfP would be $25/month) | Yes |
| AS2 | Who installs apps | Owner only | $0 | Yes |
| AS3 | Public app credentials | OAuth 2.1 on the existing MCP gateway | $0 | Yes |
| AS4 | App access for AI connections | Same rule as BP1; AI only proposes | $0 | Yes |
| AS5 | Categories | Your list plus `operations` and `other` | $0 | Yes |
| AS6 | App approval screen | Generic now | $0 | Yes |
| AS7 | Plan gate for third-party installs | Gate on `features.ai_integrations` | $0 | Yes |
| AS8 | Business country | Add `country_code` at onboarding, default BH | $0 | Yes |
| AS9 | Event delivery at scale | In-process job now; Cloudflare Queues later | $0 | Yes |
| AS10 | Does Sedra sell apps | Not now | $0 | Yes |
| AS11 | Revenue share and fees | Decide later | $0 | Yes |
| AS12 | First Bahrain integrations | Google Merchant feed, then WhatsApp (merchant's account), then courier, then Zoho/Odoo | $0 to Sedra | Yes |
| AS13 | Developer programme | Private apps only until terms and review exist | $0 | Yes |
| AS14 | "Coming soon" in TestFlight | Hide | $0 | Yes |
| MD1 | Refuse merchant subdomains (409) and deploy slice 1 | Yes: Apple notice, QA, reserved-word check, then deploy | $0 | Yes |
| MD2 | Sales channel per network | Shared channel plus order metadata | $0 | Yes |
| MD3 | Default content on a second network | `mirror` (canonical to the primary) | $0 | Yes |
| MD4 | made.bh settings | `planned` until confirmed; then application, BH, ar+en, no fees | $0 | Yes |
| MD5 | Retire foulad.sedra.one / midad.sedra.one | 301 redirects, retire after 30 quiet days | $0 | Yes (30 days) |
| MD6 | Slug per network | Different slugs allowed, default the same | $0 | Yes |
| MD7 | Storefront analytics | Orders-only now | $0 | Yes |
| E1 | Put api.sedra.one behind Cloudflare | Yes, by the 11-step plan, after E2 | $0 (Free plan only) | Yes (DNS-only, about 5 min) |
| E2 | Backend change for the real client IP | Trust `CF-Connecting-IP` only from Cloudflare ranges plus a secret edge header | $0 | Yes |
| E3 | Workers Paid | Confirm it is active (read-only); do not buy if not | $0 if already active | n/a |
| E4 | DMARC for sedra.one | `p=quarantine` first, `p=reject` after 2 clean weeks | $0 | Yes |
| E5 | Email integration path | Cloudflare Email Service through the inert adapter (PR #40), narrowly scoped token | $0 up to 3,000/month; above that approval | Yes |
| E6 | made.bh ownership | Confirm ownership and that the zone stays on Sedra's account | $0 | n/a |
| E7 | Google web client for MCP sign-in | Create it in the iOS client's project | $0 | Yes |
| E8 | Apple Services ID for MCP sign-in | Create `com.sedra.web` under `com.sedra.app` | $0 | Yes |

---

## 1. The five constitution corrections

Source: PR #36 (`docs/governance-ai-policy-2026-11-30`). It restores `foulad/docs/constitution.md` unchanged from
the WIP branch, amends §4 (AI and spending), and lists five places where the recovered text contradicts the code or
your rules. Each correction is a text change to the constitution only.

### C1. Role names: `staff` or `operator`

- **Question.** §7 lists the roles as "owner, manager, staff, viewer". The code and the app contracts use
  `operator`. Which name is right?
- **Recommendation.** Change the constitution to "owner, manager, operator, viewer". Keep `operator` everywhere.
- **Rationale.** The code, the API contracts, the MCP descriptions and the Sedra app already use `operator`.
  Renaming the code would break the additive-only API rule in the constitution itself (§1).
- **Alternatives.**
  - Rename the code to `staff`: a breaking API change that needs a version, an Apple release and migrations.
  - Show "Staff" as a display label in the app while keeping `operator` in the API: possible, and it is an app
    wording choice, not a constitution matter.
- **Cost.** $0.
- **Architecture.** None. The documentation matches the system.
- **Code today.** `authz.ts`: `Role = "viewer" | "operator" | "manager" | "owner"` with ranks 1 to 4.

### C2. Where secrets live

- **Question.** §7 says secrets live only in Railway variables, Wrangler secrets or gitignored files. ADR 0014
  adds protected GitHub Actions environments. Should the constitution list them?
- **Recommendation.** Yes. Amend §7: secrets live only in:
  - Railway variables;
  - Wrangler (Worker) secrets;
  - the protected GitHub environments **`production-qa`** (QA-only credentials, required reviewer, `foulad/main`
    only) and **`production-deploy`**;
  - cloud development environment secrets for non-production values;
  - gitignored local files.
  Never in the repository, logs or chat.
- **Rationale.**
  - Production acceptance runs in GitHub Actions (PR #32), so cloud sessions never hold production credentials.
    That is safer than copying them into sessions.
  - Protected environments give a reviewer gate and a branch restriction.
  - The Mac-only secrets file is lost, so a durable, audited home is needed.
- **Alternatives.**
  - Keep the old text and run production checks only from a trusted machine: there is no such machine now.
  - A private repository: on GitHub Free it has no environments or reviewers (PR #32 explains why it was rejected).
- **Cost.** $0. Environments and reviewers are free on a public repository.
- **Architecture.**
  - One more secret store to rotate.
  - Every workflow that uses it must be dispatch-only, pinned to `foulad/main`, with redacted logs (as PR #32
    does).
- **Code today.** PR #32 (not merged) adds the `foulad-production-acceptance` workflow using `production-qa`.
  `production-deploy` does not exist yet. You set up both environments, the reviewer and the secrets.

### C3. Developer sign-in in production

- **Question.** §7 says production developer sign-in is allowed for reserved test domains. Your rule says
  development authentication must never be reachable in production. Which applies?
- **Recommendation.** Your rule. Replace the sentence with: "Development authentication is never reachable in
  production. Production QA uses only the separate, narrowly scoped QA credential (hash-only, reserved test
  identities, test businesses only, audited)." Then the CI and acceptance suites switch to that credential.
- **Rationale.**
  - Today, a leak of the one development secret opens a sign-in path on production. The restrictions
    (reserved test emails, test businesses only, never platform admin) limit the damage but do not remove the path.
  - A QA-only credential can be rotated alone. It is stored only as a SHA-256 hash in Railway, and every session
    it creates is tagged and audited.
- **Alternatives.**
  - Keep the restricted developer sign-in (status quo).
  - No production QA at all: loses the production regression that gates every release.
- **Cost.** $0.
- **Architecture.**
  - Two clearly separated mechanisms: a development secret that works only in a positively identified local
    process, and a QA secret for production that is narrowly scoped.
  - The production regression suites need the QA secret through `production-qa` (C2).
- **Code today.**
  - Main: `POST /sedra/app/auth/dev` is enabled whenever `FOULAD_DEV_AUTH_SECRET` (32 or more characters) is set.
    In production (`NODE_ENV=production`) it accepts only reserved test addresses, never makes platform admins,
    and confines sessions to test businesses (`test-accounts.ts`).
  - Branch `feat/qa-scoped-auth` (commit `0046ec8401`, not merged) adds `qa-auth.ts`: the hash-only
    `SEDRA_QA_AUTH_SECRET_SHA256`, a development secret that is refused outside local development, sessions with
    provider `qa`, and audit tagging.

### C4. The `feeds.ts` adapter

- **Question.** §5 lists `feeds.ts` as the product-feed adapter. No such file exists. What should it say?
- **Recommendation.** Remove the file name. Say "product feeds (planned)". Add the real name when the feed lands
  (it is App Store item AS12, first in line).
- **Rationale.** The constitution must describe what exists. The developer portal follows the same rule.
- **Alternatives.** Build the feed first and keep the text: that couples a documentation fix to feature work.
- **Cost.** $0.
- **Architecture.** None now. When built, the feed is an adapter like the others (read-only `catalog:read`).
- **Code today.** No `feeds.ts` on main. A draft `apps/storefront/src/feeds.ts` (Google Merchant XML and a JSON
  feed) is preserved on `wip/main-checkout-2026-11-30` (group B5), not ported.

### C5. compat-check against production

- **Question.** "How to apply" step 3 says to run `compat-check.mjs` against production before and after deploying.
  Agents may not call production. Where should it run?
- **Recommendation.** In the `production-qa` workflow, before and after each deploy, with QA credentials only.
  Amend the text to say so.
- **Rationale.**
  - It keeps the check, which protects Sedra-Apple from breaking changes.
  - It removes production credentials and production calls from development sessions.
  - It gives one audited place with redacted logs.
- **Alternatives.**
  - Run it from the owner's machine: manual and not repeatable.
  - Drop it: loses the only automated "additive only" guard.
- **Cost.** $0 (GitHub Actions minutes on a public repository are free).
- **Architecture.** Release flow: merge, Railway deploys, the `production-qa` workflow runs compat-check and the
  regression. The release runbook (PR #32) describes it.
- **Code today.** `foulad/tools/e2e/compat-check.mjs` exists and has been run manually. The workflow in PR #32 runs
  the production checklist and regression; check that compat-check is in its suite list when you review PR #32.

---

## 2. AI Business Partner (Q1 to Q8)

Source: `foulad/docs/ai-business-partner.md` §9 on `feat/ai-business-partner-architecture` (`b5e053480a`, WIP,
not reviewed, not deployed). "Code today" means that branch; production has none of it.

### BP1. Memory access for AI connections

- **Question.** Should new AI connections get access to business memory by default, and should existing
  connections be offered it?
- **Recommendation.** New "Read only" connections get `memory:read`; new "Assistant" connections also get
  `memory:write`. Existing connections are **offered** the new access in the app, never given it automatically.
- **Rationale.**
  - Nobody gains access silently; the consent page shows the new scopes.
  - Deciding is never a scope (BP3), so `memory:write` only proposes.
- **Alternatives.**
  - Never by default (owner ticks it per connection): safest, more friction.
  - Grant to every connection automatically: silent widening, not recommended.
- **Cost.** $0.
- **Architecture.** Additive scope values in `GET /sedra/app/ai/permissions`. The app needs an "offer new
  permissions" action.
- **Code today.** `memory:read` and `memory:write` are in `ALL_SCOPES`. "Read only" gets every `*:read` scope;
  the operator preset gets both. Existing connections are unchanged. There is no offer flow yet.

### BP2. Memory about individual customers

- **Question.** Should assistants remember things about individual customers (for example a regular customer's
  delivery preference)?
- **Recommendation.** Not now. Business memory stays about the business, and personal data is removed before
  storage.
- **Rationale.** Customer data in a store that every connected assistant reads needs its own masking, deletion
  and privacy disclosure (the same minimum-necessary rule as Address v2).
- **Alternatives.** A separate customer-memory table linked to `customer`, masked in AI output and deleted with the
  customer.
- **Cost.** $0.
- **Architecture.** None now. Choosing the alternative later adds a table and a deletion hook.
- **Code today.** Every free-text field is screened. Emails, phone numbers, long digit runs, card numbers and IBANs
  are replaced, and the row records what was removed. Names are not detected.

### BP3. Who decides

- **Question.** Who may approve assistant proposals: decisions, objective status, policies, plans,
  recommendations and settings?
- **Recommendation.** Manager or owner, as built. Add an optional per-person `memory.decide` permission later if
  owners want to restrict it further.
- **Rationale.**
  - Deciding is always a person's act: an assistant's call becomes an approval request that runs as the approver,
    with the role checked again at execution.
  - These are business-plan choices; money actions keep their own permission checks.
- **Alternatives.** Owner only (tighter, slower for teams); the `memory.decide` permission now (more app work).
- **Cost.** $0.
- **Architecture.** None now. The permission is additive later.
- **Code today.** Seven deciding capabilities have `minRole: "manager"` and `humanApproval: true`. There is no
  `memory.decide` permission.

### BP4. Approval expiry

- **Question.** Approval requests expire after 24 hours. Is that right for assistant proposals?
- **Recommendation.** Keep 24 hours. The approval expires, but the proposal stays "proposed" and can still be
  decided in the app.
- **Rationale.**
  - Short-lived approvals avoid acting on stale intent.
  - An approval that runs after the item changed fails safely with a conflict.
- **Alternatives.** 7 days for business-memory approvals only.
- **Cost.** $0.
- **Architecture.** None.
- **Code today.** `APPROVAL_TTL_MS` is 24 hours for every capability.

### BP5. Tasks for assistants and people

- **Question.** May a task be owned by an assistant, and may an assistant give a task to a person without approval?
- **Recommendation.** Assistants may own tasks. An assistant giving a task to a **person**, or moving a person's
  task, needs approval.
- **Rationale.**
  - Without approval, an assistant could fill people's task lists unasked (a nuisance, and spam once task
    notifications exist).
  - This matches the decided "no automatic retries" and heartbeat rules for the shared assignment model.
- **Alternatives.** Allow both without approval (as built for new tasks); people-only tasks.
- **Cost.** $0.
- **Architecture.** One more approval path in the shared assignment model that Living Office and native execution
  use.
- **Code today.** Assignee types: person, assistant, role, unassigned. An assistant **can** create a new task for a
  person without approval (a gap). Only reassigning or cancelling a person's task is refused.

### BP6. Retention and "forget"

- **Question.** How long is old memory kept, and can an owner permanently delete an entry?
- **Recommendation.** Keep by default, with an optional per-business retention period (30 days to 10 years). Add an
  owner-only, audited "forget" that permanently deletes one entry and its history, for something stored by mistake.
- **Rationale.** "Forget" is needed when personal or secret data is stored by mistake. Assistants can never use it.
  Keeping by default preserves the audit trail.
- **Alternatives.** A fixed platform purge (for example 24 months); keep forever with no forget.
- **Cost.** $0 (small Postgres tables).
- **Architecture.** A people-only capability, listed as human-only. An export capability goes with it.
- **Code today.** `retention_days` setting exists (default: keep). The daily job purges only when a business sets
  it. No forget, no export.

### BP7. Sedra's own assistant: DECIDED

- **Decision.** Yes, native server-side execution, for internal test businesses first. The AI budget, heartbeat
  and retry rules are in "Already decided" at the top.
- **What it means.**
  - It uses the same capabilities, approvals and audit as MCP assistants.
  - Each specialist has its own identity per business, never a person's session.
  - A server-side allowlist refuses any other business before a model call.
  - Model calls count as product intelligence, inside the 80% budget with a 20% reserve and no auto-reload. Usage
    is measured per business, specialist, assignment and model. Tests use fakes, never the API.
- **Cost.** Inside the included Claude credits only, under the decided budget. No auto-reload, so no overage.
- **Architecture.**
  - Text to update: the design doc's "no LLM calls inside Sedra" and the constitution §4 (PR #36 already amends
    §4).
  - Living Office (specialists, `office.assignment.report`, personalization, notification origin) must be agreed
    with Sedra-Apple. It is a large shared contract.
- **Code today.** Not built. The branch makes no model call, and its scheduled review job is deterministic.

### BP8. Approval screen for business decisions

- **Question.** Does the app need a dedicated "business decision" approval screen?
- **Recommendation.** Not now. Use the generic approval screen with the new English and Arabic summaries. Plan a
  dedicated screen with Sedra-Apple after Living Office is agreed.
- **Rationale.** Same security either way, and no app change now.
- **Alternatives.** A dedicated approval kind now: a new enum value older app builds must handle, plus a screen.
- **Cost.** $0.
- **Architecture.** Additive later.
- **Code today.** The generic `config_change` kind with summaries for the eight `memory.*` approvals.

---

## 3. App Store and extension ecosystem (14)

Source: `foulad/docs/app-store.md` §18 on `feat/app-store-architecture` (`24954ebcd5`, WIP, unreviewed, not
deployed). The App Store makes no AI model call; recommendations are keyword matches.

### AS1. Third-party code

- **Question.** Where does third-party app code run?
- **Recommendation.** Only on the developer's own servers ("external"). Sedra sends them signed events and they call
  Sedra's API with a scoped key. Do not buy Workers for Platforms now.
- **Rationale.** No outside code ever runs in Sedra's backend or storefront. Outbound calls are guarded against
  internal-network abuse.
- **Alternatives.** Cloudflare Workers for Platforms for Sedra-hosted ("isolated") apps.
- **Cost.** $0. The alternative is **$25/month plus usage** and needs approval.
- **Architecture.** The app contract is HTTP-first, so an app can later move into Workers for Platforms without an
  API change.
- **Code today.** External delivery works. "Isolated" is reserved and refused.

### AS2. Who may install apps

- **Question.** Owner only, or managers too?
- **Recommendation.** Owner only.
- **Rationale.** Installing gives a third party access to business data, like adding a payment account.
- **Alternatives.** Managers with a per-person `apps.manage` permission.
- **Cost.** $0.
- **Architecture.** None. The alternative adds one permission.
- **Code today.**
  - Owner: install, activate, permissions, upgrade, uninstall, private apps.
  - Manager: settings and pause.
  - Operator: test events and retries.

### AS3. How public apps get their credentials

- **Question.** How does a published third-party app receive its key for a business?
- **Recommendation.** Standard OAuth 2.1 authorization code exchange on the existing MCP gateway (consent on the
  web).
- **Rationale.** It is standard and bound to one app and one business. The key never passes through a person or an
  AI. The connect-code alternative trains owners to paste codes into third-party sites.
- **Alternatives.** The connect-code pattern used for AI connections.
- **Cost.** $0 (existing Worker, KV and Durable Objects within included amounts).
- **Architecture.** The gateway gains an app-authorization flow next to the MCP one.
- **Code today.** Not built. Private apps get their key once through an owner-only route; calling it again rotates
  the key.

### AS4. App access for AI connections

- **Question.** Should AI connections see and propose App Store actions by default?
- **Recommendation.** The same rule as BP1: new connections by preset (read for all; propose for "Assistant");
  existing connections offered. The AI can only **propose**. Installing and every change is an approval that runs as
  the person.
- **Rationale.**
  - Discovery and comparison help merchants.
  - Secrets never pass through AI.
  - Apps can never receive business-memory scopes.
- **Alternatives.** Never by default.
- **Cost.** $0.
- **Architecture.** Additive scopes `apps:read` and `apps:write`.
- **Code today.** As recommended.

### AS5. Categories

- **Question.** Which categories does the App Store use?
- **Recommendation.** Your list plus `operations` (bookings, address intelligence) and `other`.
- **Rationale.** Existing Sedra modules need a home.
- **Alternatives.** Your list only.
- **Cost.** $0.
- **Architecture.** The app reads category labels (English and Arabic) from the API, so changes need no app release.
- **Code today.** Eleven categories: payments, accounting/ERP/CRM, shipping and delivery, marketing and
  communications, analytics, AI and MCP, sales channels, themes and components, hardware and devices, operations,
  other.

### AS6. App approval screen

- **Question.** Dedicated "install app" review screen, or the generic approval screen?
- **Recommendation.** Generic now. Its preview already shows what will be granted, the pricing model and an
  explanation. Decide a dedicated screen together with BP8.
- **Rationale.** No app change now.
- **Alternatives.** A dedicated `app_install` kind.
- **Cost.** $0.
- **Architecture.** Additive later.
- **Code today.** Generic `config_change`; `destructive` for uninstall.

### AS7. Plan gate for third-party installs

- **Question.** Should installing third-party apps require a plan feature?
- **Recommendation.** Yes: require the existing `features.ai_integrations`. Add a separate `features.app_store`
  only if priced plans need to separate them.
- **Rationale.** It limits third-party access to plans that already allow external integrations, with no new plan
  field.
- **Alternatives.** A new entitlement; no gate.
- **Cost.** $0. Plans are not charged today, so this is policy, not revenue.
- **Architecture.** A small check at install. The app shows the existing "upgrade plan" state.
- **Code today.** Recorded in the design, not enforced.

### AS8. Business country

- **Question.** Businesses have no stored country; the App Store assumes Bahrain. Add one?
- **Recommendation.** Yes. Add `country_code` at onboarding, default `BH`, editable by the owner.
- **Rationale.** The same field serves app availability, storefront network eligibility (MD4) and payment
  providers.
- **Alternatives.** Keep assuming Bahrain.
- **Cost.** $0.
- **Architecture.** An additive column and an optional field in the onboarding contract.
- **Code today.** Catalog entries list countries (default BH). The business itself has none.

### AS9. Delivering events to apps at scale

- **Question.** How are app events delivered as volume grows?
- **Recommendation.** The in-process job now (a Postgres outbox every minute, retries, auto-disable after 25
  failures). Move to Cloudflare Queues only when volume requires.
- **Rationale.** Simplest, already built and tested.
- **Alternatives.** Cloudflare Queues now.
- **Cost.** $0. Queues are included up to 1 million operations a month on Workers Paid (E3).
- **Architecture.** Delivery is at least once; apps deduplicate on the event id.
- **Code today.** In-process job. Only app lifecycle events are produced so far.

### AS10. Does Sedra sell apps

- **Question.** Should Sedra sell any apps itself?
- **Recommendation.** Not now. The App Store shows free, included and developer-billed apps as information only,
  with no prices or buy buttons.
- **Rationale.**
  - Live payments are off.
  - Apple's rules (3.1.1 in-app purchase; 3.2.2 on app-store-like interfaces) make selling add-ons in the iOS app a
    separate review question.
- **Alternatives.** In-app purchase on iOS; Sedra billing outside the app.
- **Cost.** $0.
- **Architecture.** None now. Selling later adds app plans, subscriptions and invoices through the existing billing
  module.
- **Code today.** Pricing metadata only. No charges.

### AS11. Revenue share and listing fees

- **Question.** What do third-party developers pay?
- **Recommendation.** Decide later, after AS10 changes.
- **Rationale.** Nothing is sold, so there is nothing to share.
- **Alternatives.** Set percentages now.
- **Cost.** $0.
- **Architecture.** When decided, the rate is stored on each sale, as marketplace commission is.
- **Code today.** None.

### AS12. First integrations for Bahrain

- **Question.** Which external integrations come first?
- **Recommendation.**
  1. Google Merchant Center product feed: free, read-only, and the draft exists.
  2. WhatsApp Business notifications through the merchant's **own** account (the merchant pays Meta).
  3. A local courier, once one offers an API.
  4. Zoho Books or Odoo.
- **Rationale.** Most useful first, at no cost to Sedra.
- **Alternatives.** Any order you prefer.
- **Cost.** $0 to Sedra, as long as each is billed to the merchant by the provider.
- **Architecture.** Each is an external app with least-privilege scopes. None gets payment scopes.
- **Code today.** Three first-party entries are "planned" (not installable).

### AS13. Developer programme

- **Question.** What are the developer terms, review time and certification tiers?
- **Recommendation.** Private apps only for now (a merchant's own integrations work fully). Write the terms, review
  checklist and privacy rules before accepting any public app. Defer certification tiers.
- **Rationale.** No public third-party app reaches merchants without review.
- **Alternatives.** Open public submissions now.
- **Cost.** $0.
- **Architecture.** A submission and review API later.
- **Code today.** No submission API. Private app registration works.

### AS14. "Coming soon" entries in TestFlight

- **Question.** Should planned apps appear as "Coming soon"?
- **Recommendation.** Hide them.
- **Rationale.** App Review dislikes placeholder features, and Sedra shows only what works.
- **Alternatives.** Show them with a badge.
- **Cost.** $0.
- **Architecture.** None.
- **Code today.** Hidden unless a caller asks for them (`include_planned` defaults to false).

---

## 4. Multi-domain storefronts (7)

Source: `foulad/docs/multi-domain-storefronts.md` §17 on `feat/multi-domain-storefronts` (`c736547b25`, slice 1
ready for QA, not deployed).

### MD1. Refuse merchant subdomains and deploy slice 1

- **Question.** May we tell Sedra-Apple that adding `<name>.sedra.one` (or any platform-domain subdomain) is now
  refused, and deploy slice 1 after that?
- **Recommendation.** Yes, in this order:
  1. Sedra-Apple notice;
  2. QA;
  3. a read-only production check (through the QA workflow) that no current address uses a newly reserved word;
  4. deploy.
- **Rationale.** Production today still accepts `<label>.sedra.one` without ownership proof, against your rule "no
  merchant subdomains on platform domains". It also prevents takeover of platform service names.
- **Alternatives.** Hold slice 1.
- **Cost.** $0.
- **Architecture.** A new platform-domain registry (no domain hard-coded) and shared slug and routing rules.
  Sedra-Apple behaviour change:
  - 409 with reason `platform_subdomain_reserved`;
  - 400 for the apex;
  - the app hides any "free subdomain" option;
  - existing subdomain rows keep working.
- **Code today.** On the branch: refusal implemented, 21 routing tests, smoke-tested on a cloned database. Main
  still accepts subdomains.

### MD2. Sales channel per network

- **Question.** When a store appears on several networks (sedra.one, made.bh), does each get its own sales channel?
- **Recommendation.** No. One shared channel per business, and each order records which storefront it came from. A
  dedicated channel only when a network sells a subset of products.
- **Rationale.** One catalog, one stock and one order book with no drift. Reports still split by storefront.
- **Alternatives.** One channel per network, always: more keys, product links and drift.
- **Cost.** $0.
- **Architecture.** `order.metadata.sedra_storefront` becomes a reporting dimension. Stock reservations prevent
  overselling across channels.
- **Code today.** Not built (slice 2). The marketplace already uses the dedicated-channel pattern.

### MD3. Default content on a second network

- **Question.** Does a store on a second network copy the main store or stand alone?
- **Recommendation.** Copy by default ("mirror"): the same storefront, with search engines pointed to the main URL.
  A merchant picks "independent" for a different language, country or assortment.
- **Rationale.** It avoids duplicate-content penalties in search, and the pages still work for shoppers on that
  network.
- **Alternatives.** Independent by default.
- **Cost.** $0.
- **Architecture.** Canonical and hreflang rules per membership.
- **Code today.** The canonical and hreflang helpers exist on the branch. Memberships are slice 2.

### MD4. made.bh settings

- **Question.** How should made.bh run as a network?
- **Recommendation.**
  - Keep it "planned" (serves nothing) until you confirm E6.
  - Then: membership by **application** (Platform Admin reviews), country BH, languages Arabic and English
    (Arabic default).
  - **No fees** while live payments are off.
- **Rationale.** A curated start at no cost.
- **Alternatives.** Automatic membership; invite-only; fees.
- **Cost.** $0. The zone is on the Free plan; no domain purchase.
- **Architecture.** A registry row plus a Worker route when activated.
- **Code today.** No made.bh row. A cloned-database test confirmed `*.made.bh` subdomains are refused.

### MD5. Retire foulad.sedra.one and midad.sedra.one

- **Question.** Retire the two old per-brand subdomains?
- **Recommendation.** Yes. Permanent redirects to `sedra.one/fouladstore` and `sedra.one/midadstore`; remove the
  Workers after 30 days without traffic.
- **Rationale.** It removes the last merchant subdomains and two Workers.
- **Alternatives.** Keep them.
- **Cost.** $0 (a Worker change, no DNS change).
- **Architecture.** The legacy subdomain branch in customer sign-in can then be removed.
- **Code today.** Both Workers are live (about 1,700 and 1,950 requests in November).

### MD6. Slug per network

- **Question.** May a store use a different short name on each network?
- **Recommendation.** Yes. The default is the same name; up to 5 old names redirect.
- **Rationale.** A name may be taken on one network but free on another.
- **Alternatives.** One name everywhere.
- **Cost.** $0.
- **Architecture.** Slugs are unique per network and domain.
- **Code today.** Shared slug rules exist. Memberships are slice 2.

### MD7. Storefront analytics

- **Question.** Count page views, or orders only?
- **Recommendation.** Orders only for now. Add a free server-side page-view counter later, with aggregate counts and
  no personal data, after a line in the privacy text.
- **Rationale.** sedra.one promises no cookies, scripts or tracking.
- **Alternatives.** A counter now; Cloudflare Web Analytics (adds a script, not recommended).
- **Cost.** $0.
- **Architecture.** The storefront Worker would count, not the browser.
- **Code today.** No page-view counting. Test businesses are excluded from reports.

---

## 5. Cloudflare security and email configuration

Sources:

- `foulad/docs/cloudflare-capability-audit.md` (branch `docs/cloudflare-capability-audit`);
- the detailed plan `api-behind-cloudflare.md`;
- the checklist `auth-configuration-remaining.md` (both in this folder);
- PR #40.

Facts marked "verify in dashboard" could not be confirmed with the audit's read-only access.

### E1. Put api.sedra.one behind Cloudflare

- **Question.** Should the API get Cloudflare's protection (DDoS, firewall rules, rate limiting)? Today it is not
  behind Cloudflare at all.
- **Recommendation.** Yes, but only after E2 is deployed. Follow the 11-step plan in `api-behind-cloudflare.md`:
  1. read-only inventory;
  2. rehearsal on a test hostname;
  3. backend change;
  4. secret header rule;
  5. per-hostname settings;
  6. rehearsal tests;
  7. rules in log mode;
  8. Sedra-Apple notice;
  9. switch;
  10. enforce;
  11. aftercare.
  Free-plan features only:
  - **Bot Fight Mode stays off** (on Free it is zone-wide and cannot be skipped);
  - no challenges on the API, only blocks;
  - caching bypassed for the API;
  - the one free rate limiting rule on email sign-in code requests.
- **Rationale.** Main risks and their handling:
  - **Client IPs collapse onto Cloudflare's** and users share rate limits (handled by E2 first).
  - **Railway's certificate renewal behind the proxy is unconfirmed** (rehearse first, track expiry; stopgap SSL
    "Full").
  - **Webhooks, the iOS app and MCP must never be challenged** (handled by the settings and log mode).
  - **The Free plan cuts responses idle for 100 s** (none today; streaming lives on mcp.sedra.one).
  - **Possible certificate pinning in the iOS app** (Sedra-Apple must confirm before the switch).
- **Alternatives.**
  - Stay DNS-only (no edge protection; Core's own limits only).
  - Cloudflare Pro for the full managed firewall: a paid zone plan, needs approval, not recommended.
- **Cost.** $0 on the Free plan. Pro would be a recurring charge and needs approval.
- **Architecture.**
  - Cloudflare becomes the API's front door.
  - Rollback is setting the record back to DNS-only, effective in about 5 minutes. The backend works in both
    states.
  - The go/no-go checklist is in the plan.
- **Code today.** Nothing configured. Core trusts `x-real-ip` (proven to be overwritten by Railway) and refuses
  `cf-connecting-ip` as a trusted header on purpose.

### E2. Backend change for the real client IP

- **Question.** May we build the change that lets Core read the real client IP from Cloudflare safely?
- **Recommendation.** Yes. Core trusts `CF-Connecting-IP` only when all of these hold:
  - `SEDRA_CLOUDFLARE_EDGE=1`;
  - the connecting address is in Cloudflare's published ranges;
  - a secret header added by Sedra's own zone rule matches `SEDRA_EDGE_AUTH_SECRET`.
  Otherwise it behaves exactly as today. Ship it, with tests, **before** the DNS switch.
- **Rationale.**
  - Without the ranges check, anyone reaching Railway directly could choose their own IP.
  - Without the secret, any Cloudflare customer could route traffic through their own zone.
  - With both, rollback is safe.
- **Alternatives.** Set the trusted header to `cf-connecting-ip` (unsafe; the code refuses it); ranges only; secret
  only.
- **Cost.** $0. The Transform Rule that adds the header is on the Free plan (verify the count in the dashboard).
- **Architecture.**
  - A new IP source, "cloudflare", in `client-ip.ts`.
  - A constant list of Cloudflare ranges, refreshed monthly.
  - Two secrets during rotation.
  - The MCP gateway's signed client IP still wins.
- **Code today.** `client-ip.ts` order: gateway-signed IP, then the configured header (`x-real-ip`), then the
  right-most forwarded entry, then the socket. Not built.

### E3. Workers Paid

- **Question.** Is the Cloudflare account on Workers Paid?
- **Recommendation.** Confirm it in Cloudflare, Billing, Subscriptions (read-only). If it is **not** active, stop:
  buying it is new spending and needs a separate decision.
- **Rationale.** Email to arbitrary recipients (E5) and the included Queues amounts depend on it. Strong indirect
  evidence says it is active (Worker CPU times above the Free limit; the cost report).
- **Alternatives.** None. It is a fact to confirm.
- **Cost.** $5/month if already active (existing spend, not new). Buying it would be new spending (approval).
- **Architecture.** The plan is account-wide and shared with Midad, Dudo and Foulad web, including the 3,000
  included emails.
- **Code today.** Not readable with the audit's token.

### E4. DMARC for sedra.one

- **Question.** sedra.one has no DMARC record. Email onboarding adds a strict one (`p=reject`) if none exists. What
  policy do we want?
- **Recommendation.** Before onboarding, create `v=DMARC1; p=quarantine; adkim=r; aspf=r;
  rua=mailto:dmarc@sedra.one`, plus an Email Routing rule for `dmarc@sedra.one`. Move to `p=reject` after two clean
  weeks of reports.
- **Rationale.** It protects the domain from spoofing without losing mail if anything else sends as `@sedra.one`
  during the first weeks.
- **Alternatives.** Accept the automatic `p=reject` now (fine if only Cloudflare will ever send as `@sedra.one`);
  `p=none` (monitor only, weak).
- **Cost.** $0 (a DNS record).
- **Architecture.** The apex MX and SPF used by Email Routing are unchanged.
- **Code today.** No DMARC record (public DNS, 2026-11-29/30).

### E5. Email integration path

- **Question.** How does Core send sign-in codes and notifications through Cloudflare Email Service (your chosen
  provider)?
- **Recommendation.**
  - Use the provider adapter in PR #40: Cloudflare's REST API, inert until `SEDRA_EMAIL_PROVIDER=cloudflare` is
    set.
  - Use an API token limited to **Account, Email Sending, Edit** for the Sedra account only.
  - Keep the audit's `sedra-email` Worker design (no Cloudflare token in Railway, template-only requests) as a later
    hardening step.
  - Onboard sedra.one after E3 and E4.
- **Rationale.**
  - The adapter already exists, is tested and changes nothing until chosen.
  - The narrowly scoped token limits a leak to sending mail.
  - The Worker adds isolation, but also one more component to run now.
- **Alternatives.**
  - The `sedra-email` Worker first (safer token handling, about a day of work).
  - Resend (works today with no code change, but a new vendor with a 100 a day free cap).
- **Cost.**
  - $0 up to 3,000 emails a month per account (shared).
  - Then $0.35 per 1,000, which **needs approval**. Set a usage alert.
  - Email Sending is beta: a launch spike could hit the starting daily quota. The connect code, Apple and Google
    sign-in remain fallbacks.
- **Architecture.**
  - Email becomes a replaceable adapter.
  - New Railway variables: `SEDRA_EMAIL_PROVIDER` and the Cloudflare account id and token names from PR #40.
  - There is no automatic fallback between providers.
- **Code today.** Main supports Resend only, and it is not configured, so production refuses to send email. PR #40
  is not merged.

### E6. made.bh ownership

- **Question.** Is made.bh Sedra's domain, with its registration current, and will its zone stay on Sedra's
  Cloudflare account?
- **Recommendation.** Please confirm all three. Until then made.bh stays "planned" (MD4).
- **Rationale.** A network must not go live on a domain whose ownership or renewal is uncertain.
- **Alternatives.** Use only sedra.one for now.
- **Cost.** $0. Domain renewal is an existing cost, if any; nothing new is bought.
- **Architecture.** Nothing until activation.
- **Code today.** The zone is in the account on the Free plan (audit). No registry row.

### E7. Google web client for MCP direct sign-in

- **Question.** Create the Google web sign-in client so merchants can connect Claude or ChatGPT with "Continue with
  Google"?
- **Recommendation.** Yes, in the Google Cloud project of the iOS client (project `159424665790`):
  - type "Web application";
  - JavaScript origin `https://mcp.sedra.one`;
  - redirect URI `https://mcp.sedra.one/authorize/google`.
  Then add the id to Core `GOOGLE_AUDIENCES` **first**, then set the gateway `GOOGLE_WEB_CLIENT_ID`.
- **Rationale.** The same project means the same consent brand. The same Google account maps to the same Sedra user.
- **Alternatives.** Keep the connect code only (works, more steps for merchants).
- **Cost.** $0.
- **Architecture.**
  - The gateway shows the button only when both sides are configured.
  - The docs in the portal branch stay unpublished until this and E8 are verified in production (decided).
- **Code today.** Gateway and Core support it on main (fixed redirect URI, nonce-bound). The client does not exist.

### E8. Apple Services ID for MCP direct sign-in

- **Question.** Create the Apple Services ID so merchants can use "Continue with Apple" on the web?
- **Recommendation.** Yes:
  - Services ID `com.sedra.web`;
  - primary App ID `com.sedra.app`;
  - domain `mcp.sedra.one`;
  - return URL `https://mcp.sedra.one/authorize/apple`.
  Then add it to Core `APPLE_AUDIENCES` **first**, then set the gateway `APPLE_SERVICES_ID`.
- **Rationale.** It groups with the app, so the same Apple ID should reach the same Sedra user. Verify once; if a new
  empty account appears, stop and report.
- **Alternatives.** Connect code only.
- **Cost.** $0 (existing Apple Developer membership).
- **Architecture.** No Apple key is needed for MCP. Shopper web sign-in, later, reuses the same Services ID plus a
  key.
- **Code today.** Supported on main. The Services ID does not exist.

---

## Reference documents (detail, not needed to decide)

- [business-partner-questionnaire.md](business-partner-questionnaire.md)
- [app-store-questionnaire.md](app-store-questionnaire.md)
- [multi-domain-questionnaire.md](multi-domain-questionnaire.md)
- [api-behind-cloudflare.md](api-behind-cloudflare.md): the 11-step plan, Free-plan table, Sedra-Apple notice and
  go/no-go checklist.
- [auth-configuration-remaining.md](auth-configuration-remaining.md): exact owner steps and variable names for
  Google, Apple, email, shopper sign-in and phone.
- PR #36 (`docs/governance-ai-policy-2026-11-30`): constitution, ADR 0012-0014, continuity policy.
- PR #32 (`chore/production-acceptance-workflow`): the `production-qa` workflow and release runbook.
- PR #40 (`feat/email-provider-adapter`): the email provider adapter.
