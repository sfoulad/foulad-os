# Sedra App Store and extension ecosystem

Status: architecture plus an MVP slice on branch `feat/app-store-architecture` (Assignment B). Not deployed. Every
change to existing contracts is additive. Prices, commission and revenue-share percentages are not decided here.

The **Sedra App Store** is where a business finds, installs and manages integrations and apps. It is separate from
the **Sedra Marketplace** (the consumer marketplace, tenant `foulad-market`): the App Store sells nothing to
shoppers and lists no products.

Contents: 1 principles · 2 architecture · 3 reuse analysis · 4 data model · 5 manifest · 6 API contracts · 7 MCP ·
8 security and permissions · 9 AI Business Partner · 10 storefronts, channels, website, subscriptions · 11 native
app (Sedra Apple) · 12 developers and the portal · 13 certification, billing and revenue share (architecture only)
· 14 dependencies · 15 acceptance criteria · 16 tests · 17 priorities · 18 owner decisions · 19 limits.

## 1. Principles

1. **One governed pipeline.** Every App Store operation is a capability (`defineCapability`) and goes through the
   same scope, role, rate-limit, idempotency, dry-run, approval and audit path as the rest of Sedra (ADR 0003). The
   Sedra app, the REST Agent API and MCP call the same code.
2. **No third-party code in the shared backend.** Apps run on the developer's servers (`delivery: external`) or,
   later, in an explicitly isolated runtime (`delivery: isolated`, Cloudflare Workers for Platforms). Sedra only
   sends signed HTTPS requests to URLs declared in a reviewed manifest and accepts calls on a scoped credential.
   Medusa plugins are in-process code, so they are never installable by merchants (section 3).
3. **Reuse, no parallel systems.** An app's access to a business is an ordinary API client (`foulad_api_client`,
   kind `integration`) with a tenant membership and a scope list: the same identity, authorization, rate limits,
   revocation and audit as AI connections. Secrets use the existing `secret-box.ts` envelope (`SEDRA_SECRETS_KEY`).
   Approvals are the existing `humanApproval` flow. Sedra's own integrations (payment gateways, AI assistants,
   domains, modules) are listed in the App Store but stay managed by their existing screens and capabilities.
4. **AI proposes, people decide.** Assistants discover, explain, compare, recommend, prepare and troubleshoot.
   Installing, changing settings or permissions, activating, upgrading, pausing and removing an app become approval
   requests that run as the approving person. Secrets and the app's credential never pass through AI.
5. **Data, not code, on the phone.** App configuration screens are declarative field lists rendered by a fixed native
   renderer. Nothing is downloaded and executed (App Store Review Guideline 2.5.2).
6. **Per-business isolation.** Every installation, grant, secret, webhook and delivery row carries `tenant_id`, every
   query filters by the pipeline's tenant, and foreign ids answer `not_found`. One business's install never changes
   another's.
7. **No new paid services.** Postgres tables, a one-minute scheduled job in the existing backend, and the existing
   Cloudflare Worker gateway. Cloudflare Queues and Workers for Platforms are documented scale-out paths, not bought.

## 2. Architecture

```
                 Sedra app (iOS)              AI assistants (MCP)            Developer servers
                 More > Apps & Integrations   mcp.sedra.one (gateway)        (external apps)
                        |                            |                        ^        |
   POST /sedra/app/invoke/apps.*            tools apps_* (generated)          | signed |  Agent API with the
   + 2 people-only routes                            |                        | events |  app's scoped key
                        v                            v                        |        v
   +---------------------------------------------------------------------------------------------+
   |  Governed pipeline (pipeline.ts): scope, role, rate limit, idempotency, dry-run, approvals,   |
   |  audit, untrusted-content marking                                                            |
   |    capabilities/apps.ts  ->  app-store/installations.ts (lifecycle)                          |
   |                              app-store/manifest.ts (schema, rules, config validation)        |
   |                              app-store/catalog.ts (first-party entries bound to existing     |
   |                                                    payment, AI, domain and module systems)   |
   |                              app-store/webhooks.ts (Standard Webhooks, SSRF guard, back-off) |
   |    jobs/app-webhook-deliveries.ts (every minute: send due outbox rows)                       |
   +---------------------------------------------------------------------------------------------+
        |  module foulad_app_registry (Postgres)            | existing: foulad_api_client + member,
        |  app, app_version, installation, grant,           | secret-box, approval_request, audit_log,
        |  credential (sealed), webhook, delivery, event    | business modules, entitlements
```

Execution models (`manifest.delivery`):

| Delivery | Who runs the code | Used for | Status |
| --- | --- | --- | --- |
| `native` | Sedra (part of the product) | First-party integrations | Reserved for Sedra; catalog in code |
| `external` | The developer, on their own infrastructure | Third-party and private apps | MVP |
| `isolated` | A per-app sandbox under Sedra's account, never the shared backend | Small apps and theme components that should not need their own server | Designed, not built: Cloudflare Workers for Platforms (dispatch namespace per environment, one user Worker per app version, outbound worker enforcing the manifest's hosts, no bindings to Sedra secrets). Paid add-on (USD 25/month plus usage on the Workers Paid plan); owner approval needed |

### Lifecycle

```
             apps.install (owner)            secrets (people route) / configure
 not_installed ----------------> pending_configuration --------------------------> inactive
                                                                                       |
                                       apps.installations.activate (owner)             v
     deactivated <------------------- apps.installations.deactivate --------------  active
         |  activate again                                                              |
         +------------------------------------------------------------------------------+
 any state --- apps.uninstall (owner) ---> uninstalled (credential revoked, secrets deleted, grants revoked)
 Sedra (platform) may set suspended (security or policy); only Sedra lifts it.
```

