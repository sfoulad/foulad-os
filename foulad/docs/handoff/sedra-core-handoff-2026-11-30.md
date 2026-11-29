# Sedra Core handoff (2026-11-30, moving to a cloud session)

This note is written by the Sedra Core lead session before the move from the Mac mini to a Claude Code cloud
session. Everything is committed and pushed. Nothing in production is half-deployed.

## Production state

| Item | Value |
| --- | --- |
| foulad/main (Railway, auto-deploys on push) | `be2a2f132e` (deploy df5ab254, SUCCESS) |
| MCP gateway Worker (`foulad-os-mcp`, mcp.sedra.one) | version `4c7daba9` (rollback point `e86631a3`, earlier `c0525141`) |
| Live payments | OFF (`SEDRA_LIVE_PAYMENTS_ENABLED` unset; plus code gates) |
| Address policy | `warn` |
| Registration | invitation-only |

Deployed this cycle, each validated by a green production regression (compat 60/60, app 47/47, core 25/25,
payments 12/12, offline 10/10, customer 9/9, booking 15/15, merchant-ai 10/10, address 11/11, onboarding 10/10):

- Payments hardening (`8af5f51f20`). Sandbox credentials can never reach a live merchant.
- MCP canonical root (`6c77be0513`):
  - https://mcp.sedra.one plus /mcp, with strict per-resource audiences;
  - browser-bound Apple and Google sign-in and fail-closed sessions;
  - signed client identity;
  - `clientIp()` using `SEDRA_TRUSTED_IP_HEADER=x-real-ip`. Verified in production: Railway overwrites X-Real-IP and replaces client-sent XFF; the right-most XFF entry is Railway's edge.
- Address v2 (`5f6b5b3867`): minimum-necessary AI disclosure, checkout guards and branch `sedra_address`.
- Claude verified sign-in (`be2a2f132e`):
  - Claude web and iPhone are pinned to `https://claude.ai/oauth/mcp-oauth-client-metadata` plus redirect `https://claude.ai/api/mcp/auth_callback`.
  - Claude Code is pinned to the loopback `/callback`.
  - The consent text now wraps on mobile.
  - The full production flow passes with a connect code (`foulad/tools/e2e/prod-claude-flow.mjs`). Never follow the final redirect to claude.ai.

## Open work, by branch (all pushed)

