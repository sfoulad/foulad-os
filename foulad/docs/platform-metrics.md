# Platform metrics: production versus QA (2026-11-30)

The super-admin home (`GET /sedra/app/admin/overview`), the waiting list (`GET /sedra/app/admin/applications`) and
the super-admin badges in `GET /sedra/app/me` count **production activity only** by default. Activity of automated
QA, test identities and test businesses is reported apart, and `?include_test=1` adds it back. Nothing is deleted or
rewritten: classification is computed at read time from flags. Code: `src/lib/foulad/production-metrics.ts`.

## What counts as QA (authoritative flags only)

Classification never looks at handles, emails or names.

| Subject | Flag | Set by |
| --- | --- | --- |
| Business | `foulad_tenant.settings.test_business = true` | Platform admin (`POST /sedra/app/admin/tenants/:id {test_business}`), `qa-fixtures.mjs` for the fixtures it creates (`qa-shop`, `qa-market`), self-service provisioning by a test identity |
| Person | `"user".metadata.sedra_qa_identity = true` | Every QA session and local developer session (`issueSession`, providers `qa` and `dev`). Never cleared. Customers already carry the same key. |
| API credential | `foulad_api_client.test_identity = true` | At issue time, only when the issuer is a test identity (QA session or flagged person). A credential whose every seat is on a flagged test business is also QA, judged at read time from the businesses' current flags (unflagging a business brings its credentials back into production). |
| QA session row | audit `channel` ending in `.qa`; approval `requested_by_type` `user.qa` / `user.test` | Pipeline and admin audit for QA sessions |

- **Audit row** (errors, operations, recent activity): QA when its channel is `.qa`, its business is a test business,
  or its actor is a flagged person or QA credential. When `tenant_id` is null (for example a denial before a business
  was resolved) the actor decides. On a real (unflagged) business an actor's flag never hides a genuine fault: server
  errors and application failures there always count as production.
- **Approval request**: QA when its business is a test business, it was made by a QA/confined session, or its
  requester is flagged.
- **Seller application**: QA when the applicant is flagged or the target marketplace is a test business.

The `qa-` handle rule in `isTestBusiness()` still confines QA sessions and hides those businesses from the public (an
access fail-safe), but it no longer decides metrics. A `qa-` business without the flag counts as production; the
predeploy audit below lists any such business so the flag can be set.

## Problem buckets (failed and denied audit rows, last 24 hours)

From the row's status and stable error code (`"<code>: <message>"`):

| Bucket | Codes | Meaning |
| --- | --- | --- |
| `server_errors` | `internal`, `unavailable`, any failure without a known code | Genuine faults (5xx). Engine errors of type `not_allowed`, `conflict` and `duplicate_error` are recorded as `conflict` (application failure), not `internal`. |
| `application_failures` | `not_found`, `conflict`, `idempotency_conflict` | Business-rule outcomes of a valid call (404/409) |
| `client_validation` | `invalid_input`, `tenant_required`, `idempotency_key_required`, unknown capability | The caller sent something invalid (400) |
| `security_refusals` | `unauthenticated`, `forbidden`, `tenant_forbidden`, `not_a_member`, `rate_limited` | 401/403/429: the platform refused, as designed |
| `approval_rejections` | denied without an error | A person rejected an approval: a decision, not a fault |

## Overview fields (additive; existing fields kept)

- `test_data_included` (boolean).
- `problems_24h`: `headline {count, includes, description}`, the five buckets and `total` (production, or production
  plus QA with `include_test=1`), and `production` / `qa` with the buckets each.
  **Headline figure: `problems_24h.headline.count` = production `server_errors` + `application_failures`.** Show the
  other buckets as secondary detail and QA separately.
- `operations_24h.failed_or_denied`, `operations_24h.calls`, `by_channel_and_status`: production only by default
  (all five buckets together, as before).
- `approvals`: `pending` (production by default), `production_pending`, `qa_pending`, `production_actionable`
  (production pending not yet past expiry; the `expire-approvals` job marks the rest expired every 15 minutes).