What each step does to the shared systems:

| Step | API client (app's credential) | Webhook | Events sent |
| --- | --- | --- | --- |
| install | none | none | none |
| activate | created (kind `integration`, granted scopes, role from manifest, 365-day expiry) or re-attached | created from manifest (`base_url` + `webhook_path`), secret sealed | `app.installed` |
| permissions change | scope list replaced at once | events updated | `app.permissions_changed` |
| configure | unchanged | unchanged | `app.config_changed` (non-secret keys only) |
| upgrade | scopes updated | events updated | `app.permissions_changed` |
| deactivate | tenant membership removed (key stops working for this business at once) | paused | `app.deactivated` (sent first) |
| uninstall | revoked | disabled | `app.uninstalled` (sent first, retried) |

## 3. Reuse analysis

Checked on 2026-11-29 against this repository (`packages/`), the npm registry and the Medusa integrations guides
(docs.medusajs.com/resources/integrations). "In-process" means the code runs inside the Medusa server.

**Architectural consequence.** A Medusa plugin or module provider is in-process code with full database and
container access. It can therefore never be a merchant-installable App Store app (principle 2). Medusa packages are
reused in two ways only: (a) Sedra engineers review, pin and register a provider as a **first-party** integration
(like the Tap, CrediMax and BENEFIT providers today), or (b) the package is used as a reference implementation for
an external connector.

### Official Medusa packages in this repository (2.23.1)

| Package | Licence | v2 | Recommendation |
| --- | --- | --- | --- |
| `@medusajs/payment-stripe`, `payment-adyen` | MIT | yes | Keep as reference; adopt as first-party payment providers only if a GCC merchant needs them |
| `@medusajs/notification-sendgrid`, `notification-local` | MIT | yes | Pattern for email/SMS/WhatsApp providers; first-party candidate for transactional email |
| `@medusajs/analytics-posthog`, `analytics-local` | MIT | yes | First-party analytics candidate (server events only); merchant analytics apps stay external |
| `@medusajs/file-s3` | MIT | yes | In use (Cloudflare R2) |
| `@medusajs/fulfillment-manual` | MIT | yes | In use; shipping apps should be external connectors that create fulfilments through the Agent API |
| `@medusajs/search-postgres`, `@medusajs/search` | MIT | yes | Reuse for App Store search later (Postgres full-text), no paid search service |
| `@medusajs/api-key` | MIT | yes | Not used: Sedra already has hashed, scoped, tenant-bound API clients; adding a second key system would be parallel |
| `@medusajs/translation`, `settings`, `caching`, `notification` | MIT | yes | Available building blocks; nothing App-Store-specific |
| `@medusajs/draft-order`, `@medusajs/loyalty-plugin` | MIT | yes | Product features, not integrations; evaluate separately |
| `@medusajs/rbac`, `@medusajs/audit`, `@medusajs/auth-oidc` | Enterprise licence | yes | Do not use (ADR 0008) |

### Community v2 plugins (npm, latest release date)

| Name | Maintainer | Licence | Last release | v2-compatible | Recommendation |
| --- | --- | --- | --- | --- | --- |
| `@rokmohar/medusa-plugin-meilisearch` 2.5.0 | rokmohar | MIT | 2026-11-24 | yes (`~2.23.0`) | Maintained. Only if a search service is approved (Meilisearch hosting costs money); otherwise Postgres search |
| `@agilo/medusa-analytics-plugin` 1.4.1 | Agilo | MIT | 2026-11-26 | yes (`>=2.11 <3`) | Maintained. Reference for merchant reports; Sedra reports already exist. Do not install in-process |
| `@rsc-labs/medusa-documents-v2` 0.2.11 | RSC Labs | MIT | 2025-04-27 | yes (`^2.7`) | Invoices and packing slips. Stale (19 months); reference only |
| `medusajs-documents-plugin` 1.1.66 | urbandevicecare | MIT | 2026-11-19 | yes (2.17.2) | Active fork of the above. Candidate reference for Bahrain VAT invoices (first-party) |
| `@rsc-labs/medusa-store-analytics-v2` 0.1.9 | RSC Labs | MIT | 2025-11-17 | yes | Reference only |
| `@alphabite/medusa-paypal` 0.2.6 | Alphabite | MIT | 2026-04-17 | yes (2.13.6) | Not needed for Bahrain PoC |
| `@alphabite/medusa-reviews` 0.7.2, `@lambdacurry/medusa-product-reviews` 1.4.0 | Alphabite; Lambda Curry | MIT | 2026-06-05; 2026-04-02 | yes | Product reviews are a planned storefront feature (capability matrix). Evaluate Lambda Curry's as the base for a first-party module |
| `@alphabite/medusa-wishlist` 0.7.7 | Alphabite | MIT | 2026-11-16 | yes | Sedra already has a wishlist model; not needed |
| `@oak-digital/medusa-plugin-klaviyo` 1.0.5 | Oak Digital | MIT | 2026-08-10 | yes (2.13.6) | Marketing sync reference for an external Klaviyo connector |
| `@weareseeed/medusa-google-merchant-center-plugin` 0.0.2 | Seeed | MIT | 2026-10-06 | yes | Early (0.0.x). Reference for the planned Google Merchant Center feed |
| `@tinloof/medusa-sanity-sync` 0.1.1 | Tinloof | MIT | 2026-03-06 | yes | CMS sync; Sedra websites are JSON drafts, not needed |
| `@narisolutions/medusa-plugin-pos` 0.1.3 | Nari Solutions | Apache-2.0 | 2026-08-01 | yes | Reference for the planned `retail.pos` module |
| `medusa-twilio-sms` 2.0.2 | specture48 | MIT | 2025-08-01 | yes | Reference for SMS notifications (Sedra already sends phone codes) |
| `@vymalo/medusa-printful` 1.0.10 | vymalo | MIT | 2025-05-20 | yes | Print on demand; not a PoC need |
| `medusa-payment-myfatoorah` 0.4.0 | KareemAbbas1 | MIT | 2025-01-16 | yes (2.1.3) | Gulf gateway, single maintainer, built on an old v2. Reference only if MyFatoorah is chosen; Sedra writes its own provider like Tap |
| `@sgftech/payment-razorpay` 2.1.11 | sgftech | MIT | 2024-11-05 | yes | Not a GCC need |
| `medusa-mcp` 0.4.0 | trhonpavel | MIT | 2026-10-05 | n/a (client of the Admin API) | Not needed: Sedra has its own governed MCP gateway |
| `@wanderwares/medusa-meta-commerce`, `medusa-product-feeds` | Wanderwares | UNLICENSED | 2026-09 | yes | Not licence-compatible. Do not use |
| `medusa-payment-tap` 1.1.6 | abdullah-afzal | MIT | 2023-09-19 | no (v1) | Not usable; Sedra's Tap provider replaces it |
| `medusa-fulfillment-ups` 0.0.14, `medusa-plugin-strapi-ts`, `medusa-plugin-brevo` | various | MIT | 2024-2025 | no (v1) | Not usable |

No maintained v2 plugin exists for Aramex, local Bahrain couriers, BenefitPay, Zoho Books, Odoo, Xero, QuickBooks,
WhatsApp Business or Tabby/Tamara. Medusa documents ShipStation, Odoo, Avalara, Mailchimp, Resend, Slack, Twilio,
Segment and Sentry as guides (recipes to copy), not packages. These are external-connector candidates.

### Standards and open-source building blocks reused

| Building block | Licence | Use |
| --- | --- | --- |
| Standard Webhooks specification (webhook-id / timestamp / signature, `whsec_` secrets) | Apache-2.0 spec | Outbound event signing; developers verify with any Standard Webhooks library |
| JSON Schema 2020-12 (generated from Zod 4 `z.toJSONSchema`, already a dependency) | MIT | Manifest schema and the declarative settings schema |
| `@cloudflare/workers-oauth-provider` (already in the MCP gateway) | MIT | OAuth 2.1 for apps that act on behalf of a business (Phase 1b) |
| MCP (Model Context Protocol) | MIT | App Store tools for assistants; apps may declare their own MCP server URL (`ai.mcp_server_url`) |

## 4. Data model: module `app-registry` (`foulad_app_registry`)

All tables have Medusa's `created_at`, `updated_at`, `deleted_at`. Migration generated with `medusa db:generate
foulad_app_registry`. First-party entries are code (`catalog.ts`), not rows.

| Table (prefix) | Purpose | Key fields |
| --- | --- | --- |
| `foulad_app` (`app_`) | A third-party or private app | `slug` (unique among live rows), `name`, `category`, `distribution` (`public`, `private`, `unlisted`), `owner_tenant_id` (private apps), `developer`, `status` (`draft`, `in_review`, `published`, `suspended`, `retired`), `latest_version_id` |
| `foulad_app_version` (`appv_`) | Immutable manifest version | `app_id`, `version` (unique per app), `manifest` (JSON), `manifest_hash`, `status` (`draft`, `submitted`, `approved`, `rejected`, `published`, `deprecated`, `withdrawn`), `review`, `published_at` |
| `foulad_app_installation` (`appi_`) | One business's installation | `tenant_id`, `app_id`, `app_slug`, `version_id`, `version`, `status` (`pending_configuration`, `inactive`, `active`, `deactivated`, `suspended`, `uninstalled`), `config` (non-secret), `api_client_id`, `installed_by`, `activated_at`, `deactivated_at`, `uninstalled_at`, `health_status` (`unknown`, `healthy`, `degraded`, `failing`), `health_checked_at`, `health_detail`, `last_error`. Unique (`tenant_id`, `app_id`) among live, not-uninstalled rows |
| `foulad_app_grant` (`appg_`) | Permission granted by the business | `installation_id`, `tenant_id`, `kind` (`scope`, `event`), `key`, `sensitive`, `status` (`granted`, `revoked`), `granted_by`, `revoked_by`, `revoked_at` (rows are only revoked, never edited: full history) |
| `foulad_app_credential` (`appc_`) | The business's secret for the app (for example its key at the external service) | `installation_id`, `tenant_id`, `field`, `secret_box`, `secret_key_id`, `fingerprint`, `updated_by`. AES-256-GCM with AAD `sedra-app-cred:<tenant>:<installation>:<field>`; unique per (`installation_id`, `field`) |
| `foulad_app_webhook` (`apwh_`) | Event endpoint of an installation | `url` (from the manifest only), `events`, `secret_box`/`secret_key_id` (signing secret, AAD bound to tenant and installation), `status` (`active`, `paused`, `disabled`), `consecutive_failures`, `disabled_reason` |
| `foulad_app_delivery` (`apdl_`) | Outbox and delivery log | `webhook_id`, `installation_id`, `tenant_id`, `event`, `event_id` (stable across retries; unique per webhook), `payload`, `status` (`pending`, `succeeded`, `failed`, `dead`, `cancelled`), `attempts`, `next_attempt_at` (indexed with `status`), `last_status_code`, `last_error`, `delivered_at` |
| `foulad_app_installation_event` (`apev_`) | Lifecycle history | `installation_id`, `tenant_id`, `kind` (`installed`, `configured`, `credentials_set`, `activated`, `permissions_changed`, `upgraded`, `deactivated`, `uninstalled`, `credential_issued`, `test_event_sent`, `delivery_retry`), `actor`, `detail` (never secrets) |

Reused, unchanged: `foulad_api_client` (the app's credential; `scopes.app = {installation_id, slug}` links it),
`foulad_tenant_member` (its seat in the business), `foulad_approval_request`, `foulad_audit_log`,
`foulad_idempotency_record`, `foulad_job_run` (delivery job heartbeat).

Future tables (Phase 2/3, not created): `foulad_app_developer` (developer organisation, verified domains, members,
payout profile), `foulad_app_review` (certification checklist and reviewer decisions), `foulad_app_oauth_client`
(public apps' OAuth client registrations), `foulad_app_usage` (metered usage for billing), `foulad_app_listing_l10n`.

## 5. Manifest

Schema: [`schemas/app-manifest.schema.json`](schemas/app-manifest.schema.json) (JSON Schema 2020-12), generated from
`src/lib/foulad/app-store/manifest.ts`. A unit test fails if the committed file differs; regenerate with
`UPDATE_SCHEMAS=1 npm run test:unit -- app-store`. Rules a schema cannot express are in `manifestIssues()` and are
returned by `apps_manifest_validate`.

| Section | Content |
| --- | --- |
| Identity | `manifest_version` (1), `slug`, `version` (semver), `name`, `summary`, `description` (English required, Arabic optional), `category`, `tags`, `listing` (icon, screenshots) |
| Developer | `name`, `website`, `support_email`, `privacy_policy_url`, `terms_url`, `country` |
| Distribution and delivery | `distribution` (`public`, `private`, `unlisted`), `delivery` (`native` reserved, `external`, `isolated`) |
| Reach | `countries` (ISO codes or `*`), `languages` |
| Capabilities | `provides`: dotted keys (`shipping.labels`, `payments.accept`, `accounting.sync_orders`) used for search, comparison and recommendations |
| Permissions | `role` (`viewer`, `operator`; `manager` for private apps only), `scopes[]` and `events[]` each with a reason and `optional`, `data` (customer personal data `none`/`masked`/`full`, stored outside Sedra, data locations, retention) |
| Dependencies | business `modules`, other `apps` (slug and range), `entitlements`, `external_account` (what the merchant must have elsewhere) |
| Configuration | declarative `fields` (section 11) |
| Endpoints | `base_url` (https), `webhook_path`, `health_path`, `oauth_redirect_uris` |
| AI | `assistant_summary` (untrusted text for assistants), `mcp_server_url` |
| Compatibility | `sedra_api` range, `mcp_protocol` versions, `config_renderer` version |
| Pricing (metadata only) | `model` (`free`, `included_in_plan`, `free_with_external_account`, `external_subscription`, `usage_based`, `one_time`, `contact_developer`), `billed_by` (`none`, `developer`; `sedra` refused until billing exists), `trial_available`, `notes`, `pricing_url`. No amounts |
| Support | `email`, `url`, `languages`, `response_time` |
| Sandbox | `supported`, `notes` |

Platform rules: `payments:sensitive`, `apps:write` and business-memory scopes are never grantable; every event needs
the scope that covers its data; external apps declare endpoints; event subscribers declare a webhook path; select
fields need options; secrets have no defaults; regular expressions must compile and must not nest repetition.

## 6. API contracts (all additive)

### Sedra app (iOS) and REST

The app calls the capabilities through the existing `POST /sedra/app/invoke/{capability}` with `{ tenant, input,
idempotency_key, dry_run }`, exactly like other Sedra capabilities; approvals appear in the existing approvals list.
People-only routes (outside the pipeline so secrets never reach audit or idempotency records):

| Route | Who | Body | Response |
| --- | --- | --- | --- |
| `POST /sedra/app/businesses/{tenant}/apps/installations/{id}/secrets` | owner, person | `{ values: { field: secret } }` | `{ installation, credentials: [{ field, fingerprint }], readiness }` |
| `POST /sedra/app/businesses/{tenant}/apps/installations/{id}/credential` | owner, person, private apps only | none | `{ api_key, api_key_prefix, webhook_signing_secret, webhook_url, warning }`, shown once; calling again rotates the key |

Both are in `ROUTE_COVERAGE` as documented exemptions (credentials are never available to AI). The `foulad/` path
alias exists as for every app route.

Phase 2 read routes (additive, each mapped to its capability in `ROUTE_COVERAGE`): `GET .../apps` (catalog),
`GET .../apps/{slug}`, `GET .../apps/installations`, `GET .../apps/installations/{id}`, `GET .../apps/deliveries`.

### Webhooks (developer contract)

- `POST` to `base_url + webhook_path`, JSON, headers `webhook-id`, `webhook-timestamp`, `webhook-signature`
  (Standard Webhooks v1, HMAC-SHA256 over `id.timestamp.body`), `user-agent: Sedra-Webhooks/1`.
- Body `{ type, id, timestamp, business: { id, handle }, installation_id, data }`. Fields are only added, never
  removed.
- 2xx within 10 s is success. Redirects are not followed and count as failure. Retries at about 1 min, 5 min,
  30 min, 2 h, 6 h, 12 h, 24 h (8 attempts, 10% jitter), then `dead`. After 25 consecutive failures the webhook is
  disabled and the installation shows `failing`; retrying a delivery re-enables it.
- Deliveries are at least once. Deduplicate on `webhook-id`. Reject timestamps older than 5 minutes.
- Event catalog: `src/lib/foulad/app-store/events.ts`. Delivered today: `app.ping`, `app.installed`,
  `app.deactivated`, `app.uninstalled`, `app.permissions_changed`, `app.config_changed`. Accepted in manifests,
  delivery Phase 1b: `order.created`, `order.updated`, `order.canceled`, `fulfillment.created`,
  `refund.completed`, `product.created/updated/deleted`, `inventory.low_stock`, `booking.created/canceled`,
  `customer.created`, `website.published`.

### App calls into Sedra

An active app calls the existing Agent API (`POST https://api.sedra.one/sedra/agent/invoke/{capability}`) with its
key (`Authorization: Bearer sdr_int_...`). It gets exactly its granted scopes and the manifest role in that one
business; human-approval capabilities become approvals; money actions are never directly available. Rate limits and
audit are the existing ones (audit rows carry the app's API client id).

### Developer API (Phase 2)

Under `https://api.sedra.one/sedra/developer/` with a developer session (Sedra account, verified email):
`POST apps` (create draft), `POST apps/{slug}/versions` (upload manifest; validated), `POST
apps/{slug}/versions/{v}/submit`, `GET apps/{slug}/versions/{v}/review`, `POST apps/{slug}/sandbox-installations`
(install into a developer's test business, `is_test_business`), `GET apps/{slug}/installations` (count and health,
no business data), `GET apps/{slug}/deliveries` (own deliveries, payload hashes only). Public apps get their
business credential through OAuth 2.1 (authorization code with PKCE) on the gateway's existing authorization server:
the owner's install approval is the consent, the token is a normal `sdr_int_` credential bound to the installation.

## 7. MCP capability definitions

Tools are generated by the gateway from the registry (dots become underscores, all names under 64 characters,
`readOnlyHint` for reads). Two additive descriptor fields, `destructive` and `open_world`, are now emitted when a
capability sets them; the gateway already honours both.

| Tool | Title | Kind | Scope / min role | AI behaviour |
| --- | --- | --- | --- | --- |
| `apps_catalog_search` | Search the Sedra App Store | read, untrusted | apps:read / viewer | yes |
| `apps_catalog_get` | App details, permissions and costs | read, untrusted | apps:read / viewer | yes |
| `apps_compare` | Compare apps | read, untrusted | apps:read / viewer | yes |
| `apps_recommend` | Recommend apps for a need | read, untrusted | apps:read / viewer | yes (deterministic keyword ranking; no model call in Sedra) |
| `apps_installations_list` | Installed apps | read, untrusted | apps:read / viewer | yes |
| `apps_installations_get` | Installed app details | read, untrusted | apps:read / viewer | yes (no secret values) |
| `apps_installations_health` | Check an installed app's health | read, open world | apps:read / viewer | yes (at most every 30 s) |
| `apps_deliveries_list` | App event deliveries | read | apps:read / viewer | yes |
| `apps_manifest_validate` | Validate an app manifest | read, not tenant scoped | apps:read | yes |
| `apps_install` | Install an app | write, humanApproval | apps:write / operator to propose; owner executes | proposal |
| `apps_installations_configure` | Change an installed app's settings | write, humanApproval | manager executes | proposal (secrets refused) |
| `apps_installations_activate` | Activate an installed app | write, humanApproval | owner executes | proposal |
| `apps_installations_deactivate` | Pause an installed app | write, humanApproval, destructive | manager executes | proposal |
| `apps_installations_permissions_update` | Change an app's permissions | write, humanApproval, destructive | owner executes | proposal |
| `apps_installations_upgrade` | Update an installed app to another version | write, humanApproval | owner executes | proposal; new permissions need `accept_new_permissions` |
| `apps_uninstall` | Remove an app | write, humanApproval, destructive | owner executes | proposal (approval kind `destructive`) |
| `apps_private_register` | Register a private app for this business | write, humanApproval | owner executes | proposal |
| `apps_webhooks_test` | Send a test event to an app | write, open world | apps:write / operator | yes (no business data) |
| `apps_deliveries_retry` | Retry an app event delivery | write | apps:write / operator | yes |

New scopes `apps:read` and `apps:write` (with consent texts in `SCOPE_INFO`). New "Read only" connections get
`apps:read` and new "Assistant" connections both, because presets are derived from the scope list. Existing
connections keep their stored scopes (opt-in, as with business memory). Suggested gateway prompt (Phase 1b, gateway
files belong to the MCP workstream): `find_integration` ("search, compare, explain permissions and costs, then
propose with apps_install; never ask the person for secrets").

## 8. Security and permission model

| Control | How |
| --- | --- |
| Identity | People: Sedra app sessions. Apps: `foulad_api_client` kind `integration` (hashed key, prefix lookup, 365-day expiry, revocable in the existing API clients screen too). AI: existing AI connections |
| Authorization | Capability scope + tenant role (existing). Owner for install, activate, permissions, upgrade, uninstall, private apps, secrets and credentials; manager for settings and pause; operator for test events and retries; viewer for reads |
| Least privilege | Apps get only granted scopes, at most the `operator` role for public apps, never `payments:sensitive`, `apps:write` or business memory. Optional permissions are off unless chosen |
| Human control | All changes to what an app can do are `humanApproval` for AI and run as the approving person (whose role is checked again at execution). Secrets and credentials only through people-only routes |
| Tenant isolation | Tenant id from the pipeline; every query filters by it; foreign ids answer `not_found`; private apps visible only to their business; unique install per business and app |
| Secrets | AES-256-GCM via `secret-box.ts` with AAD bound to business, installation and field; write-only; fingerprints for display; deleted on uninstall. Webhook signing secrets sealed the same way |
| Outbound safety (SSRF) | https on 443 only, no credentials in URLs, no IP literals or local names, every resolved address public; no redirects; 10 s timeout; 64 KB payload cap. Remaining gap: DNS is resolved again by `fetch` (rebinding window); Phase 2 pins the address |
| Prompt injection | Listings, manifests and installation details are marked `returns_untrusted_content`; `assistant_summary` is data |
| Audit | Every capability call (pipeline) plus explicit audit rows for the two people-only routes (field names and prefixes only) and the installation history table |
| Abuse limits | Pipeline per-actor limits (existing), 20/min secrets route, 10/min credential route, health checks at most every 30 s per installation, webhook auto-disable after 25 failures |
| No code execution | Manifests and settings are validated data; regular expressions are size- and shape-checked; the app never downloads code |
| Platform suspension | `suspended` status (platform admin, Phase 2 capability `apps.admin.suspend`, platform only) cuts access immediately |

Known exploitable-vulnerability check: none known in the slice. Two hardening items are listed (DNS pinning, and a
platform kill switch capability).

## 9. AI Business Partner integration

Aligned with `ai-business-partner.md` (branch `feat/ai-business-partner-architecture`):

- **No access to business memory.** `memory:read` and `memory:write` are in `NON_GRANTABLE_SCOPES`, so no app
  manifest can request them. Apps never read objectives, decisions, hand-offs or conversations.
- **Apps expose capabilities, the Partner reads context.** Installed apps appear to assistants as structured
  context through `apps_installations_list` and `apps_installations_get` (status, health, granted permissions), and
  their state changes are in the installation history. Phase 2: an `installed_apps` block (slug, status, health) in
  `memory_context`, read from the App Store, not copied into memory.
- **App capabilities through standard interfaces.** An app that wants assistants to use its functions declares
  `ai.mcp_server_url`; the owner connects that MCP server in the assistant (each server keeps its own OAuth). Sedra
  does not proxy third-party tools in the MVP. Phase 3 (owner decision): a gateway-side "app tool" namespace
  (`app_<slug>_<tool>`) proxied to the app's MCP server with the installation's grants, rate limits and audit.
- **Recommendations.** The Partner may store an App Store recommendation as a memory recommendation with evidence
  (`apps_recommend` output); accepting it is a person's act and installing still needs the install approval.

## 10. Storefronts, sales channels, website, subscriptions, MCP

- **Multi-domain storefronts:** `custom-domains` is a first-party entry bound to `foulad_domain`; state comes from
  the domain rows. Website-facing apps (`themes_components`) are delivered as data: theme JSON and section schemas
  validated like the existing website draft, published through `website.publish` (approval). `isolated` delivery
  is the future route for interactive components (rendered server-side in an isolated Worker, never script tags
  injected into the shared storefront Worker without review).
- **Sales channels:** external channel apps (`sales_channels`, e.g. Google Merchant Center) read the catalog with
  `catalog:read` and report listings back through their own records; a Phase 2 `sales_channel.external` entry in
  `GET /sales-channels` will list active channel apps (additive).
- **Website management:** apps never publish directly; `storefront:write` edits the draft and publishing stays an
  approval.
- **Subscriptions (customer subscriptions, module planned):** apps providing billing for subscriptions must use a
  first-party payment provider; App Store pricing metadata is about the app itself, not the merchant's customers.
- **MCP:** section 7; the gateway needs no code change for the new tools.

## 11. Native app (Sedra Apple) requirements

Location: More → **Apps & Integrations** (business context). All data comes from the capabilities in section 7
through `POST /sedra/app/invoke/{capability}` plus the two people-only routes.

Screens:

1. **Discover:** categories (`categories[]` from `apps_catalog_search`, with English and Arabic labels), search
   field (`q`), featured row (Phase 2), cards with icon, name, summary, developer, "Sedra" badge for first-party,
   availability badge (`available`, `preview` = "Preview", `planned` = "Coming soon", not installable) and the
   installed state.
2. **App detail:** description, screenshots, developer, support, countries, pricing model text (no prices),
   "What this app can do" (`permissions.scopes[].what_it_allows` plus `why`), events with "delivered today" flags,
   data handling (`permissions.data`), "Apps can never" list (`permissions.never`), requirements (modules, external
   account). Button: **Set up** (first-party: open `native.screen`), **Install** (third-party), or none (planned).
3. **Install sheet:** required permissions (fixed), optional permissions (toggles), settings form, confirm. Calls
   `apps.install`; owners only (others see "Ask an owner").
4. **Settings form (declarative renderer v1):** render `configuration.fields` in order, grouped by `group`.
   Controls: `text`, `url`, `email`, `phone` → text fields with keyboard type; `secret` → secure field, submitted
   only to the `secrets` route, shown afterwards as "Set (fingerprint)"; `boolean` → switch; `select` → picker;
   `multiselect` → multi picker; `number` → numeric field with `min`/`max`; `country`, `currency` → system pickers.
   Honour `required`, `default`, `placeholder`, `help`, `max_length`, `pattern` (validate locally; the server
   validates again), `visible_if` (show when another field equals a value). Unknown field types or a
   `config_renderer` above 1: show "Update the Sedra app to configure this app" and do not submit. Labels use
   Arabic when present, otherwise English.
5. **Installed apps:** `apps_installations_list` (third-party installations plus `native[]` Sedra integrations
   that are set up). Each row: status, health dot (`healthy`, `degraded`, `failing`, `unknown`).
6. **Installation detail:** status and actions (Activate, Pause, Remove), granted permissions with change
   (optional ones), settings, secrets (set/replace, fingerprints only), health with hints and failing deliveries
   (Retry), "Send test event", history. Private apps: **Get API key** (credential route, shown once with copy
   buttons and a warning; calling again rotates).
7. **Approvals:** proposals from assistants appear in the existing approvals list; `apps.uninstall` uses kind
   `destructive`, the others `config_change` with the preview (`will_grant`, `pricing`, `explanation`). A dedicated
   `app_install` review screen is optional (owner decision 6).

Rules: no downloaded executable code or web views running app-provided scripts (Guideline 2.5.2); external links
only to the developer's website, privacy policy and support. Deep links proposed: `sedra://business/{tenant}/apps`,
`.../apps/{slug}`, `.../apps/installations/{id}`; push type `app_health` (Phase 2) when an installation becomes
`failing`.

**Payments for apps (Apple guidelines, reviewed 2026-11-29).** Guideline 3.1.1 requires in-app purchase to unlock
features or functionality within the app; 3.1.3(b) lets items bought elsewhere be used in the app only if they are
also available as in-app purchases; 3.1.3(c) (enterprise) covers apps sold directly by the developer to
organisations and does not clearly cover third-party add-ons; 3.2.2(i) rejects interfaces that display third-party
apps "similar to the App Store", while 3.2.1(ii) allows collections designed for a specific approved need with
editorial content. Therefore: (a) the TestFlight build shows only free apps, `included_in_plan` and apps billed by
their developer outside Sedra (`free_with_external_account`, `external_subscription`, `usage_based`) as plain
information, with no purchase buttons, prices or links to buy; (b) any paid app sold by Sedra needs an owner
decision and App Review confirmation before it is built (likely in-app purchase in the iOS app); (c) the screen is
framed as "Integrations for your business" with editorial descriptions, not a general app store.

## 12. Developer workflow and developers.sedra.one

Workflow: create a Sedra account → (Phase 2) developer profile with verified domain → write a manifest (validate
with `apps_manifest_validate` or the JSON Schema in an editor) → test as a **private app** in a test business
(`apps_private_register`, install, set secrets, activate, get API key, `apps_webhooks_test`) → submit a public
version (Phase 2) → automated checks (schema, endpoints reachable over https, signature verification echo test,
health endpoint, privacy policy URL) → manual review (section 13) → published → updates are new versions;
businesses upgrade explicitly; new permissions need acceptance.

Proposed portal structure (repo `sedra-developers-by-foulad`, read-only for this workstream):

```
/apps/                       Overview: what apps are, delivery models, what apps can never do
/apps/quickstart/            Private app in 15 minutes (manifest, register, install, key, test event)
/apps/manifest/              Field reference generated from app-manifest.schema.json
/apps/permissions/           Scopes, roles, events, data declarations, least privilege
/apps/configuration/         Declarative settings fields and the native renderer (screenshots)
/apps/webhooks/              Event catalog, signing (Standard Webhooks), retries, idempotency (replaces build/webhooks.md "Planned")
/apps/calling-sedra/         Agent API with the app key, rate limits, approvals, errors
/apps/oauth/                 (Phase 1b) public app authorization
/apps/health/                Health endpoint contract, troubleshooting with assistants
/apps/sandbox/               Test businesses, test events, sandbox payment provider
/apps/review/                Submission, certification checklist, policies
/apps/mcp/                   Declaring an MCP server; how assistants use App Store tools
/reference/app-manifest.schema.json   Published schema ($id https://developers.sedra.one/schemas/app-manifest.schema.json)
```

## 13. Certification, billing and revenue share (architecture only)

- **Review states:** `draft → submitted → approved/rejected → published → deprecated/withdrawn` on
  `foulad_app_version`; `foulad_app.status` adds `suspended`. Checklist: identity and domain verified, manifest
  valid, least privilege justified per scope, data declaration matches privacy policy, endpoints https and healthy,
  signature verification proven, support contact answers, Arabic listing for GCC public apps (recommended), no
  instructions to assistants in listing text, security questionnaire for `full` customer data.
- **Certification tiers (proposal):** Listed (automated checks), Reviewed (manual), Sedra Certified (security review
  and ongoing health SLO). Tiers are listing metadata only.
- **Billing:** pricing metadata today; no charges. When decided: Sedra-billed apps would add `foulad_app_plan`
  (versioned, like `foulad_plan`), `foulad_app_subscription` per installation, usage records, and invoices through
  the existing `billing` module (`foulad_billing_*`), with in-app purchase where Apple requires it.
- **Revenue share:** a per-app or per-tier rate stored on the plan version at sale time (as marketplace commission is
  stored on each order share), payouts reported, not split, until a payment provider supports it.

## 14. Dependencies

- Existing: tenant module (API clients, members), agent governance (approvals, audit, idempotency, job runs),
  `secret-box.ts` with `SEDRA_SECRETS_KEY` (production refuses without it), business modules, entitlements
  (`features.ai_integrations` is the natural gate; recorded, not enforced today).
- Other workstreams: MCP gateway (OAuth for public apps, prompt), Sedra-Apple (screens), developer portal (docs),
  AI Business Partner (memory scopes non-grantable; `memory_context` block), multi-domain (website apps).
- Event producers (Phase 1b) depend on order, product, inventory and booking subscribers.

## 15. Acceptance criteria

1. A business finds an app by category or search, sees permissions, data handling and pricing model in English and
   Arabic, and Sedra integrations show their real state.
2. An owner installs, configures (settings and secrets), activates, changes optional permissions, pauses,
   re-activates, upgrades with explicit acceptance, and removes an app. A manager can change settings and pause; a
   viewer can only read.
3. An assistant can do every read and can only propose changes; approvals run as the approving owner.
4. The app's key works only for its business, scopes and role; pausing stops it at once; removal revokes it.
5. Another business can neither see a private app nor read or change an installation.
6. Secret values never appear in any response, audit row, idempotency record or log.
7. Events are signed (Standard Webhooks), retried with back-off, deduplicable, visible with status, retryable, and
   failing endpoints show in health with hints.
8. The committed JSON Schema equals the generated one; first-party entries validate.

Criteria 1 to 8 are covered by the slice except the iOS screens (Sedra-Apple) and Arabic summaries for third-party
listings (developer-provided).

## 16. Test strategy

- **Unit (`__tests__/app-store.unit.spec.ts`, 26 tests):** manifest acceptance and rules, non-grantable scopes,
  event/scope coupling, declarative settings validation, schema file equality, first-party catalog validity and PoC
  coverage, Standard Webhooks signing and verification (tamper, replay, wrong secret), back-off schedule, SSRF guard,
  capability contract (names, scopes, approvals, no secret inputs, destructive hints, owner check after approval),
  full lifecycle on in-memory services (install, refuse unrequested scopes and native entries, tenant isolation,
  secrets sealed, activation creates the scoped API client and webhook, signed delivery verifiable by the receiver,
  permissions applied to the credential, retries to dead and recovery, health hints, deactivate/reactivate,
  uninstall revokes and deletes, reinstall, upgrade acceptance, compare and recommend).
- **Existing suites** (`capabilities`, `mcp-coverage`) cover the new capabilities and routes automatically.
- **Smoke on Postgres (done on a private clone of the development database, script not committed):** AI validates
  and proposes a private app → owner approves → visible to that business only → AI proposes install → owner
  approves → other business gets `not_found` → owner sets secret, activates → credential issued → signed delivery
  verified → details contain no secret → the app's real key: `orders.list` succeeds, `catalog.products.create`
  `forbidden`, other business `tenant_forbidden`, App Store tools `forbidden` → paused: `tenant_forbidden` →
  removed: `unauthenticated` → AI proposes uninstall → owner approves.
- **Phase 1b:** HTTP integration test of the two routes; gateway e2e listing `apps_*` tools for read-only and
  assistant connections; a local HTTPS receiver for real delivery; concurrency test of two dispatchers.

## 17. Implementation priorities

| Phase | Content |
| --- | --- |
| **1 (this branch)** | Module and migration; manifest schema and rules; JSON Schema; first-party Bahrain catalog bound to existing systems; lifecycle; 19 capabilities; scopes; two people-only routes; Standard Webhooks outbox with job, retries, auto-disable, health; tests; this document |
| 1b | Sedra-Apple screens (section 11); event producers for orders, fulfilments, refunds, products, stock, bookings; gateway prompt and consent texts; regenerate `mcp-coverage.md` and the tool catalog; portal pages (quickstart, manifest, webhooks); DNS pinning; platform `apps.admin.suspend` |
| 2 | Developer accounts and API, submission and review, public OAuth credential delivery, read routes, `installed_apps` in `memory_context`, push on failing health, Postgres full-text catalog search, featured lists |
| 3 | Isolated runtime (Workers for Platforms, owner approval), app MCP tool proxy, billing and revenue share (owner decisions), certification tiers, more countries |

## 18. Decisions for the owner

Architectural:

1. **Third-party code policy:** confirm external-only now, and whether Workers for Platforms (paid add-on) may be
   trialled later for `isolated` apps.
2. **Who may install:** owner only (implemented) or also managers with a per-member permission (`apps.manage`)?
3. **Public app credentials:** OAuth 2.1 code exchange on the existing gateway (recommended) versus the connect-code
   pattern used for AI connections.
4. **Default AI access:** new connections get `apps:read` (and Assistant `apps:write` for proposals). Offer the new
   scopes to existing connections in the app?
5. **Categories:** the owner's list plus `operations` (bookings, address intelligence) and `other`. Keep?
6. **Approval screen:** generic approvals (implemented) or a dedicated `app_install` review kind (Sedra-Apple work)?
7. **Entitlement gate:** enforce `features.ai_integrations` (or a new `features.app_store`) for third-party installs?
8. **Business country:** businesses have no stored country yet; the App Store assumes Bahrain. Add `country_code` to
   business settings at onboarding?
9. **Delivery at scale:** in-process job now; move to Cloudflare Queues (included in the Workers Paid plan Sedra
   already uses?) when volume requires.

Commercial:

10. Whether Sedra sells any apps itself, and the model (in-app purchase on iOS per Guideline 3.1.1, or
    developer-billed only).
11. Revenue share and listing fees for third-party developers (no percentages proposed).
12. Which external integrations Sedra builds first for Bahrain (candidates: a local courier, WhatsApp Business
    notifications, Zoho Books or Odoo, Google Merchant Center).
13. Developer programme terms, review SLA and whether certification tiers are offered.
14. Whether planned first-party entries ("Coming soon") are shown to merchants during TestFlight.

## 19. Honest limits of the slice

- Only `app.*` lifecycle events are delivered; commerce events are accepted in manifests but not produced yet.
- Public third-party apps cannot be published yet (no submission or review API); private apps are fully usable.
- Public apps cannot receive their credential yet (OAuth delivery Phase 1b); private apps receive it through the
  owner's credential route.
- Delivery is at least once; two backend instances could send the same event twice (receivers deduplicate on
  `webhook-id`).
- Recommendations are keyword matches; assistants do the reasoning.
- iOS screens are not built (Sedra-Apple).