| Branch | SHA | State | Next step |
| --- | --- | --- | --- |
| `fix/cache-cleanup-and-cancel-race` | `7570324664` | WIP, not deployed | See below |
| `feat/benefit-server-verification` | `2661b54796` | Ready for QA | BENEFIT server inquiry; sandbox ON, live OFF (code gates); V1/V5 fixed. Needs QA (paused at the weekly limit), then deploy. V2-V4 need BENEFIT's test terminal |
| `qa/security-review-benefit-v2` | `2661b54796` | QA worktree | Starting point of the QA reviewer for item above |
| `feat/multi-domain-storefronts` | `c736547b25` | Ready for QA | Platform-domain registry, routing helpers, `platform_subdomain_reserved`. Needs QA, a production check that no address uses new reserved words, a Sedra-Apple notice, and 7 owner decisions (questionnaire still to write) |
| `chore/e2e-fixture-isolation` | `58245294e9` | Needs rebase | Per-run fixtures, own DB per backend (clone-db.sh), policy restore in finally. Rebase onto main (conflicts in mcp-e2e.test.mjs, core-acceptance.mjs, merchant-ai-acceptance.mjs; keep main's MCP stale-check fixes), then QA and merge |
| `feat/ai-business-partner-architecture` | `b5e053480a` | WIP | Assignment A plus Living Office shared model (specialists, assignments, office.assignment.report, personalization, notifications origin). Unreviewed |
| `feat/app-store-architecture` | `24954ebcd5` | WIP | Assignment B (manifest, installations, MCP). Unreviewed; the subagent was stopped mid-task |
| `docs/cloudflare-capability-audit` | `9b96cb0998` | Done | foulad/docs/cloudflare-capability-audit.md |
| `wip/main-checkout-2026-11-30` | `f838a06ad8` | Needs triage | The old uncommitted main-checkout work (storefront/checkout policy, catalog images, early address and registry routes). Much of it was later reimplemented on main; compare before reusing |
| `docs/auth-configuration` | `198231aca6` | Done (docs) | Google and Apple owner checklist |
| `fix/e2e-published-products` | `a16587c5eb` | Superseded | Folded into the isolation branch |

`fix/cache-cleanup-and-cancel-race` contains:
- `migration-scripts/address-cache-cleanup-approved.ts`: the owner APPROVED soft-deleting the 6 unreferenced v1 building-cache entries. It applies only if the candidate set equals the 6 approved id hashes, and otherwise logs and changes nothing. It has a unit test.
- `account-center.ts` `requestOnOrder`: an atomic conditional UPDATE so a cancellation or return request is once-only under concurrency (409 `request_already_open`).
- `customer-accounts-acceptance.mjs`: a check that fires 8 concurrent cancellation requests (exactly 1 accepted, 7 refused, 1 stored) plus a sequential repeat. Next: run that check against the OLD code to show it detects the race, then against the new code, then QA, deploy, and the production regression.

Other repositories:
- `sfoulad/sedra-agent-skills`: branches `core/skill-corrections`, `core/external-review-gap-fill` and `core/commerce-skills` (WIP) are pushed. Open PRs after review. Apple asked to keep `metadata.sources`, bump versions plus CHANGELOG, avoid duplication (§6), and keep merchant-skill MCP exposure behind owner approval. foulad-os plugin enablement is not done yet.
- `sfoulad/sedra-internal-contracts`: ASSIGNMENTS.md registry (private).
- Portal `sedra-developers-by-foulad`: `feat/mcp-oauth-login-docs` (publish after MCP docs are final).
- Not mine: `rel-wt` (`feat/address-intelligence`, 13 uncommitted files) belongs to the "Verify onboarding production deploy" session, under its own scratchpad.

## Owner decisions and actions pending

- **MCP direct sign-in.** Production has only the connect code because these are missing:
  - Google: a "Web application" OAuth client in the project of iOS client 159424665790. JS origin `https://mcp.sedra.one`, redirect URI `https://mcp.sedra.one/authorize/google`. Then set Worker var `GOOGLE_WEB_CLIENT_ID` and add the id to Core `GOOGLE_AUDIENCES`.
  - Apple: a Services ID (e.g. `com.sedra.web`), primary App ID `com.sedra.app`, domain `mcp.sedra.one`, return URL `https://mcp.sedra.one/authorize/apple`. Then set Worker var `APPLE_SERVICES_ID` and add it to Core `APPLE_AUDIENCES`.
  - Email: Cloudflare Email Service (owner chose it). Needs Workers Paid confirmed, a DMARC choice, onboarding sedra.one in Email Sending (DNS records) and the `sedra-email` Worker. The design is in the Cloudflare audit.
- **api.sedra.one behind Cloudflare** (WAF and rate limiting): the owner wants exact steps and risks BEFORE any DNS change. Not written yet. Inputs are in the audit, §5. Key risks:
  - Railway's custom-domain certificate validation;
  - `clientIp` must switch to `CF-Connecting-IP`, trusted only from Cloudflare ranges;
  - provider webhooks and native clients must not be challenged;
  - Server-Sent Events and streaming must not be buffered.
- **Multi-domain:** 7 decisions. Recommended answers are in the branch's docs; the questionnaire is still to write.
- **Living Office and AI Business Partner:** owner priority. One shared model with Apple (specialists, assignments, activity reporting, personalization, scheduled reviews, approvals, notifications, persistent context). Apple's proposed contracts are recorded in the BP branch brief.
- **QA invitation mechanism and the extended MCP merchant-acceptance checklist** belong to the onboarding session (the owner's message was forwarded).

## Subagent status at handoff

All subagents are stopped. Their work is on the branches above. The QA, Business Partner and Agent Skills subagents stopped at the weekly limit; App Store and test isolation were stopped by the user. Restart each with a fresh brief from this note.

## Local-only items the cloud environment needs (names only; values are set by the owner)

- `foulad/apps/backend/.seed-secrets.json`: local seed identities (regenerated by `tools/e2e/qa-fixtures.mjs`).
- `foulad/apps/backend/.seed-secrets.prod.json`: reserved production test identities for production suites. Copy it from the Mac securely.
- `~/medusa/.secrets/edge.md`: the Edge.bh key. Not needed in the cloud; production has `EDGE_API_KEY` in Railway.
- Railway, Cloudflare and GitHub tokens: see the environment-variable list in the Mac Guardian ENVIRONMENT.md.
