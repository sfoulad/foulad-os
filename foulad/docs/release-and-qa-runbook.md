# Release and QA runbook (cloud sessions)

How a Sedra Core change goes from a cloud development session to production, and how production is accepted,
without any cloud session holding a production credential. Production acceptance runs only in GitHub Actions
(`.github/workflows/foulad-production-acceptance.yml`), with dedicated QA credentials stored as secrets of the
GitHub environment `production-qa`.

| Stage | Where | Credentials |
| --- | --- | --- |
| 1. Development | Claude Code cloud session (SessionStart hook) | local only (local `FOULAD_DEV_AUTH_SECRET`, never the production value) |
| 2. Local QA (release candidate) | same session: `medusa build`, RC on port 9177, local suites | local only |
| 3. Deployment | backend: fast-forward `foulad/main`, Railway auto-deploys; MCP gateway: `foulad-mcp-gateway-deploy` | GitHub push access; the Cloudflare token only in environment `production-deploy` |
| 4. Post-deploy validation | `foulad-production-acceptance`, started by Railway's deployment status (or by hand), approved by the owner | environment secrets of `production-qa`, released only to `foulad/main` after approval |

## 1. Development

The SessionStart hook (`foulad/tools/cloud/session-start.sh`, branch `chore/cloud-session-setup`, PR #29) runs only
when `CLAUDE_CODE_REMOTE=true`. It starts Postgres and Redis, runs `medusa db:migrate`, seeds an empty database
(`seed:demo` plus the one-time data scripts), starts `medusa develop` on :9000 (log `/tmp/sedra-backend.log`) and
refreshes the QA fixtures (`qa-fixtures.mjs`, using the session's **local** `FOULAD_DEV_AUTH_SECRET`). It never
fails the session; problems are reported in one line and in `/tmp/sedra-session-start.log`.

The local seed writes `foulad/apps/backend/.seed-secrets.json` (mode 600). That file is local-only and is
**not** the production secrets file.

## 2. Local QA: the release candidate on port 9177

### What the Mac session did

Findings from the repository (all fetched branches, `foulad/docs`, `foulad/docs/handoff/`, scripts, package.json):

- Port 9177 appears in two places only: the port registry of `foulad/tools/e2e/README.md` on
  `chore/e2e-fixture-isolation` (58245294e9, "Onboarding session | 9177"), and the handover
  `foulad/docs/handoff/onboarding-release-2026-11-30.md` on `wip/onboarding-invitations-2026-11-30`
  ("Local RC: build `foulad/apps/backend`, start on port 9177 against local Postgres/Redis, and run the local
  suites"). No start script for 9177 is committed anywhere; `foulad/apps/backend/package.json` has only
  `build` (`medusa build`), `start` (`medusa start`), `dev` (`medusa develop`). "RC" in the repository otherwise means
  upstream Medusa's changeset RC mode, unrelated.
- The Mac ran several backends side by side (Lead 9000, Payments 9100, Address 9200, MCP 9300, onboarding session
  9177, workstreams 9400-9499), all on the Docker dev stack `foulad/infra/docker-compose.dev.yml`
  (Postgres `127.0.0.1:55432`, Redis `127.0.0.1:56379`). Under the fixture-isolation rules, a backend that runs the
  write suites while others are tested gets **its own database**, cloned by `foulad/tools/e2e/clone-db.sh
  foulad_os_<workstream>` (`docker exec` into `foulad-os-dev-postgres-1`, `pg_dump -Fc | pg_restore`; never touches
  `foulad_os`), its own Redis db index, and exports the same `DATABASE_URL` to the suites (locks and SQL helpers
  follow it). Those per-run fixtures (`lib/fixtures.mjs`, `RUN_ID`, locks) are on `chore/e2e-fixture-isolation`,
  not yet on `foulad/main`.
- So the Mac RC was: `medusa build` of the branch, then the built server started on 9177 (development mode, so
  developer sessions are unrestricted) against the local Docker Postgres/Redis, probably on a cloned database,
  then the local suites from the handover (`onboarding-acceptance.mjs` 32 checks, `core-acceptance`,
  `app-acceptance`, `customer-accounts-acceptance`, `payments-acceptance`, registry unit tests) with
  `BASE_URL=http://localhost:9177`. The exact command line was never committed; treat the cloud procedure below as
  the canonical one.

### Cloud equivalent

There is no Docker in the cloud container; Postgres and Redis are the services the SessionStart hook started.
`onboarding-acceptance.mjs` runs its SQL through `psql "$DATABASE_URL"` when `DATABASE_URL` is set (commit
f30ebe7477), so no container is needed.

```bash
cd foulad/apps/backend
npx medusa build
# optional, the cloud counterpart of clone-db.sh: a throwaway copy for the RC (the dev backend keeps foulad_os)
createdb -h 127.0.0.1 -U foulad foulad_os_rc && pg_dump -h 127.0.0.1 -U foulad -Fc foulad_os | pg_restore -h 127.0.0.1 -U foulad -d foulad_os_rc --no-owner
cd .medusa/server && ln -sfn ../../node_modules node_modules
# NODE_ENV=development is required: `medusa start` defaults to production, which confines developer sessions
# (no platform admin, test businesses only) and the local suites need the unrestricted local behaviour.
NODE_ENV=development PORT=9177 DATABASE_URL=postgres://foulad:foulad_dev_only@127.0.0.1:55432/foulad_os_rc \
  REDIS_URL=redis://127.0.0.1:56379/7 nohup npx medusa start > /tmp/sedra-rc-9177.log 2>&1 &
until curl -sf localhost:9177/health; do sleep 2; done
```

(Use the host, port and user your session's Postgres actually listens on; without the clone, drop the
`DATABASE_URL`/`REDIS_URL` overrides and the RC shares the dev database.)

Then, one at a time, from `foulad/tools/e2e`:

```bash
export BASE_URL=http://localhost:9177 SECRETS=../../apps/backend/.seed-secrets.json DEV_AUTH_SECRET="$FOULAD_DEV_AUTH_SECRET" \
  SUPERADMIN_EMAIL=superadmin@foulad-os.test DATABASE_URL=<the RC's DATABASE_URL>
node onboarding-acceptance.mjs && node core-acceptance.mjs && node app-acceptance.mjs \
  && node customer-accounts-acceptance.mjs && node payments-acceptance.mjs
(cd ../../apps/backend && npx jest --forceExit src/lib/foulad)
```

Shared-database drift can fail the QA Shop checkout tests: reset `delivery_address_enforcement` to `warn` first.
Stop the RC when done (`kill` the `medusa start` process) and drop `foulad_os_rc` if you cloned it.

Then the boundary guard: `bash foulad/tools/guard/upstream-boundary.sh HEAD` must report no Medusa file modified.

## 3. Deployment

1. Fast-forward `foulad/main` to the tested branch tip (no merge commit, no force push):
   `git push origin <sha>:foulad/main`.
2. Railway auto-deploys pushes to `foulad/main` that touch `foulad/apps/backend/**`. Wait for the deployment of
   **that** commit. No Railway token is needed: Railway's GitHub integration posts a commit status
   `Sedra - sedra-backend` (and a GitHub deployment `Sedra / production`):

   ```bash
   SHA=$(git rev-parse HEAD)
   for i in $(seq 1 60); do
     s=$(gh api "repos/sfoulad/sedra/commits/$SHA/statuses?per_page=100" --jq '[.[]|select(.context=="Sedra - sedra-backend")][0].state // "none"')
     echo "$s"; [ "$s" = success ] && break; [ "$s" = failure -o "$s" = error ] && exit 1; sleep 30
   done
   ```

   The owner-side equivalent with the Railway CLI is
   `railway deployment list --service sedra-backend --limit 1 --json | jq -r '.[0] | .status + " " + .meta.commitHash'`
   (expect `SUCCESS <sha>`). Cloud sessions should not need `RAILWAY_TOKEN` for this.

## 4. Post-deploy validation (GitHub Actions)

The run starts by itself when Railway reports a successful deployment (`deployment_status` of the GitHub
deployment "Sedra / production" that Railway's integration creates), or by hand: **Actions →
foulad-production-acceptance → Run workflow** on `foulad/main` (or `gh workflow run foulad-production-acceptance.yml
--ref foulad/main -f suites=all`). A cloud session may dispatch it: nothing runs with secrets until the owner
approves. On the first chained run, check that the environment's `foulad/main` branch rule accepts the
deployment's ref; if it does not, dispatch by hand.

1. `preflight` (no secrets): refuses any ref but `foulad/main`, prints the workflow file's sha256 and the last
   commits that changed the workflow and `foulad/tools/e2e`, then waits for the Railway status of the commit
   (`wait_for_deploy=true`; use `false` for a commit without backend changes).
2. The owner reads the preflight summary and approves the `production-qa` deployment.
3. `acceptance` runs sequentially, one suite per step, each with only the variables it reads (table below):
   checklist (`onboarding-checklist-production`, `mcp-merchant-acceptance-production`, `prod-claude-flow` only if it
   is ever committed), then the regression (`compat-check`, `onboarding-prod-acceptance`, `address-acceptance`,
   `core-acceptance`, `app-acceptance`, `customer-accounts-acceptance`, `booking-acceptance`,
   `merchant-ai-acceptance`, `offline-payments-acceptance`, `payments-acceptance`). A failing suite does not stop the
   following ones; the job fails at the end.
4. Expected results (last known): checklist A1-A20 18 PASS + 2 OWNER-ONLY (A2, A3), S1-S6 PASS; MCP 5 PASS
   (M1, M2, M5, M6, M7), NOT CONFIGURED M3/M4, NOT AVAILABLE M8; every regression suite passes.
5. Report to the owner, keeping the automated results separate from MANUAL real-merchant acceptance (the 5 manual
   Claude iPhone steps printed by the MCP suite).

`onboarding-qa-production.mjs` (consumes single-use production invitations) is intentionally not in the workflow.

## Credential matrix (production)

Every suite also reads `BASE_URL` (`https://api.sedra.one`). None needs `DATABASE_URL` in production (booking's SQL
time travel runs only against localhost). `PLATFORM_ADMIN_TESTS` must never be `1` in production (the workflow sets
`0`). `SUPERADMIN_EMAIL` / `QA_OWNER_EMAIL` are left at their default `superadmin@foulad-os.test`, a reserved test
identity that production confines to test businesses (not a platform admin).

| Suite | Env vars read | `SECRETS` file fields read |
| --- | --- | --- |
| onboarding-checklist-production | `DEV_AUTH_SECRET`, `SECRETS`, `ALLOW_DEMO_MUTATIONS=1` | none (parses the file only); signs in `qa-sedra-reviewer@example.com` and fresh `qa-sedra-checklist-<run>@example.com` |
| mcp-merchant-acceptance-production | `DEV_AUTH_SECRET`, `GATEWAY` (default `https://mcp.sedra.one`), `QA_OWNER_EMAIL` | none (no `SECRETS`) |
| prod-claude-flow.mjs | not in the repository on any fetched branch (Mac-local, untracked); the MCP suite covers the Claude flow | — |
| compat-check | `DEV_AUTH_SECRET`, `SECRETS`, `SUPERADMIN_EMAIL`, `COMPAT_TENANT`, `COMPAT_BOOKING_TENANT`, `PLATFORM_ADMIN_TESTS` | `tenants.qa-shop.publishable_key` (production uses the public Midad key built in) |
| onboarding-prod-acceptance | `DEV_AUTH_SECRET`, `SECRETS`, `ALLOW_DEMO_MUTATIONS` | `tenants.qa-shop.publishable_key`, `api_clients.operator.token` |
| address-acceptance | `DEV_AUTH_SECRET`, `SECRETS`, `ALLOW_DEMO_MUTATIONS`, `SUPERADMIN_EMAIL` | `tenants.qa-shop.publishable_key`, `api_clients.operator.token` |
| core-acceptance | `DEV_AUTH_SECRET`, `SECRETS`, `ALLOW_DEMO_MUTATIONS`, `SUPERADMIN_EMAIL`, `PLATFORM_ADMIN_TESTS` | `tenants.*.publishable_key`; refuses `foulad-store`; checks `midad-store` only if listed |
| app-acceptance | `DEV_AUTH_SECRET`, `SECRETS`, `ALLOW_DEMO_MUTATIONS`, `SUPERADMIN_EMAIL`, `PLATFORM_ADMIN_TESTS`, `REPORT` | `tenants.{qa-shop,qa-market}.{publishable_key,region_id}`, `vendors.qa-vendor-a.owner_email`, `api_clients.operator.token`; refuses any tenant outside qa-shop, qa-market, noqat, arab-backup, foulad-market |
| customer-accounts-acceptance | `DEV_AUTH_SECRET`, `SECRETS`, `ALLOW_DEMO_MUTATIONS` | `tenants.qa-shop.publishable_key`, `api_clients.operator.token` |
| booking-acceptance | `DEV_AUTH_SECRET`, `SECRETS`, `ALLOW_DEMO_MUTATIONS`, `SUPERADMIN_EMAIL`, `PLATFORM_ADMIN_TESTS`, `REPORT`, (`DATABASE_URL` local only) | `tenants.{qa-shop,noqat,qa-market}.publishable_key` |
| merchant-ai-acceptance | `DEV_AUTH_SECRET`, `SECRETS`, `ALLOW_DEMO_MUTATIONS`, `SUPERADMIN_EMAIL` | `api_clients.operator.token` |
| offline-payments-acceptance | `DEV_AUTH_SECRET`, `SECRETS`, `ALLOW_DEMO_MUTATIONS`, `SUPERADMIN_EMAIL` | `tenants.qa-shop.publishable_key`, `api_clients.operator.token` |
| payments-acceptance | `DEV_AUTH_SECRET`, `SECRETS`, `ALLOW_DEMO_MUTATIONS`, `SUPERADMIN_EMAIL`, `PLATFORM_ADMIN_TESTS` | `tenants.noqat.publishable_key`; same tenant allow-list as app |

So production acceptance needs exactly **two** credentials: the QA sign-in secret, and the operator API client
token (`api_clients.operator`; the production suites use it on qa-shop only, and address-acceptance checks that it
is refused on arab-backup). Publishable keys are public by design; region ids are read from `/store/regions`
with the key; the vendor emails are fixed reserved test addresses from the seed.

Other fixture keys, read only outside the production list: `api_clients.isolation_readonly` (alias
`midad_readonly`) and `api_clients.finance` (`acceptance.mjs`, local CI, and the MCP gateway e2e tests
`foulad/apps/mcp-gateway/test/mcp-e2e.test.mjs`), `devices.QATM-001` / `devices.FATM-001`, `isolation_owner`,
`midad_owner`, `platform_admin` (local acceptance and `qa-fixtures.mjs`, which uses platform-admin routes and cannot
run on production). No suite reads `firebase_phone_test`: production phone checks use the developer/QA verifier
with fictional `+1 NXX 555-01XX` numbers, so no Firebase test number is needed.

**Fixtures at run time.** The suites call `loadFixtures()` (`foulad/tools/e2e/lib/env-fixtures.mjs`): with
`QA_PK_QA_SHOP`, `QA_PK_QA_MARKET`, `QA_PK_NOQAT`, `QA_PK_ARAB_BACKUP` (optional), `QA_OPERATOR_TOKEN` (and optionally
`QA_ISOLATION_READONLY_TOKEN`, `QA_FINANCE_TOKEN`, `QA_REGION_QA_SHOP`, `QA_REGION_QA_MARKET`) set, it builds the
object from them; otherwise it reads the local `SECRETS` file as before. No secrets file exists for production.

### What the production `FOULAD_DEV_AUTH_SECRET` grants

Production has `NODE_ENV=production`, so `devSessionsRestricted()` is true and the secret grants only:

- `POST /sedra/app/auth/dev`: sign-in for **reserved test emails only** (`*.test`, `*.example`, `*.localhost`,
  `example.com/net/org`), creating the account if needed; never a platform admin (the super-admin bootstrap is
  skipped for restricted dev sessions); every request of such a session is passed through
  `confineToTestBusinesses()`, which drops memberships and vendor scopes of non-test businesses and forces
  `platformAdmin: false`. Refresh tokens of these sessions live 60 days, access tokens 30 minutes.
- Customer and merchant email sign-in (`x-sedra-dev-secret`): the one-time code is returned instead of mailed, test
  emails only.
- Developer phone verification: fictional `+1 NXX 555-01XX` numbers only.
- `GET /sedra/app/diagnostics/client-ip`: the caller's own client-IP view.

It is therefore effectively a QA-scoped credential, but its safety rested on the runtime being recognised as
production. `feat/qa-scoped-auth` (below) replaces it in production with a hash-only QA secret and makes the
development secret local-only.

## Recommended design and residual risks

**Run it here, in the public `sfoulad/sedra`, behind the `production-qa` environment.** The private
`sfoulad/sedra-internal-contracts` would hide the logs, but on GitHub Free a private repository has no environments,
environment secrets, required reviewers or deployment-branch rules: the secrets would be repository secrets that
any workflow on any branch, pushed by anyone with write access (including automation), can read. In the public
repository the secrets are released only to jobs on `foulad/main`, and only after the owner approves the run.
Public repositories also have unlimited standard-runner minutes, so there is no quota to exhaust (a private repo
would draw from the 2,000 free minutes a month; a full run is roughly 30-60 minutes).

Controls in the workflow: `workflow_dispatch`, `workflow_call` and Railway's `deployment_status` only (no `pull_request`, `pull_request_target`,
`push`, `schedule`, so forks never see secrets); `if: github.repository == 'sfoulad/sedra'`; `permissions: {}` at
the top and `contents: read` (plus `statuses: read` for the no-secret preflight); actions pinned to commit SHAs;
`persist-credentials: false`; concurrency group `sedra-production-acceptance` (never two runs in parallel;
production rate limits key on the client IP); individual secrets loaded into a mode-600 env file under `$RUNNER_TEMP` that only the suite runner sources, and
shredded at the end; every secret value and every runtime token seen in output (`eyJ...` JWTs, `fos_*`/`sdr_*` credentials) is `::add-mask::`ed; reports are
uploaded only after redaction and a leak scan, kept 7 days.

**Log redaction.** The suites print failure details with up to ~200 characters of response bodies (over 300
places), which can contain access or refresh tokens, connect codes, OAuth codes, one-time email codes and emails.
Every suite's stdout and stderr is piped through the redactor, which replaces known secret values, JWTs,
`fos_*`/`sdr_*` tokens, `Bearer` values, JSON fields named `*token`, `*secret`, `password`, `connect_code`,
`test_code`, `code_verifier`, `authorization`, `cookie`, `api_key`, `key_hash`, `refresh`, OAuth query parameters
(`code`, `token`, `access_token`, `refresh_token`, `code_verifier`, `secret`, `s`, `csrf`; `state` is kept), every email outside reserved test domains, every phone number outside the
fictional range and any 40+ character opaque string (Medusa ids are kept), and neutralises lines that start with
`::` so a response body can never issue a workflow command. Proposed follow-up (suite change, not in this PR): an
`E2E_QUIET=1` mode in `foulad/tools/e2e` that prints only status and reason code for failures.

Residual risks:

- Logs and artifacts are public (artifacts to any signed-in GitHub user). A redaction miss is world-readable. The
  worst case is a test-identity token (30-minute access, 60-day refresh) acting on test businesses. Delete a run's
  logs if in doubt (run page → ⋯ → Delete all logs) and revoke the identity's sessions.
- Logs reveal test-business internals (policy state, reason codes, endpoint shapes, QA identity names).
- The approval gate is only as strong as the reviewer: anyone who can push to `foulad/main` (cloud sessions do,
  for deployment) can change the workflow; the reviewer must compare the workflow sha256 in the preflight summary
  with the last approved run. If cloud sessions' GitHub credentials act as the owner, they could in principle
  approve their own pending deployment through the API; the Claude GitHub proxy currently refuses the environments
  API, but approve only in the GitHub UI and treat an approval you did not make as an incident.
- `workflow_call` from a post-deploy job in this repository inherits the same environment gate.

## QA-scoped credentials (backend: `feat/qa-scoped-auth`)

Railway secrets stay in Railway. A Railway token in GitHub was rejected: the project token reads every production
variable (`DATABASE_URL`, `JWT_SECRET`, `APP_JWT_SECRET`, `COOKIE_SECRET`, `SEDRA_SECRETS_KEY`,
`MCP_GATEWAY_SHARED_SECRET`, `EDGE_API_KEY`, APNs key, `FOULAD_ADMIN_PASSWORD`, ...) and can change variables and
deploy.

Implemented on `feat/qa-scoped-auth` (based on `chore/dev-environment-isolation`, PR #33):

- `foulad/apps/backend/src/lib/foulad/qa-auth.ts`. Production stores only `SEDRA_QA_AUTH_SECRET_SHA256` (64 hex
  characters, the SHA-256 of the QA secret). `qaSecretMatches()` hashes the presented value and compares it in
  constant time. The QA secret itself exists only as the GitHub environment secret `SEDRA_QA_AUTH_SECRET`.
- The development secret `FOULAD_DEV_AUTH_SECRET` is accepted only by a positively identified local process
  (`isLocalDevelopment()`). On production it is ignored even when set. Developer sign-in is a 404 there unless
  the QA hash is configured.
- The QA secret is accepted only by the QA test-credential paths:
  - developer-style sign-in and the dev identity link;
  - returned one-time codes for reserved test emails;
  - developer phone verification of fictional numbers.
  The client-IP diagnostics stay development-only.
- Everything obtained with the QA secret is restricted, whatever `NODE_ENV` says:
  - reserved test emails only;
  - refused if the dev identity belongs to a non-test account;
  - never the super-admin bootstrap;
  - session provider `qa`, confined to test businesses on every request with `platformAdmin: false`.
- QA sessions are audited. Sign-in writes `auth.qa_session.create`, and every audit row of a QA session carries
  the channel suffix `.qa`.
- **Order of deployment:** before `feat/qa-scoped-auth` reaches production, the owner sets
  `SEDRA_QA_AUTH_SECRET_SHA256` in Railway and the matching `SEDRA_QA_AUTH_SECRET` in GitHub. Without them,
  developer sign-in disappears from production and production acceptance fails at sign-in. After a green run,
  delete `FOULAD_DEV_AUTH_SECRET` from Railway production; it no longer has any effect there.
- **Until then (interim):** `SEDRA_QA_AUTH_SECRET` has to equal Railway's current `FOULAD_DEV_AUTH_SECRET`, a
  duplicated value. Rotate both together if the GitHub copy may have leaked. Once the hash is live, the
  duplication ends: the GitHub value is a new random secret and Railway holds only its hash.

## QA isolation (audited surfaces)

QA identities are reserved test emails (`*.test`, `*.example`, `*.localhost`, `example.com/net/org`). Test
businesses are those with a `qa-` handle or `settings.test_business = true`.

| Surface | Status |
| --- | --- |
| Public storefront discovery: `/sedra/sites/resolve` (host or address → business) | already hidden (404 unless a private draft-preview token) |
| Website verification `/sedra/sites/verification/:address` | already hidden |
| Merchant marketplace directory `/sedra/app/marketplaces` | already excludes test marketplaces |
| Marketplace listings: participation at application | already test-only ↔ test-only |
| Marketplace listings: participation at approval | **fixed**: re-checked when the operator approves |
| Marketplace listings: marking a participating business as test | **fixed**: refused while it has open participations with real businesses |
| Store search and product lists of a real marketplace | follow participation (above); a test business's own storefront only answers its own key |
| Platform customer directory and totals `/sedra/app/admin/customers` | **fixed**: QA identities hidden by default (`include_test=1` lists them, labelled `is_test_identity`); totals exclude them and relationships with test businesses |
| Merchant customer lists | only customers linked to that business (no cross-business discovery) |
| Admin users list `/sedra/app/admin/users` | **labelled** `is_test_account` (directory, not a statistic) |
| Admin overview: business counts | already excluded (`test_businesses` apart) |
| Admin overview: AI credentials, devices | **fixed**: credentials and devices of test businesses only are excluded (`test_credentials`, `test_devices`) |
| Admin overview: 24-hour operations and recent activity | **fixed**: `.qa` rows and test-business rows excluded |
| Sales and GMV (`analytics.ts`: series, by business, finance summary, marketplace shares) | already excluded |
| Finance reports (`reporting.ts`: sales, transactions, commissions, subscriptions, MRR) | already excluded (test businesses count as sandbox) |
| Sedra platform revenue (`platformRevenue`) | **fixed**: a test business's live ledger counts as sandbox, never revenue |
| MCP admin view `/sedra/app/admin/mcp` | lists every credential (internal operations view, not a statistic); not changed |
| Storefront Worker for a test business opened with a preview token | not changed: no `noindex` header yet (preview links are private) |

## Re-issuing the production QA credentials

The old production fixture file is permanently lost. The re-issue runs **in GitHub Actions**, not in a
development session. The session's attempt to read the production secret from Railway was refused, and
development sessions must not hold production credentials.

Prerequisites:

1. `feat/qa-scoped-auth` is deployed. It adds `GET /sedra/app/businesses/:tenant/storefront-key` (owners only:
   the business's publishable key, public by design), so no platform-admin route is needed.
2. `production-qa` holds `SEDRA_QA_AUTH_SECRET`.
3. `production-qa` has the variable `QA_REISSUE_PUBLIC_KEY`, set up as follows. On your own machine:
   `openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:4096 -out ~/.config/sedra/qa-reissue.key && chmod 600 ~/.config/sedra/qa-reissue.key && openssl pkey -in ~/.config/sedra/qa-reissue.key -pubout`.
   Paste the public key as the variable `QA_REISSUE_PUBLIC_KEY`. It is not a secret.

Steps (each run waits for your approval):

1. **Plan.** Actions → `foulad-production-qa-credentials` → `mode=plan`. It signs in the bootstrap identity
   `superadmin@foulad-os.test` and stops unless the session is not a platform admin and every business is a test
   business. It reads the storefront keys and lists the **revocation candidates**: id, business, created date,
   key prefix and name of every active API client on qa-shop, qa-market, noqat and arab-backup.
2. **Issue.** `mode=issue`, optionally `qa_ci_email=qa-ci@sedra-qa.test` for a dedicated QA identity.
   - The bootstrap identity invites that identity as owner of the QA businesses and uses it if the invitation is
     admitted. If an approval is needed, it says so and keeps the bootstrap identity.
   - It issues `QA operator (production acceptance, issued <date>)` on qa-shop: manager, preset operator
     (every scope except `payments:sensitive`), 365 days.
   - The values are encrypted for you (AES-256-CBC with a random 256-bit key, encrypt-then-MAC with HMAC-SHA256,
     the key wrapped with RSA-OAEP-SHA256) and uploaded as a 1-day artifact. The commands below need OpenSSL 3
     (`brew install openssl@3` on a Mac; the system LibreSSL lacks some options).
3. **Store.** On your machine, with the artifact unpacked in `./a`:

   ```bash
   ( # subshell: a failed check stops here without closing your terminal
     set -e
     K=$(mktemp) && openssl pkeyutl -decrypt -inkey ~/.config/sedra/qa-reissue.key -pkeyopt rsa_padding_mode:oaep -pkeyopt rsa_oaep_md:sha256 -in a/key.bin -out "$K"
     MK=$(printf 'mac:%s' "$(cat "$K")" | openssl dgst -sha256 -r | cut -c1-64)   # verify before decrypting (encrypt-then-MAC)
     [ "$(openssl dgst -sha256 -mac HMAC -macopt "hexkey:$MK" -r a/qa-credentials.json.enc | cut -c1-64)" = "$(cat a/qa-credentials.json.enc.hmac)" ] || { echo "tampered artifact"; rm -f "$K"; exit 1; }
     J=$(openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in a/qa-credentials.json.enc -pass "file:$K"); rm -f "$K"
     for n in QA_PK_QA_SHOP QA_PK_QA_MARKET QA_PK_NOQAT QA_PK_ARAB_BACKUP QA_OPERATOR_TOKEN; do
       v=$(jq -r --arg n "$n" '.[$n] // empty' <<<"$J")
       if [ -n "$v" ]; then printf %s "$v" | gh secret set "$n" --env production-qa --repo sfoulad/sedra; fi
     done
   ) && rm -rf a
   ```

4. **Verify.** Run `foulad-production-acceptance` (`suites=all`).
5. **Revoke the lost clients** only after a green run: `mode=revoke`, `revoke_ids=<ids from the plan>`. Record
   the revoked ids (no tokens) in `sfoulad/sedra-internal-contracts` `ASSIGNMENTS.md`.

Why not write the secrets from the workflow: `GITHUB_TOKEN` cannot write secrets. A token that can (fine-grained
"Secrets" or "Environments" write on the repository) could replace every secret, including the deploy token, so it
would be broader than the credentials it stores.

## Protected deployment

- **Backend:** no token. Railway deploys `foulad/main` through its GitHub integration.
  `foulad-production-acceptance` starts when Railway reports success and waits for approval.
- **MCP gateway Worker** (`foulad-os-mcp`, mcp.sedra.one): `foulad-mcp-gateway-deploy`.
  - Dispatch-only from `foulad/main`, in environment `production-deploy`.
  - Runs `npm ci`, the typecheck and the offline tests, then `wrangler deploy`, then checks that mcp.sedra.one
    answers with its canonical resource.
  - Optionally starts the production acceptance checklist afterwards.
  - Roll back with `wrangler rollback` (same token, from a trusted machine) or by redeploying the previous commit.
- **Cloudflare token for `CLOUDFLARE_MCP_DEPLOY_TOKEN`** (dashboard → My Profile → API Tokens → Create custom token):
  - Account → Workers Scripts → Edit, for the Sedra account only.
  - Zone → Workers Routes → Edit, for zone `sedra.one` only (needed for the custom-domain route).
  - Client IP filtering: none (runner IPs vary). TTL: up to 1 year, then rotate.
  - Cloudflare cannot limit a token to one Worker. This token can also edit the other Workers in the account
    (storefront, media, backup-ingest). The only stricter option is a separate Cloudflare account for the gateway.
  - If `wrangler deploy` asks for more, add only "Account → Account Settings → Read".

### What a cloud development session can do without `RAILWAY_TOKEN` and `CLOUDFLARE_API_TOKEN`

- **Can:**
  - develop, build and test locally (Postgres, Redis, RC on its port);
  - commit, push branches and open PRs;
  - fast-forward `foulad/main` when told to, which deploys the backend through Railway's integration;
  - follow a deployment through the GitHub commit status `Sedra - sedra-backend` (`gh api`);
  - dispatch the protected workflows (they wait for the owner);
  - coordinate other sessions.
- **Cannot:**
  - read Railway variables or logs, change Railway settings or redeploy by hand;
  - deploy, roll back or tail the Worker by hand;
  - run the production suites (no QA secret);
  - set GitHub secrets.

## Missing-secrets inventory

| Name | Purpose | Needed by | Storage | Created by | Rotation |
| --- | --- | --- | --- | --- | --- |
| `SEDRA_QA_AUTH_SECRET` | QA sign-in secret, passed to the suites as `DEV_AUTH_SECRET` | every production suite; the credential re-issue | GitHub environment secret, `production-qa` | owner | Interim: equals Railway `FOULAD_DEV_AUTH_SECRET`; rotate both together. After `feat/qa-scoped-auth`: new random value, hash in Railway; rotate at least quarterly and after any suspected log leak. |
| `QA_PK_QA_SHOP`, `QA_PK_QA_MARKET`, `QA_PK_NOQAT` (`QA_PK_ARAB_BACKUP` optional) | storefront publishable keys of the QA businesses | suites through `loadFixtures()` | GitHub environment secrets, `production-qa` (public by design; stored as secrets for masking) | owner, from the re-issue artifact | only if the key is re-created |
| `QA_OPERATOR_TOKEN` | QA operator API client: manager on qa-shop, preset operator | onboarding-prod, address, app, customer-accounts, merchant-ai, offline-payments | GitHub environment secret, `production-qa` | owner, from the re-issue artifact | 365-day expiry; re-issue, verify, then revoke the old one |
| `QA_ISOLATION_READONLY_TOKEN`, `QA_FINANCE_TOKEN` | MCP gateway e2e tests and local `acceptance.mjs` only | not the production list | not needed now | — | — |
| `QA_REISSUE_PUBLIC_KEY` | RSA public key the re-issue encrypts for | credential re-issue | GitHub environment **variable**, `production-qa` | owner (private key stays on the owner's machine) | when the private key may be exposed |
| `CLOUDFLARE_MCP_DEPLOY_TOKEN` | Workers deploy for the MCP gateway | `foulad-mcp-gateway-deploy` | GitHub environment secret, `production-deploy` | owner | yearly (token TTL) or on leak |
| `CLOUDFLARE_ACCOUNT_ID` | account id for wrangler | `foulad-mcp-gateway-deploy` | GitHub environment secret (or variable), `production-deploy` | owner | — |
| `SEDRA_QA_AUTH_SECRET_SHA256` | hash of the QA secret that the backend checks | backend (production) | Railway variable, sedra-backend | owner, before deploying `feat/qa-scoped-auth` | with `SEDRA_QA_AUTH_SECRET` |
| `FOULAD_DEV_AUTH_SECRET` | development sign-in | local development and CI only | Railway: **delete** after `feat/qa-scoped-auth` is live and green | owner | — |
| `QA_FIREBASE_PHONE_TEST` | — | no suite reads it | not needed | — | — |
| Worker `GOOGLE_WEB_CLIENT_ID`, `APPLE_SERVICES_ID`, email provider | MCP direct sign-in (checks M3/M4) | MCP gateway feature, not CI | Worker variables/secrets | owner (feature decision) | provider rules |
| `RAILWAY_TOKEN`, `CLOUDFLARE_API_TOKEN` in the cloud development environment | — | no longer needed | **remove** | owner | — |

## Owner steps (values are never shown or pasted in chat)

1. **Environment `production-qa`** (github.com/sfoulad/sedra → Settings → Environments → New environment):
   - required reviewer `sfoulad`, "Allow administrators to bypass" off;
   - Deployment branches and tags → Selected → branch rule `foulad/main`;
   - secrets: `SEDRA_QA_AUTH_SECRET`; later `QA_PK_QA_SHOP`, `QA_PK_QA_MARKET`, `QA_PK_NOQAT`, optionally
     `QA_PK_ARAB_BACKUP`, and `QA_OPERATOR_TOKEN` (re-issue step 3);
   - variable: `QA_REISSUE_PUBLIC_KEY`.
2. **Environment `production-deploy`**:
   - required reviewer `sfoulad`, admin bypass off, branch rule `foulad/main`;
   - secrets `CLOUDFLARE_MCP_DEPLOY_TOKEN` (permissions above) and `CLOUDFLARE_ACCOUNT_ID`.
3. **QA secret, interim:** in Railway, sedra-backend → Variables, copy `FOULAD_DEV_AUTH_SECRET` (or first rotate it
   to a fresh `openssl rand -base64 48 | tr -d '\n=+/' | cut -c1-48`, which redeploys) and paste it as
   `SEDRA_QA_AUTH_SECRET` in `production-qa`. Clear the clipboard.
4. **QA secret, target (before deploying `feat/qa-scoped-auth`):**
   - generate a new secret on your machine;
   - set it as `SEDRA_QA_AUTH_SECRET` in `production-qa`;
   - set `printf %s "<secret>" | shasum -a 256 | cut -c1-64` as Railway `SEDRA_QA_AUTH_SECRET_SHA256`;
   - deploy, run the acceptance, then delete Railway `FOULAD_DEV_AUTH_SECRET`.
5. **Re-issue the QA credentials:** section "Re-issuing the production QA credentials" (plan, issue, store, verify,
   then revoke).
6. **Cloud environment:** remove `RAILWAY_TOKEN` and `CLOUDFLARE_API_TOKEN`; keep a local-only
   `FOULAD_DEV_AUTH_SECRET` for development.
7. In Railway, confirm `NODE_ENV=production` on sedra-backend. `feat/qa-scoped-auth` no longer depends on it
   for QA confinement.
