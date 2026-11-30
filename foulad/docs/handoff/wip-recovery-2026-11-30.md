# Sedra Core: work-in-progress recovery and triage (2026-11-30)

Written by Sedra Core in Claude Code cloud after the Mac mini was lost. It builds on
[sedra-core-handoff-2026-11-30.md](sedra-core-handoff-2026-11-30.md) and checks every claim in it against what is
actually pushed. This is recovery and assessment only. Nothing was merged, deployed, force-pushed or rewritten.

Reference points:

- Production: `foulad/main` = `be2a2f132e`.
- Approved next release: `wip/onboarding-invitations-2026-11-30` = `f30ebe7477` (5 commits on top of main).
- All checks below ran in a separate worktree (`/home/user/sedra-wip`, with `node_modules` linked from the shared
  clone) on Node 24: `npx medusa build`, then `npx tsc --noEmit`, then
  `TEST_TYPE=unit NODE_OPTIONS=--experimental-vm-modules npx jest --forceExit --silent src/lib/foulad`.
  For branches that touch the MCP gateway, the gateway `tsc` and its offline tests also ran
  (`tool-annotations`, `routing`, `login-binding`). No servers, no e2e suites, nothing against production.
- Trial rebases and merges ran in the worktree only. Nothing was pushed except this note.

## 1. Summary

- Nothing is lost that was pushed. Every branch in the handoff exists at the stated SHA.
- Two SHAs in `ASSIGNMENTS.md` do not exist on GitHub: Business Partner `50bd3fc61e` and isolation `fa1a4b0770`.
  They were local commits on the Mac and are gone. The pushed tips (`b5e053480a`, `58245294e9`) are the only
  copies.