- `waiting_list`: `pending` (production by default), `production_pending`, `qa_pending`.
- `qa_activity`: `calls_24h`, `problems_24h` (buckets), `approvals_pending`, `seller_applications_pending`.
- `recent_activity[]`: production rows only by default; each row has `is_test`.

`GET /sedra/app/admin/applications` hides QA applications unless `include_test=1`; rows carry `is_test`, and the
response has `excluded_test_applications`. `GET /sedra/app/admin/approvals` does the same (`is_test`,
`excluded_test_approvals`; `count` follows the filter). `GET /sedra/app/applications` reports `pending_in_queue` for
production applications only; a platform admin may pass `include_test=1`. `GET /sedra/app/me` for a platform admin counts production only in
`pending_approvals` and `pending_applications`.

## Performance

`foulad_audit_log` has an index on `created_at` (partial, `deleted_at is null`). The overview reads the last 24 hours
once (operations and problem buckets in one grouped query) and the newest activity rows through the same index.
Write cost, measured locally on 300k rows: bulk insert time unchanged within noise, about 1 microsecond more per
single-row insert (about 10%), and about 40 bytes of index per row. The migration builds the index with a plain
`CREATE INDEX`, which blocks writes to the audit log while it builds (seconds at a million rows).

## QA suites

- `tools/e2e/qa-allowlist.mjs` is the one allowlist all suites share: `foulad-market`, `foulad-store` and
  `midad-store` are always real (read for isolation checks, never written); `qa-shop`, `qa-market`, `noqat` and
  `arab-backup` are the businesses suites write to. `qa-fixtures.mjs` sets the `test_business` flag only on the
  fixtures it creates (`qa-shop`, `qa-market`). It no longer flags `noqat` or `arab-backup`: their classification
  waits for the owner's decision on the dry-run audit below.
- `app-acceptance.mjs` withdraws its seller application at the end of every run (`POST /sedra/app/applications/:id/withdraw`,
  status `withdrawn`, nothing deleted). Other suites that file applications decide them in the same run.
- Approvals created by suites are decided in the run or left to the `expire-approvals` job.

## Predeploy audit (dry run)

`src/migration-scripts/qa-metrics-audit.ts` runs once on deploy, changes nothing and never fails a deploy. It logs one
line:

```
[sedra] QA metrics audit (dry run, nothing changed): {"businesses":[...],"qa_seller_applications":{...},"qa_handles_without_test_business_flag":{...}}
```

- `businesses[]` for `noqat` and `arab-backup`: `handle`, `exists`, `tenant_hash`, `status`, `mode`, `created_on`,
  `flags {test_business, demo_data, sedra_marketplace, accepting_vendors, self_service}`,
  `members {total, people, people_without_test_flag, owners_without_test_flag, credentials, credentials_not_test}`,
  `customers {linked, without_test_flag, registered_without_test_flag}`,
  `orders {valid_orders, by_customers_without_test_flag, with_captured_payment, first_on, last_on}`,
  `manual_payment_records {total, payments}`, `payment_accounts {by_mode_and_status, live_enabled}`,
  `storefront {website_published, published_on, domains_by_kind_and_status, custom_domains_active}`.
- `qa_seller_applications`: `qa_total`, `by_status`, `would_withdraw {count, by_age, by_target, by_applicant, id_hashes}`.
- `qa_handles_without_test_business_flag`: `count`, `tenant_hashes`.

Ids appear only as 12-character sha256 hashes; there are no emails or names. The script runs once (on the first
deploy that contains it); a later report needs a new script or a manual run of `qaMetricsAudit`. Customer metadata
can be set by shoppers themselves, so `customers.without_test_flag` and `orders.by_customers_without_test_flag` are
weighed together with the raw totals (`customers.linked`, `orders.valid_orders`). A section whose query fails is reported
as `{"error": "..."}`. Changing the status of noqat or arab-backup, and withdrawing historical QA applications, are
separate owner-approved steps.