- **Living Office is not in the Business Partner branch.** The handoff says that branch holds the Living Office
  shared model (specialists, `office.assignment.report`, personalisation, notification origin) and Apple's proposed
  contracts. It does not. The branch has plans, assignments, policies, recommendations, reviews and settings. It has
  no specialists, no `office.*` capability, no personalisation, no notification-origin field and no Apple contract
  text. The only written copy of Apple's proposal is the `sedra-living-office` skill on `sfoulad/sedra-agent-skills`
  main (`collections/engineering/sedra-apple/skills/sedra-living-office/SKILL.md`, merged PR #1).
- The race fix rebases cleanly onto the onboarding release. Build, `tsc` and unit tests pass there (35 suites, 236
  tests).
- `wip/main-checkout-2026-11-30` has **129 files**, not about 96. 88 of them are already on main (61 identical,
  27 superseded). 30 are still unique and worth keeping, in 7 groups. 11 are obsolete or conflict with deliberate
  changes on main. Never merge this branch: a trial merge onto main conflicts in more than 20 files.
- Business Partner has one unit test failure that happens every run (section 3.2).
- The handoff says the isolation branch conflicts with main in `mcp-e2e.test.mjs`, `core-acceptance.mjs` and
  `merchant-ai-acceptance.mjs`. Today it rebases cleanly onto main (main only changed
  `merchant-ai-acceptance.mjs`, and all 9 of main's lines survive). Its one real conflict is with the onboarding
  release, in `onboarding-acceptance.mjs`.
- `.seed-secrets.prod.json`, the reserved production test identities, was on the Mac and is gone. So is the
  token list in the Mac Guardian `ENVIRONMENT.md`. The owner must decide how to recreate them (section 9).

## 2. Branch table (sfoulad/sedra)

Columns: **build** is `medusa build`, **tsc** is the backend `tsc --noEmit` (error count), **unit** is the
`src/lib/foulad` jest run. Rebase results are textual trial rebases in the worktree.

| Branch | SHA | Base | State | build / tsc / unit | Rebase onto main | Rebase onto onboarding release | Next step | Owner |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `fix/cache-cleanup-and-cancel-race` | `7570324664` | main `be2a2f132e` | WIP, verified in cloud, not deployed | ok / 0 / 35 suites, 236 tests pass (after rebase onto the release) | already on main | **clean, patch identical** (`8a11a991b4` locally, not pushed) | QA review (section 3.1 notes), then release right after the onboarding release, then the production regression | QA reviewer, then Sedra-Core |
| `feat/benefit-server-verification` | `2661b54796` | `6c77be0513` (14 behind) | Ready for QA | ok / 0 / 27 suites, 192 tests pass | clean | clean | QA review of V1/V5 fixes and sandbox gates; Apple notice (sandbox BENEFIT checkout becomes visible on production); V2-V4 wait for BENEFIT's test terminal | QA reviewer, then Sedra-Core; Payments subagent for fixes |
| `qa/security-review-benefit-v2` | `2661b54796` | same as above | QA start point, no QA commits yet | same as above | n/a | n/a | QA reviewer starts here; the earlier QA test from `qa/security-review-benefit-inquiry` (`fb6a4641bb`) is already included unchanged | QA reviewer |
| `feat/multi-domain-storefronts` | `c736547b25` | `6c77be0513` | Ready for QA | ok / 0 / 26 suites, 189 tests pass | clean | clean | QA; a production check that no current address uses a newly reserved word; Apple notice for `platform_subdomain_reserved`; write the 7-decision owner questionnaire | QA reviewer; Sedra-Core writes the questionnaire |
| `chore/e2e-fixture-isolation` | `58245294e9` | `6c77be0513` | Needs rebase | ok / 0 / 25 suites, 168 tests pass | **clean** (main's `merchant-ai-acceptance.mjs` change kept) | **1 conflict**: `tools/e2e/onboarding-acceptance.mjs` (`sql` helper: keep the release's `DATABASE_URL` psql path and the branch's `PG_DB`) | Rebase onto the onboarding release after it ships, resolve that one hunk, push a new branch (never force over the old one), QA | Isolation subagent |
| `feat/ai-business-partner-architecture` | `b5e053480a` | `6c77be0513` | WIP, unreviewed | ok / 0 / **1 failure**: 25 of 26 suites, 180 of 181 tests pass. Gateway `tsc` ok; 16/16 offline gateway tests pass | clean | clean | Fix the cursor test and the cursor design (3.2); add the Living Office contracts; regenerate the coverage docs; review | Business Partner subagent |
| `feat/app-store-architecture` | `24954ebcd5` | `6c77be0513` | WIP, unreviewed; subagent stopped | ok / 0 / 26 suites, 194 tests pass | clean | clean | Phase 1 is code-complete. Finish the hand-off items in 3.3 and review. It conflicts with BP in 4 registration files, so whichever merges second resolves them | App Store subagent |
| `wip/main-checkout-2026-11-30` | `f838a06ad8` | `d4d8deaf32` (41 behind) | Triaged (section 4) | ok / 0 / 16 suites, 91 tests pass (on its own old base) | **do not rebase or merge** (more than 20 conflicts) | do not | Port the 7 valuable groups as new small branches from main; keep this branch as an archive until they are ported | Sedra-Core (workstream 5) |
| `docs/cloudflare-capability-audit` | `9b96cb0998` | `6c77be0513` | Done | docs only | cherry-pick is clean | n/a | Land the doc on main with the next docs batch; owner approvals in the audit | Sedra-Core |
| `docs/auth-configuration` | `198231aca6` | `ac6e3c117b` (38 behind; carries 2 old MCP commits) | Done (docs) | docs only | Do not rebase the branch. Cherry-pick only `198231aca6`: conflict in `docs/mcp-authorization.md`; `auth-configuration.md` and `environment.md` apply cleanly | n/a | Cherry-pick the docs commit onto a new docs branch from main and resolve `mcp-authorization.md` toward main's deployed text | Sedra-Core |
| `fix/e2e-published-products` | `a16587c5eb` | `be641c18cf` | Superseded | n/a | n/a | n/a | Already in the isolation branch as `b88ca2a144` (same patch, confirmed with `git cherry`). Delete after isolation merges (owner OK) | Sedra-Core |
| `wip/onboarding-invitations-2026-11-30` | `f30ebe7477` | main | Approved next release | not re-run here (owned by the onboarding session, worktree `/home/user/sedra-rc`) | already on main | n/a | Steps 1-5 of its own hand-off note: local RC on :9177, guard, fast-forward main, production checklist and regression | Onboarding session |

Branches from the cloud sessions, for context only (all draft PRs, not part of this triage): `chore/cloud-session-setup`
`eded6fef59` (PR #29), `fix/ci-typecheck-after-types` `7a6360122d` (PR #30), `fix/core-acceptance-local-fixture`
`f0f139564b` (PR #31), `chore/production-acceptance-workflow` (PR #32, production acceptance in GitHub Actions with
QA-only credentials), and Dependabot PRs #23-#28 (#28 bumps `sharp` in the backend, which matters for
catalog-image work in 4.B6). The isolation branch does not conflict with PR #31.

## 3. Details for the work-in-progress branches

### 3.1 `fix/cache-cleanup-and-cancel-race` (`7570324664`)

Already verified in this cloud session: the 8-way concurrent cancellation check fails on the old code (8 of 8
accepted) and passes on the new code (customer-accounts 10/10). The cleanup unit test passes 3/3.

Rebase onto `wip/onboarding-invitations-2026-11-30`: **clean**, and the patch is unchanged (range-diff `=`). On the
rebased tree `medusa build` succeeds, `tsc` reports 0 errors and the unit tests pass (35 suites, 236 tests). The two
branches share no files.

Notes for QA (none blocks the release):

1. `migration-scripts/address-cache-cleanup-approved.ts` runs once. Medusa records a migration script as finished
   when it returns, and this script returns normally both when it skips and when it catches an error. If the
   candidate set has drifted from the 6 approved hashes, the script logs "NOT applied" and **will never run
   again**. A later cleanup needs a new script and a new owner approval. That is the right fail-closed behaviour,
   but the release note must say so, and the deploy log must be checked for "APPLIED" or "NOT applied".
2. There is a small time-of-check gap. `cleanupBuildingCache(…, { apply: true })` audits the cache again and
   soft-deletes its own candidate list, not the set that was just matched. A row that becomes a candidate between
   the two calls would be deleted too. Suggested hardening: soft-delete exactly the ids whose hashes matched.
3. The commit message is a placeholder ("WIP (mcp-fix) … unreviewed"). Release it with a real message on a new
   branch. Never amend or force-push the existing branch.

### 3.2 `feat/ai-business-partner-architecture` (`b5e053480a`, Assignment A)

Contents: the `business-memory` module (migration `Migration20261129205916`) with memory entries, objectives,
decisions, activity, plans, assignments, policies, recommendations, reviews and settings. There are 34 `memory.*`
capabilities, the `memory:read` and `memory:write` scopes, the workspace routes, a `business-workspace` job, a
`resume_business` gateway prompt and the design doc `foulad/docs/ai-business-partner.md`.

Findings:

1. **A unit test fails on every run** (3 of 3): `business-memory.unit.spec.ts` › "resume brief returns state, the
   last hand-off and only what changed after a cursor". The delta call returns the entry written before the cursor.
   The cause is clock skew. The test fakes stamp rows at `Date.now() + seq`, which puts them in the future, while
   `buildBrief` issues `cursor = now` from the application clock. The same thing can happen in production when the
   database clock and the app clock differ. Fix: derive the cursor from the newest `updated_at`/`created_at`
   actually returned (or a database `now()`), not from the app clock, and keep the test.
2. **Living Office is missing** (see section 1). Apple's proposed contracts are: an office feed, the
   `office.assignment.report` assignment-lifecycle reporting with a stale window, office personalisation with fixed
   palette indices and a display name, and a notification specialist identity with an origin label (`system` vs
   `ai_recommendation`/`assistant`). They have to be re-derived from the `sedra-living-office` skill and confirmed
   with Sedra-Apple.
3. The doc is out of date. Its merge notes name migration `Migration20261129194356` (now `…205916`) and say
   `SCOPE_INFO` must be added after the OAuth branch merges (it already has been). `mcp-coverage.md` and
   `mcp-tool-catalog.md` have not been regenerated (0 `memory.*` rows).
4. The design doc's open question 7 (whether Sedra's own assistant runs server-side and who pays for the model)
   meets the owner rule that Claude API credits are reserved for Sedra product intelligence (section 9).

### 3.3 `feat/app-store-architecture` (`24954ebcd5`, Assignment B): where it stopped

Phase 1 as defined in `foulad/docs/app-store.md` §17 is **code-complete and green**. The branch has:

- the `app-registry` module and migration `Migration20261129211441`;
- the manifest rules and JSON Schema;
- the first-party Bahrain catalog (15 entries, 3 of them "planned");
- the lifecycle;
- 19 `apps.*` capabilities (matches the doc);
- the `apps:read` and `apps:write` scopes;
- two people-only routes (secrets, credential) with `/sedra` aliases;
- the Standard Webhooks outbox job with retries, auto-disable and health;
- 26 unit tests (matches the doc), all passing.

The gateway already honours the new `destructive` and `open_world` flags.

What was not done when the subagent was stopped (all hand-off work, no feature work):

- no reviewed commit message (the WIP placeholder only);
- `mcp-coverage.md` and `mcp-tool-catalog.md` not regenerated (0 `apps.*` rows);
- the Postgres smoke test is "done on a private clone, script not committed", so it cannot be repeated;
- no QA;
- no Sedra-Apple brief for the screens in §11;
- the 14 owner decisions in §18 are not raised.

Merge interaction: after BP merges, merging App Store conflicts in `medusa-config.ts`, `ai-authorization.ts`,
`authz.ts` and `capabilities/index.ts`. All four are additive registration lists, so both sides are kept.

## 4. `wip/main-checkout-2026-11-30` per-file triage

Method: for each of the 129 files changed between the branch's base `d4d8deaf32` and `f838a06ad8`, the WIP content
was compared with main by content, not by name. Was the file byte-identical? Which WIP-added lines exist on main?
Did main change the file after the base? Every file that was not identical was then reviewed by hand.

| Category | Files |
| --- | --- |
| A1. Already on main, identical | 61 |
| A2. Already on main, equivalent and superseded | 27 |
| B. Still unique and valuable | 30 (7 groups) |
| C. Obsolete or conflicting: drop | 11 |
| **Total** | **129** |

### 4.1 Valuable groups: what they are and where they should go

Port each group as its own small branch from current main (or from the onboarding release once it ships). Copy or
adapt by hand; do not cherry-pick the WIP commit. Each group needs typecheck, unit tests, QA and an Apple notice
where noted.

| Group | Files | What it is | Destination and conditions |
| --- | --- | --- | --- |
| B1 Checkout sign-in policy | `lib/foulad/checkout-policy.ts`, `checkout-settings` route plus `/sedra` alias, the `checkoutSignInGuard` part of `api/middlewares.ts`, `checkout` field in `store/foulad/tenant`, `checkout.settings.get/set` in `capabilities/merchant-ops.ts`, their `mcp-coverage.ts` rows, `docs/mcp-coverage.md` rows (regenerate, do not copy) | A Core rule, enforced at `POST /store/carts/:id/complete`. Guest checkout is a merchant option. The platform default stays "guest allowed" until `SEDRA_SIGN_IN_REQUIRED_DEFAULT=1`. AI can read the setting; changing it needs approval | New `feat/checkout-sign-in-policy`. Re-fit the guard into main's middleware chain (main's `deliveryAddressGuard` changed). New app route: Sedra-Apple screen and notice. Owner decision on the default |
| B2 Email provider adapter | `lib/foulad/email.ts` | A replaceable provider: Cloudflare Email Service REST API (owner's choice) or Resend, chosen by configuration, with a dev log fallback. Maps Cloudflare error 10208 (Workers Free sends only to verified recipients) | New `feat/email-provider-cloudflare`. Check the endpoint and payload against current Cloudflare docs before use. It does nothing until the owner finishes the email setup in section 9 (Workers Paid, DMARC, onboarding the domain) |
| B3 Unpaid-order report fix | `lib/foulad/reporting.ts`, `capabilities/intelligence.ts` | `finance.transactions` with an unpaid filter no longer lists canceled orders unless `include_canceled` is set | New `fix/unpaid-excludes-canceled` with a unit test. Additive input. Tell Sedra-Apple that the unpaid list may get shorter |
| B4 Truthful delivery claim | `lib/foulad/website-templates.ts` | The generated website no longer says "Free delivery" when a delivery option has no price. The Arabic pickup fallback no longer shows English | New `fix/website-delivery-claims` with a unit test |
| B5 Storefront UX, SEO and AI-readable feeds | `apps/storefront/src/{index.tsx, views.tsx, account.tsx, address.ts, feeds.ts}`, `apps/site/src/index.ts`, `sites/directory` route plus alias, `lib/foulad/website.ts` (`color_scheme`, `policies`), `customer/auth/providers` (`phone_web`), `capabilities/catalog.ts` (Arabic title and description in list output) | `/policies`, `/contact`, search suggestions, sort, recently viewed, stock-aware cards, Google Merchant `feeds/google.xml`, ACP-style `feeds/products.json`, `llms.txt`, a sedra.one sitemap index, a phone sign-in page using Firebase | Storefront workstream (5). Main's storefront has not changed since the base, so the files still apply, **but**: `website.ts` overlaps `feat/multi-domain-storefronts` (land after it); `/s.js` and the Firebase phone page break ADR 0006 (`script-src 'none'`) and need an owner decision or a new ADR; the phone page needs the Firebase setup still open in the onboarding note; the feeds tie into the App Store "Google Merchant Center" entry |
| B6 Catalog image sizes and media allowance | `lib/foulad/catalog-images.ts`, `migration-scripts/optimise-catalog-images.ts`, `apps/media/src/index.ts` (`PRODUCT_VARIANT` key), the `Pic` srcset in `apps/storefront/src/site.tsx`, `limits.media_storage_mb` entry with `default_value` in `entitlement-catalog.ts` plus its use in `media-library.ts` | Responsive WebP sizes (480/960/1600) next to imported product photos (originals untouched), served through srcset. The media allowance becomes visible in the entitlement catalog | New `feat/catalog-image-sizes`. The migration script writes R2 objects at deploy: needs owner approval (free-tier R2 only) and a dry-run switch. Uses `sharp` (Dependabot PR #28 bumps it). The Media Worker change deploys separately: never leave it half-deployed |
| B7 Architecture constitution | `docs/constitution.md` | Permanent build rules (headless, native-app-first, capability coverage, AI provider independence, open standards) | Owner approval needed: changes need an ADR. Reconcile "Sedra itself requires no paid AI inference" with the rule that Claude credits are reserved for Sedra product intelligence. Then land it under `docs/` and link it from the agent skills |

### 4.2 Per-file lists

Paths are relative to `foulad/` (except `.github/`).

#### A1. Already on main, identical (61)

Byte-identical to `origin/foulad/main`. Nothing to do.

- `.github/workflows/foulad-upstream-guard.yml`
- `apps/backend/medusa-config.ts`
- `apps/backend/src/api/foulad/address/resolve/route.ts`
- `apps/backend/src/api/foulad/address/schemas/[country]/route.ts`
- `apps/backend/src/api/foulad/address/schemas/route.ts`
- `apps/backend/src/api/foulad/address/validate/route.ts`
- `apps/backend/src/api/foulad/app/admin/address/blocks/[code]/route.ts`
- `apps/backend/src/api/foulad/app/admin/address/blocks/refresh/route.ts`
- `apps/backend/src/api/foulad/app/admin/address/blocks/route.ts`
- `apps/backend/src/api/foulad/app/admin/address/schemas/route.ts`
- `apps/backend/src/api/foulad/app/admin/registry/usage/route.ts`
- `apps/backend/src/api/foulad/app/ai/permissions/route.ts`
- `apps/backend/src/api/foulad/app/auth/providers/route.ts`
- `apps/backend/src/api/foulad/app/businesses/[tenant]/ai/connections/[id]/route.ts`
- `apps/backend/src/api/foulad/app/businesses/[tenant]/orders/[id]/delivery-location/route.ts`
- `apps/backend/src/api/foulad/app/businesses/[tenant]/orders/[id]/location-shares/route.ts`
- `apps/backend/src/api/foulad/customer/account/addresses/[id]/route.ts`
- `apps/backend/src/api/foulad/customer/account/addresses/route.ts`
- `apps/backend/src/api/sedra/address/resolve/route.ts`
- `apps/backend/src/api/sedra/address/schemas/[country]/route.ts`
- `apps/backend/src/api/sedra/address/schemas/route.ts`
- `apps/backend/src/api/sedra/address/validate/route.ts`
- `apps/backend/src/api/sedra/app/admin/address/blocks/[code]/route.ts`
- `apps/backend/src/api/sedra/app/admin/address/blocks/refresh/route.ts`
- `apps/backend/src/api/sedra/app/admin/address/blocks/route.ts`
- `apps/backend/src/api/sedra/app/admin/address/schemas/route.ts`
- `apps/backend/src/api/sedra/app/admin/registry/usage/route.ts`
- `apps/backend/src/api/sedra/app/ai/authorization-options/route.ts`
- `apps/backend/src/api/sedra/app/ai/authorizations/route.ts`
- `apps/backend/src/api/sedra/app/ai/permissions/route.ts`
- `apps/backend/src/api/sedra/app/businesses/[tenant]/ai/connections/[id]/route.ts`
- `apps/backend/src/api/sedra/app/businesses/[tenant]/orders/[id]/delivery-location/route.ts`
- `apps/backend/src/api/sedra/app/businesses/[tenant]/orders/[id]/location-shares/[share]/revoke/route.ts`
- `apps/backend/src/api/sedra/app/businesses/[tenant]/orders/[id]/location-shares/route.ts`
- `apps/backend/src/api/sedra/sites/location/[token]/route.ts`
- `apps/backend/src/api/store/sedra/carts/[id]/delivery-address/route.ts`
- `apps/backend/src/lib/foulad/address/bh-blocks.data.ts`
- `apps/backend/src/lib/foulad/address/schema.ts`
- `apps/backend/src/lib/foulad/business-modules.ts`
- `apps/backend/src/lib/foulad/capabilities/index.ts`
- `apps/backend/src/modules/address/index.ts`
- `apps/backend/src/modules/address/migrations/.snapshot-foulad-address.json`
- `apps/backend/src/modules/address/migrations/Migration20261129165655.ts`
- `apps/backend/src/modules/address/models/address-schema.ts`
- `apps/backend/src/modules/address/models/geo-area.ts`
- `apps/backend/src/modules/address/models/geo-building.ts`
- `apps/backend/src/modules/address/models/location-share.ts`
- `apps/backend/src/modules/address/service.ts`
- `apps/backend/src/subscribers/order-delivery-snapshot.ts`
- `apps/mcp-gateway/src/tools.ts`
- `apps/mcp-gateway/test/tool-annotations.test.mjs`
- `docs/connector-submission/privacy-and-support-additions.md`
- `docs/connector-submission/reviewer-environment.md`
- `docs/connector-submission/tools.md`
- `docs/support-architecture.md`
- `docs/upstream-sync.md`
- `tools/e2e/mcp-tool-audit.mjs`
- `tools/e2e/onboarding-prod-acceptance.mjs`
- `tools/e2e/onboarding-qa-production.mjs`
- `tools/guard/approved-upstream-patches.txt`
- `tools/guard/upstream-boundary.sh`


#### A2. Already on main, equivalent and superseded (27)

Main has a later version of the same work (most WIP lines are present on main; the rest were rewritten on purpose). Drop the WIP copy.

| File | WIP added lines found on main |
| --- | --- |
| `apps/backend/src/api/foulad/app/ai/authorization-options/route.ts` | 7/8 |
| `apps/backend/src/api/foulad/app/ai/authorizations/route.ts` | 5/6 |
| `apps/backend/src/api/foulad/app/businesses/[tenant]/orders/[id]/location-shares/[share]/revoke/route.ts` | 6/7 |
| `apps/backend/src/lib/foulad/address/core.ts` | 238/243 |
| `apps/backend/src/lib/foulad/address/delivery.ts` | 105/127 |
| `apps/backend/src/lib/foulad/ai-authorization.ts` | 127/138 |
| `apps/backend/src/lib/foulad/ai-connections.ts` | 3/5 |
| `apps/backend/src/lib/foulad/app-auth.ts` | 5/5 |
| `apps/backend/src/lib/foulad/capabilities/address.ts` | 40/41 |
| `apps/backend/src/lib/foulad/capabilities/bookings.ts` | 15/15 |
| `apps/backend/src/lib/foulad/capabilities/marketplace.ts` | 3/3 |
| `apps/backend/src/lib/foulad/gateways/tap.ts` | 2/2 |
| `apps/backend/src/lib/foulad/onboarding/business-registry.ts` | 90/96 |
| `apps/backend/src/lib/foulad/onboarding/policy.ts` | 10/10 |
| `apps/backend/src/lib/foulad/onboarding/provisioning.ts` | 7/7 |
| `apps/backend/src/lib/foulad/payment-providers.ts` | 2/2 |
| `apps/mcp-gateway/src/index.ts` | 22/24 |
| `apps/mcp-gateway/test/oauth-flow.test.mjs` | 2/2 |
| `apps/mcp-gateway/wrangler.jsonc` | 1/1 |
| `docs/address-intelligence.md` | 94/101 |
| `docs/connector-submission/README.md` | 98/102 |
| `docs/connector-submission/evidence.md` | 36/38 |
| `docs/launch-readiness.md` | 86/92 |
| `docs/mcp-authorization.md` | 30/60 |
| `tools/e2e/address-acceptance.mjs` | 187/190 |
| `tools/e2e/mcp-oauth-acceptance.mjs` | 241/253 |
| `tools/e2e/onboarding-acceptance.mjs` | 25/29 |


#### B. Still unique and valuable (30 files, 7 groups)

| Group | File |
| --- | --- |
| B1 Checkout sign-in policy | `apps/backend/src/api/foulad/app/businesses/[tenant]/checkout-settings/route.ts` |
| B1 Checkout sign-in policy | `apps/backend/src/api/middlewares.ts` |
| B1 Checkout sign-in policy | `apps/backend/src/api/sedra/app/businesses/[tenant]/checkout-settings/route.ts` |
| B1 Checkout sign-in policy | `apps/backend/src/api/store/foulad/tenant/route.ts` |
| B1 Checkout sign-in policy | `apps/backend/src/lib/foulad/capabilities/merchant-ops.ts` |
| B1 Checkout sign-in policy | `apps/backend/src/lib/foulad/checkout-policy.ts` |
| B1 Checkout sign-in policy | `apps/backend/src/lib/foulad/mcp-coverage.ts` |
| B1 Checkout sign-in policy | `docs/mcp-coverage.md` |
| B2 Email provider adapter | `apps/backend/src/lib/foulad/email.ts` |
| B3 Unpaid-order report fix | `apps/backend/src/lib/foulad/capabilities/intelligence.ts` |
| B3 Unpaid-order report fix | `apps/backend/src/lib/foulad/reporting.ts` |
| B4 Truthful delivery claim | `apps/backend/src/lib/foulad/website-templates.ts` |
| B5 Storefront UX, SEO and AI-readable feeds | `apps/backend/src/api/foulad/customer/auth/providers/route.ts` |
| B5 Storefront UX, SEO and AI-readable feeds | `apps/backend/src/api/foulad/sites/directory/route.ts` |
| B5 Storefront UX, SEO and AI-readable feeds | `apps/backend/src/api/sedra/sites/directory/route.ts` |
| B5 Storefront UX, SEO and AI-readable feeds | `apps/backend/src/lib/foulad/capabilities/catalog.ts` |
| B5 Storefront UX, SEO and AI-readable feeds | `apps/backend/src/lib/foulad/website.ts` |
| B5 Storefront UX, SEO and AI-readable feeds | `apps/site/src/index.ts` |
| B5 Storefront UX, SEO and AI-readable feeds | `apps/storefront/src/account.tsx` |
| B5 Storefront UX, SEO and AI-readable feeds | `apps/storefront/src/address.ts` |
| B5 Storefront UX, SEO and AI-readable feeds | `apps/storefront/src/feeds.ts` |
| B5 Storefront UX, SEO and AI-readable feeds | `apps/storefront/src/index.tsx` |
| B5 Storefront UX, SEO and AI-readable feeds | `apps/storefront/src/views.tsx` |
| B6 Catalog image sizes and media allowance | `apps/backend/src/lib/foulad/catalog-images.ts` |
| B6 Catalog image sizes and media allowance | `apps/backend/src/lib/foulad/entitlement-catalog.ts` |
| B6 Catalog image sizes and media allowance | `apps/backend/src/lib/foulad/media-library.ts` |
| B6 Catalog image sizes and media allowance | `apps/backend/src/migration-scripts/optimise-catalog-images.ts` |
| B6 Catalog image sizes and media allowance | `apps/media/src/index.ts` |
| B6 Catalog image sizes and media allowance | `apps/storefront/src/site.tsx` |
| B7 Architecture constitution | `docs/constitution.md` |


#### C. Obsolete or conflicting: drop (11)

| File | Why it must not be reused |
| --- | --- |
| `apps/backend/src/api/foulad/sites/location/[token]/route.ts` | reads client IP from cf-connecting-ip / left-most X-Forwarded-For; main uses clientIp() with SEDRA_TRUSTED_IP_HEADER |
| `apps/backend/src/api/store/foulad/carts/[id]/delivery-address/route.ts` | same spoofable client-IP read as above |
| `apps/backend/src/lib/foulad/__tests__/ai-authorization.unit.spec.ts` | asserts Claude is verified by redirect host alone; main pins CIMD metadata URL plus callback |
| `apps/backend/src/lib/foulad/__tests__/gateways.unit.spec.ts` | tests the browser-result BENEFIT flow above |
| `apps/backend/src/lib/foulad/__tests__/registry-providers.unit.spec.ts` | old lookupRegistration signature (main passes { live: true }); would fail |
| `apps/backend/src/lib/foulad/account-center.ts` | saving a profile address feeds the building cache (contribute: true); address v2 on main removed this on purpose (only fulfilled orders contribute) |
| `apps/backend/src/lib/foulad/gateways/benefit.ts` | trusts the browser-posted BENEFIT result; main closes BENEFIT and the BENEFIT branch verifies by server inquiry |
| `apps/backend/src/migration-scripts/address-intelligence-setup.ts` | writes sedra_address into every saved customer address; main derives it on read (minimum-necessary) |
| `apps/mcp-gateway/src/authorize.ts` | pre-canonical-root sign-in flow; main has browser-bound sign-in, strict audiences, signed identity |
| `docs/payments.md` | documents the browser-result BENEFIT flow |
| `tools/e2e/gateways-sandbox-acceptance.mjs` | expects BENEFIT sessions to open from browser results; main asserts they are refused |

## 5. Assignment registry (rebuilt 2026-11-30)

The sources are the handoff, `sedra-internal-contracts/ASSIGNMENTS.md` (`273b385`), the onboarding hand-off note and
the branches as pushed. Every session and subagent now runs in Claude Code cloud. There is no Mac mini.

| Who | Owns | Branch or place | Doing when it stopped | State | Needs to restart |
| --- | --- | --- | --- | --- | --- |
| Sedra-Core (lead, this session) | Orchestration; the only one who merges to `foulad/main` and deploys; workstreams 5 (storefront and checkout) and 11 (DevOps and docs); `ASSIGNMENTS.md` | `foulad/main`, docs branches | Moving to the cloud | active | Done: this note. Next: release order in section 8 |
| Onboarding session ("Verify onboarding production deploy") | Workstream 4: QA invitation safeguards, isolated QA businesses, MCP merchant-acceptance checklist, Sedra-Apple Build 9 answers; also the owner's QA invitation mechanism | `wip/onboarding-invitations-2026-11-30` `f30ebe7477`, worktree `/home/user/sedra-rc`; also `feat/address-intelligence` (`rel-wt` on the Mac, 13 uncommitted files) | Release candidate prepared; its local and production runs had not started | active in cloud (approved next release) | Its own note's steps 1-5. The 13 uncommitted `rel-wt` files were only on the Mac: the session must say whether they matter |
| Sedra-Apple (separate session; iOS app) | The Sedra iOS app; consumer of `api.sedra.one` and of `sedra-internal-contracts`; author of the Living Office proposal (`apple/living-office` skill, merged) | its own repo; skills under `sedra-agent-skills` | Building against production | active | Keep production stable. Notices due before each relevant deploy: BENEFIT sandbox at checkout, `platform_subdomain_reserved`, new scopes (`memory:*`, `apps:*`), checkout sign-in policy, Living Office Core contracts |
| QA reviewer (subagent, workstream 10) | Independent security and QA review; nothing deploys without it | `qa/security-review-benefit-v2` (and future `qa/*`) | Paused at the weekly limit before starting the BENEFIT v2 review | stopped (limit; `ASSIGNMENTS.md` says it resumes 2026-12-02 03:00) | Brief R1 |
| Payments subagent (workstream 3) | Payment gateways | `feat/benefit-server-verification` `2661b54796` | Finished V1/V5, waiting for QA | waiting | Only if QA finds something. V2-V4 need BENEFIT's test terminal |
| Business Partner subagent (workstream 13, Assignment A) | AI Business Partner plus the Living Office shared model with Apple | `feat/ai-business-partner-architecture` `b5e053480a` | Phase 1/2 slice; Living Office contracts not started in code | stopped (weekly limit) | Brief R3 |
| App Store subagent (workstream 14, Assignment B) | App Store and extensions | `feat/app-store-architecture` `24954ebcd5` | Phase 1 done; hand-off items open (3.3) | stopped by the user | Brief R4 |
| Isolation subagent (workstream 12) | Test reliability: per-run fixtures, own DB per backend, `clone-db.sh` | `chore/e2e-fixture-isolation` `58245294e9` | Rebasing onto main | stopped by the user | Brief R2 |
| Agent Skills subagent (workstream 17) | `sfoulad/sedra-agent-skills` | `core/skill-corrections`, `core/external-review-gap-fill`, `core/commerce-skills` (WIP); consolidation PR #2 | Paused at the weekly limit | **handled by another agent now**; not restarted from here | Brief R5 (pending items only) |
| Multi-domain subagent (workstream 15) | Multi-domain storefronts | `feat/multi-domain-storefronts` `c736547b25` | Registry and routing slice done | waiting for QA | Restart only for QA fixes. Sedra-Core writes the 7-decision questionnaire |
| Identity subagent (workstream 2) | Auth configuration docs | `docs/auth-configuration` `198231aca6` | Done | done | None. Sedra-Core lands the docs commit |
| Audit subagent (workstream 16) | Cloudflare capability audit | `docs/cloudflare-capability-audit` `9b96cb0998` | Done | done | None. The `api.sedra.one` behind Cloudflare plan (audit §5) is unwritten and belongs to Sedra-Core |
| Address subagent (workstream 7) | Address Intelligence | deployed `5f6b5b3867`; cleanup in the race-fix branch | Done; cleanup approved by the owner | deployed | None; the cleanup ships with the race fix |
| MCP subagent (workstream 1) | AI, MCP, OAuth | deployed `be2a2f132e`, Worker `4c7daba9` | Done | deployed | None until the owner creates the Google and Apple web registrations |
| Unassigned | 6 website engine and media (B6 now has work); 8 support (support mailbox, owner); 9 plans (commercial free plan, owner) | none | none | idle / owner | Owner decisions |

## 6. Restart briefs

Every brief carries these **owner rules**:

- No additional spending: no paid services, plans, add-ons or lookups.
- Claude API credits are reserved for Sedra product intelligence. Do not use them for development or QA.
- Never force-push over diverged remotes. Make a new branch instead.
- Never leave production half-deployed (backend, Workers and migrations go together or not at all). Only
  Sedra-Core deploys.
- Sedra-Apple tests against production (`api.sedra.one`): keep it stable; changes are additive; notify Apple
  before changing behaviour it can see.
- Merchant-facing knowledge stays separate from internal engineering instructions (public docs, merchant skills
  and `llms.txt` never carry internal contracts, admin routes or engineering rules).
- No Mac mini. Everything runs in Claude Code cloud.

Also for every brief:

- Work in your own worktree; symlink `node_modules` from `/home/user/sedra` (root, `foulad/apps/backend`,
  `foulad/apps/mcp-gateway`).
- Do not change the shared clone's checkout.
- Do not start servers on :9000, :9177 or :9277, do not run e2e suites unless Sedra-Core asks, do not use `pkill`.
- Never commit secrets, merchant ids or provider portal details (the repository is public).
- Check with `npx medusa build`, then `npx tsc --noEmit`, then
  `TEST_TYPE=unit NODE_OPTIONS=--experimental-vm-modules npx jest --forceExit --silent src/lib/foulad`
  (`PATH=/usr/local/bin:$PATH`, Node 24).

### R1. QA reviewer (restart first, when the weekly limit allows)

- **Goal:** an independent security and QA verdict on four branches, in this order:
  1. `fix/cache-cleanup-and-cancel-race` (rebased onto `wip/onboarding-invitations-2026-11-30`);
  2. `feat/benefit-server-verification` `2661b54796`;
  3. `feat/multi-domain-storefronts` `c736547b25`;
  4. `chore/e2e-fixture-isolation` (after R2 pushes its rebased branch).
- **Branch:** `qa/security-review-benefit-v2` (= `2661b54796`) for BENEFIT. New `qa/security-review-<topic>`
  branches for the others, holding QA tests only.
- **Done so far:**
  - Earlier BENEFIT review found V1 (inquiry followed redirects with the tranportal password) and V5 (unbounded
    responses). The QA test `benefit-inquiry-qa.unit.spec.ts` (`fb6a4641bb`) is included unchanged in the branch.
  - Cloud results: the race fix is proven (8/8 accepted on old code, 1 accepted on new code, customer-accounts
    10/10, cleanup unit 3/3).
  - All four branches build, typecheck with 0 errors and pass the unit tests (section 2).
- **Next:**
  - Race fix: review the conditional UPDATE in `account-center.ts` `requestOnOrder`. Check the 3.1 notes: the
    run-once script, the time-of-check gap, the commit message.
  - BENEFIT: confirm that the only path to capture is the server inquiry and that live mode is refused in the
    adapter and in `initiatePayment`. Confirm sandbox checkout reaches only the test host. Port the WIP's replay
    and forgery ideas (`wip/main-checkout` `gateways-sandbox-acceptance.mjs`) to the inquiry flow if they are
    missing.
  - Multi-domain: reserved-word safety, host normalisation, cache keys.
  - Isolation: no production mutation, policy restore in `finally`.
  - Report per branch: pass, or findings with severity.
- **Constraints:**
  - Review only; do not fix product code (findings go back to the owning subagent).
  - No production runs (the onboarding session and Sedra-Core own production regressions).
  - V2-V4 stay "pending BENEFIT test terminal".

### R2. Isolation subagent (restart second: small, and it makes every later regression reliable)

- **Goal:** land per-run fixtures, one DB per backend (`clone-db.sh`) and the policy restore in `finally`.
- **Branch:** `chore/e2e-fixture-isolation` `58245294e9` (4 commits). Push the rebased result as
  `chore/e2e-fixture-isolation-v2`; never force-push the old branch.
- **Done so far:**
  - The fixture isolation itself.
  - Paging through test businesses, a run-owned listing product, releasing paid orders.
  - The media lock and the rate-limit waits.
  - The published-products fix (`b88ca2a144`; it supersedes `fix/e2e-published-products`).
  - Unit 25 suites, 168 tests pass; `tsc` 0.
  - Trial rebase onto main: clean.
- **Next:**
  - Wait until the onboarding release is on main, then rebase onto it.
  - Resolve the single conflict in `foulad/tools/e2e/onboarding-acceptance.mjs`: keep the release's
    `DATABASE_URL` psql path and the branch's `PG_DB` derived from `DATABASE_URL`.
  - Re-check that main's minimum-necessary AI assertions in `merchant-ai-acceptance.mjs` (`76fb253386`) survive.
  - Ask Sedra-Core for one local suite run on the integration backend. Then QA.
- **Constraints:** test tooling only; no product code; never point a suite at production.

### R3. Business Partner subagent (owner priority: restart as soon as limits allow, in parallel with R1)

- **Goal:** Assignment A (persistent business memory, objectives, plans, assignments, decisions, recommendations,
  cross-assistant continuity through MCP) plus **one shared Living Office model with Sedra-Apple**. The shared
  model covers specialists, assignments, activity reporting, personalisation, scheduled reviews, approvals,
  notifications and persistent context.
- **Branch:** `feat/ai-business-partner-architecture` `b5e053480a`. Continue on a new branch
  `feat/ai-business-partner-v2` from it, and rebase onto main (clean today).
- **Done so far:**
  - The `business-memory` module (migration `…205916`), 34 `memory.*` capabilities, the scopes, the workspace
    routes, the job, the gateway prompt and `docs/ai-business-partner.md`.
  - Build ok, `tsc` 0, gateway offline tests 16/16.
- **Next:**
  1. Fix the failing cursor test by fixing the cursor (3.2 finding 1).
  2. Write the Living Office Core contracts that are **not** in the branch:
     - specialists and their mapping to capabilities;
     - `office.assignment.report` (assistant-reported started, in progress, blocked, failed, completed, with
       Core's stale window);
     - the office feed;
     - office personalisation (fixed palette indices and display name only);
     - notification specialist identity and the `origin` label (`system` vs `ai_recommendation`/`assistant`;
       an assistant can never present itself as Sedra).

     Take them from the `sedra-living-office` skill in `sedra-agent-skills` main and confirm them with
     Sedra-Apple before coding.
  3. Bring the doc up to date (migration name, `SCOPE_INFO` note).
  4. Regenerate `mcp-coverage.md` and `mcp-tool-catalog.md`.
  5. Commit the Postgres smoke script, run against a private clone of the dev DB only.
  6. Hand the 8 open questions in doc §9 to Sedra-Core.
- **Constraints:**
  - Additive only.
  - Assistants propose; a person decides.
  - No server-side model calls (owner question 7 is undecided, and API credits are reserved).
  - Personal data stays screened out.
  - Merge order with the App Store: whoever lands second resolves the 4 registration files.

### R4. App Store subagent (restart after R3 is under way)

- **Goal:** Assignment B (App Store and extension ecosystem). Finish Phase 1 for review, then Phase 1b.
- **Branch:** `feat/app-store-architecture` `24954ebcd5`. Continue on `feat/app-store-v2`.
- **Done so far:** all of Phase 1 in §17 of `foulad/docs/app-store.md` (3.3): the module and migration
  `…211441`, the manifest and JSON Schema, 15 first-party entries, 19 `apps.*` capabilities, 2 routes, the signed
  webhook outbox, 26 unit tests passing, `tsc` 0.
- **Next:**
  1. A real commit message.
  2. Regenerate `mcp-coverage.md` and `mcp-tool-catalog.md`.
  3. Commit the Postgres smoke script.
  4. Write the Sedra-Apple brief for §11 screens.
  5. Hand Sedra-Core the 14 decisions in §18.
  6. Then Phase 1b:
     - event producers for orders, fulfilments, refunds, products, stock and bookings;
     - DNS pinning to close the rebinding gap;
     - `apps.admin.suspend`;
     - portal pages, kept separate from the private contracts.
- **Constraints:**
  - External-only third-party code (Workers for Platforms is a paid add-on: owner decision).
  - No prices or revenue-share numbers.
  - Secrets never in responses, audit or logs.

### R5. Agent Skills (handled by another agent: pending items only)

- Branches: `core/skill-corrections` `7e51239`, `core/external-review-gap-fill` `8652620`, `core/commerce-skills`
  `ecc5db1` (WIP). Consolidation draft PR #2 is open from `core/skills-consolidation-2026-11-30` `b454cc5`.
  `apple/living-office` is merged (PR #1).
- Pending from the handoff:
  - open the PRs after review;
  - Apple's asks: keep `metadata.sources`, bump versions plus CHANGELOG, avoid duplication (§6), keep
    merchant-skill MCP exposure behind owner approval;
  - foulad-os plugin enablement is not done;
  - the skills must not contradict the BP and Living Office contracts that R3 writes.

### R6. Storefront and checkout porting (new; proposed owner: Sedra-Core, or a new storefront subagent)

- **Goal:** port the 7 valuable groups in 4.1 out of `wip/main-checkout-2026-11-30`.
- **Order:**
  1. B3 and B4 (small fixes);
  2. B1 (after the owner decides the default);
  3. B2 (after the email setup);
  4. B6;
  5. B5 (after multi-domain lands and the ADR 0006 decision).
- **Branches:** new branches from main, one per group. Keep the WIP branch as an archive until every group is
  ported or rejected.
- **Constraints:**
  - Never merge or cherry-pick the WIP commit.
  - Do not reuse anything in category C.
  - Every Worker change ships together with its backend change.

## 7. Related repositories

| Repository | State | Pending | Owner |
| --- | --- | --- | --- |
| `sfoulad/sedra-internal-contracts` (private) | main `273b385`. `ASSIGNMENTS.md` is out of date (stale SHAs `50bd3fc61e` and `fa1a4b0770`, App Store has no SHA, Mac-based integration rule, no row for the race fix or Sedra-Apple). Contracts: `app-admin.openapi.yaml`, `app-account-security.openapi.yaml` | Update proposed on `core/assignments-cloud-move-2026-11-30` (draft PR). New internal contracts for BP and App Store admin views only once those merge | Sedra-Core |
| `sfoulad/sedra-developers-by-foulad` (portal) | `feat/mcp-oauth-login-docs` `bc1c16c`, one commit on main `18ce48b` (the Claude guide becomes "sign in to Sedra and approve") | **Not publishable yet.** It describes Apple, Google, email or phone sign-in on the MCP page, but production has only the connect code until the owner creates the Google and Apple web clients and email is configured. Publish once M3/M4 pass | Sedra-Core |
| `sfoulad/sedra-agent-skills` | main `3071c10` (Living Office skill merged); see R5 | R5 | Agent Skills (another agent) |
| `sfoulad/sedra` cloud-session PRs | #29-#32 drafts (cloud setup, CI typecheck, local fixture, production acceptance workflow) | Review with the release plan; #32 may replace the lost `.seed-secrets.prod.json` handling | Sedra-Core |

## 8. Recommended release order

1. Onboarding release `f30ebe7477` (onboarding session).
2. Race fix rebased onto it (after R1 QA), then the production regression.
3. BENEFIT sandbox verification (after R1 QA and the Apple notice).
4. Isolation v2 (tooling; it does not deploy behaviour).
5. Multi-domain (after QA, the reserved-word production check, the Apple notice and the owner's answers).
6. Business Partner, then App Store (both unreviewed; owner priority on BP).
7. The storefront and checkout ports (R6) as they become ready.

Docs (auth configuration, Cloudflare audit) can land on main at any point as docs-only commits.

## 9. Decisions needed from the owner

1. **Lost Mac-only material.**
   - `.seed-secrets.prod.json` (reserved production test identities) and the token list in the Mac Guardian
     `ENVIRONMENT.md` are gone.
   - Decide: regenerate the production test identities (and revoke the old ones), or adopt PR #32
     (GitHub Actions with QA-only credentials).
   - Re-enter Railway, Cloudflare and GitHub tokens as cloud environment secrets.
   - The 13 uncommitted `feat/address-intelligence` files in `rel-wt` are lost unless the onboarding session has
     them.
2. **Living Office.** The shared model was not in the BP branch. Confirm R3 should write it from Apple's skill
   and agree it with Sedra-Apple first.
3. **Business Partner** open questions (doc §9, 8 items). Especially Q7: is there a server-side Sedra assistant,
   and does it use the reserved Claude credits?
4. **App Store** decisions (doc §18, 14 items: 9 architectural, 5 commercial).
5. **Multi-domain:** 7 decisions (questionnaire to be written by Sedra-Core).
6. **Checkout sign-in policy (B1):** keep the platform default "guest allowed" until customer sign-in is live, and
   when to switch `SEDRA_SIGN_IN_REQUIRED_DEFAULT`.
7. **Storefront scripts (B5):** amend ADR 0006 (`script-src 'none'`) for `/s.js` and the Firebase phone page, or
   drop those parts.
8. **Catalog image sizes (B6):** allow a deploy-time script that writes derived images to R2 (free tier).
9. **Constitution (B7):** approve it, and settle "no paid AI inference" against "Claude credits reserved for Sedra
   product intelligence".
10. Still open from the handoff:
    - Google web client and Apple Services ID for MCP direct sign-in;
    - Cloudflare Email Service setup (Workers Paid confirmation, DMARC, domain onboarding);
    - steps and risks for putting `api.sedra.one` behind Cloudflare before any DNS change (Sedra-Core to write it);
    - free plan values;
    - Firebase and real SMS;
    - deleting old QA businesses;
    - the support mailbox;
    - the Edge registry reference that came back as the wrong business (private registry, row 4).
11. **Housekeeping:** OK to delete `fix/e2e-published-products` after isolation v2 merges, and to archive
    `wip/main-checkout-2026-11-30` once R6 is done.

## 10. Addendum (2026-11-30, later): the "lost" Mac commits `50bd3fc61e` and `fa1a4b0770`

Section 1 said both commits were local Mac commits and are gone. **That is wrong: neither is lost.** Both were
pushed to GitHub and later replaced by force-pushes of rebased versions. GitHub still holds the objects, and they
can be fetched by SHA.

### Evidence

- The repository activity API (`gh api repos/sfoulad/sedra/activity`) records the pushes (times UTC):

  | Time | Event | Branch | Before -> after |
  | --- | --- | --- | --- |
  | 2026-11-29 19:53:50 | branch created | `feat/ai-business-partner-architecture` | `0000000000` -> `50bd3fc61e` |
  | 2026-11-29 20:10:10 | branch created | `chore/e2e-fixture-isolation` | `0000000000` -> `fa1a4b0770` |
  | 2026-11-29 21:02:48 | force push | `chore/e2e-fixture-isolation` | `fa1a4b0770` -> `58245294e9` |
  | 2026-11-29 22:32:53 | force push | `feat/ai-business-partner-architecture` | `50bd3fc61e` -> `b5e053480a` |
  | 2026-11-30 05:56:17 | push | `feat/ai-business-partner-architecture` | `b5e053480a` -> `7ec58e1ebe` |

- `gh api repos/sfoulad/sedra/commits/<sha>` returns both commits. `git fetch --depth=5 origin <full sha>` retrieves
  them:
  - `50bd3fc61ea7aeabfae66a60f77c412f6283d963`
  - `fa1a4b077005f7ab9b0eade375cb51a6bde91dda`
- `sedra-internal-contracts` history: the SHAs first appear in `ASSIGNMENTS.md` at `4551c20` (2026-11-30 00:17
  +0300, "MCP and address v2 deployed; new workstreams; weekly-limit pause"). That registry row was written from
  the branch tips as first pushed, and was not updated after the rebases. `273b385` and the Mac's final commit
  `863be1d` still carry the stale row. `91aa1c2` (cloud-move recovery, branch
  `core/assignments-cloud-move-2026-11-30`) already corrects the isolation row, but calls `fa1a4b0770` "local-only
  and lost", which this addendum corrects.
- The Mac's final handover (`sedra-internal-contracts` `handoff/sedra-core-final-handover-2026-11-30.md`) lists
  the Business Partner branch at `7ec58e1ebe`. It says "The Mac has no running Sedra-Core servers, subagents or
  unpushed work"; the QA credentials note says the same. The only Mac-only losses on record stay
  `.seed-secrets.prod.json` and the token list (section 1).
- Neither SHA appears in `sedra-agent-skills` history or in the handoff note on `docs/sedra-core-handoff`. No
  pull request exists for either branch.

### What each commit was, and where its content is now

| Lost SHA | Commit | Parent (old base) | Pushed equivalent | Comparison | Lost content |
| --- | --- | --- | --- | --- | --- |
| `50bd3fc61e` | "AI Business Partner: architecture proposal and MVP business memory (memory, objectives, decisions, continuity)" (16 files, +2773/-2) | `a77c1bc765` (main before the MCP security fixes) | `fba93055e7` on `feat/ai-business-partner-architecture` (parent `6c77be0513`) | `git patch-id --stable` **identical**; the 16 files are byte-identical | none |
| `fa1a4b0770` | "E2E: fixture isolation for concurrent and repeated runs" (18 files, +900/-184) | `a16587c5eb` (`fix/e2e-published-products`) | `00d50cb2c8` on `chore/e2e-fixture-isolation` (parent `b88ca2a144`, the same published-products patch rebased onto `6c77be0513`), refined by `73e29b27ca` and `58245294e9` | patch differs only through the rebase onto main's MCP changes (`range-diff`); the rebased version adds rate-limit waits and the shared `api`/`devSignIn` helpers | none |

For `fa1a4b0770`, one assertion differs: "operator credential is not offered `orders_refund`". The rebase dropped
the branch's wording because `foulad/main` already asserts the same thing in `mcp-e2e.test.mjs` ("orders_refund
must be hidden without payments:sensitive"), and the rebased branch keeps main's line. Nothing needs to be
reconstructed.

### Current state of the two branches (for R2 and R3)

- `feat/ai-business-partner-architecture` is now at `7ec58e1ebe`: "Business Partner: stable (database time, id)
  cursors; fix the resume-brief cursor defect", pushed by cloud Sedra-Core on 2026-11-30. It addresses finding 1 of
  section 3.2. The Living Office contracts are still not in the branch. The Business Partner subagent owns this
  branch; this addendum changes nothing there.
- `chore/e2e-fixture-isolation` is still at `58245294e9`. Brief R2 stands.

### Corrections to this note

- Section 1, bullet 2 and section 5: replace "local commits on the Mac and are gone" with "pushed, then replaced by
  rebased force-pushes; recoverable by SHA, nothing lost".
- `ASSIGNMENTS.md` (row 12 in `91aa1c2`) should drop "fa1a4b0770 was local-only and is lost". Rows 12 and 13 on
  `main` should point at `58245294e9` and `7ec58e1ebe`. That is for the next registry update by Sedra-Core; it was
  not changed here.

### Port status of the valuable groups (section 4.1)

Draft PRs to `foulad/main`, each a new branch from `be2a2f132e`, rewritten against main (not cherry-picked):

| Group | Branch | PR |
| --- | --- | --- |
| B3 | `fix/unpaid-excludes-canceled` | #34 |
| B4 | `fix/website-delivery-claims` | #37 |
| B1 | `feat/checkout-sign-in-policy` | #39 |
| B2 | `feat/email-provider-adapter` | #40 |
| B6 | `feat/catalog-image-sizes` | #41 |
| B5 | not ported; assessment in `docs/storefront-recovery-b5` (`foulad/docs/storefront-recovery-b5.md`) | #44 |
| B7 | handled by the governance-docs agent | n/a |
