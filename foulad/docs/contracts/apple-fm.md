# Apple Foundation Models contract, Core side (D7)

Status: implemented on branch `feat/apple-fm-core-contract` (2026-12-01). Spec: `docs/architecture/intelligent-commerce-engine.md`, D7.
Owner of the app side: Sedra-Apple. Everything here is additive: no existing field, route or behaviour changes.

## What it does

The Sedra app lets a merchant describe a website or campaign change in natural language. The on-device model
(Apple Foundation Models, guided generation through `DynamicGenerationSchema`) produces a structured patch; Core
checks it and returns an editable, validated DRAFT proposal. Nothing is ever published by this flow, no cloud
credits are used, and no executable content is accepted.

```
app: GET generation-schema ──▶ device model (calls read-only tools via /invoke) ──▶ POST website/validate
     ──▶ merchant edits / accepts ──▶ POST website/draft {normalized_patch, assisted_by:"on_device"} ──▶ publish = approval (unchanged)
     POST ai/device-usage (counts only)
```

All app routes are under `/sedra/app` (the `/foulad/app` aliases behave identically). Errors use the standard
envelope; branch on `details.reason`.

## Endpoints

| Route | Capability (min role) | Request | Response |
| --- | --- | --- | --- |
| `GET /website/generation-schema?target=site\|section\|campaign_overlay\|copy&theme_id` | `website.generation_schema` (any signed-in person; not tenant-scoped) | query | `{ generation_version: 1, format_version: 2, target, theme: {id, version, manifest_version}, on_device_locales: ["en"], allowed_sections[], limits, schema, instructions: {en}, validate: {method, path, body}, notes[] }`. Unknown theme: 400 `unknown_theme`. |
| `POST /businesses/{t}/website/validate` | `website.validate_draft` (manager; read, writes nothing) | `{ target?: "site" (default) \| "section" \| "campaign_overlay" \| "copy", patch: object, theme_id?, if_revision?, assisted_by?: "on_device" \| "cloud" \| "template" \| "manual" }` | `{ valid, target, theme_id, assisted_by, issues: [{pointer, code, message}], warnings: [{pointer, code, message}], limits, normalized_patch (null unless valid), draft_revision, revision_matches }` |
| `POST /businesses/{t}/website/draft` (existing) | `website.update_draft` (manager) | additive `assisted_by` | unchanged. With `assisted_by` `on_device` or `cloud` the patch is validated in full first and the normalized patch is saved; invalid: 400 `invalid_input`, `details.reason: "draft_validation_failed"`, `details.issues`. `draft_changed_by.assisted_by` records it. Without `assisted_by` (or `manual`/`template`) behaviour is exactly as before. |
| `GET /businesses/{t}/ai/device-tools` | `ai.device_tools.list` (viewer; people only) | none | `{ tools: [{name, capability, title, description, input_schema, returns_untrusted_content, tenant_scoped, invoke: {method: "POST", path: "/sedra/app/invoke/{capability}", body}}], unavailable: [{capability, reason}], policy }` |
| `GET /businesses/{t}/ai/routing?task&locale&device_model&cloud_requested&trigger` | `ai.routing_policy` (viewer; people only) | `task` (below), `locale` en\|ar, `device_model` (availability, default `unknown`), `cloud_requested` (default false), `trigger` person\|schedule | `{ path: "deterministic" \| "on_device" \| "cloud", method: "core" \| "curated_template" \| "apple_foundation_models" \| "native_ai", reason_code, fallback, uses_cloud_credits, task, locale, cloud: {eligible, reason} }` |
| `POST /businesses/{t}/ai/device-usage` | `ai.device_usage.record` (operator; people only; write) | `{ events: [{task, locale, outcome, latency_ms, model, count?}] (1-50), idempotency_key? }` | `{ recorded, provider: "apple_on_device" }`. Replay with the same key returns the stored result. |
| `GET /businesses/{t}/ai/device-usage?period=YYYY-MM` | `ai.device_usage.summary` (viewer; people only) | query | `{ provider: "apple_on_device", period, total, by_task, by_outcome, by_locale, by_latency, by_model_availability }` |

Every capability is also callable through `POST /sedra/app/invoke/{capability}`. `website.generation_schema` and
`website.validate_draft` are offered to MCP assistants (read tools); the `ai.*` capabilities are people-only
(documented exemption: the on-device contract belongs to the Sedra app).

## Guided-generation schema

- Derived from the live `SiteConfig` / `Section` schema with `z.toJSONSchema` (as `website.schema` is), then narrowed:
  - sections: the theme's sections that a model may generate. Never `testimonials` (no invented social proof);
  - images only by media library id (`image_media_id`, gallery `media_id`, pattern `^med_[0-9A-Za-z]{8,40}$`); there is no URL field;
  - links (`href`): store paths or https only;
  - animations: `none`, `fade`, `rise`;
  - text `{en, ar}` with mobile-first `maxLength`, fewer items (below).
- Keyword subset, chosen to map onto `DynamicGenerationSchema`: `type, properties, required, additionalProperties:false, enum, const, items, minItems, maxItems, minimum, maximum, maxLength, pattern, anyOf, description`. No `$ref`, defaults or formats.
  The device model does not enforce `maxLength`; validate does.
- `campaign_overlay`: `{ announcement?, banner? {title, subtitle?, image_media_id?, image_alt?, cta? {label, href: /products|/categories|/collections|/search…}}, featured? {title?, source: merchant_pick|top_sellers_in_stock|category, product_ids? (≤ 8), category_id?}, accent? }`. D5 owns the stored campaign and re-validates when the draft campaign is created. No prices or claims.
- `copy`: `{ title?, subtitle?, body?, cta_label?, announcement?, seo_title?, seo_description? }` (at least one).
- The app writes English only on device (`on_device_locales: ["en"]`); Arabic comes from curated templates or the merchant.

**Mobile-first limits** (`limits` in both responses). They come from the theme manifest (`themes/manifests`, D4):
its `limits` tighten the defaults below, never loosen them. Home sections: at most the manifest's
`default_sections_max` (6 for every current manifest; default 8); `banner_max_height_mobile_px` is passed through. Announcement 90 characters; announcement 90 characters; title 60, subtitle 140, eyebrow 30,
body 1200, text 300 (split 600, feature text 120, feature title 40), button label 24, alt 120, FAQ question 120 and
answer 400, SEO title 60 and description 155; features 4 items, FAQ 6, gallery 6, product ids 8, category and service
ids 8; product and service list `limit` 12, category grid 8.

## validate_draft

Read only: it never creates the website row, never writes the draft, a version or a preview token (tested: the
row's draft and `updated_at` are unchanged). Checks, in order:

1. `revision_matches` (warning `revision_conflict` if not; `update_draft` would answer 409).
2. Content safety on the raw patch (issue codes `unsafe_markup`, `unsafe_url`, `unsafe_css`, `unsafe_template`, `unsafe_character`, `forbidden_key`, `too_large`, `too_deep`): HTML tags or comments, `javascript:`/`data:` URLs, event handlers, CSS (`url(`, `expression(`, `@import`), template syntax, control characters, and keys such as `html`, `css`, `script`, `__proto__`.
3. Media ids resolved from this business's library (`unknown_media` otherwise; another business's ids look the same as unknown).
4. Full schema (`SiteConfig` for site patches merged onto the current draft exactly as `update_draft` merges; `Section`, overlay or copy shapes otherwise): Zod codes such as `invalid_union`, `too_big`, `unrecognized_keys`, with JSON pointers relative to the patch.
5. Theme and module compatibility, which publish enforces (`unsupported_section`, `module_inactive`, `duplicate_slug`): issues for keys in the patch, warnings for keys it does not touch.
6. Mobile-first limits (`text_too_long`, `too_many_items`, `limit_exceeded`, `animation_not_allowed`, `section_not_generatable`): issues when `assisted_by` is `on_device` or `cloud`, warnings for people.
7. Image URLs only from the business's media library or already on its website (`url_not_in_media_library`); products, categories and services only the business's, narrowed to a vendor seat (`unknown_reference`; foreign ids are never confirmed).
8. Campaign overlay accent: text on it must reach 4.5:1 with white or near-black (`contrast_insufficient`).

Warnings also include `missing_translation`, `duplicate_id` and `multiple_heroes`.
AI-assisted SEO patches keep the merchant's other SEO settings (its image). Site patches replace whole top-level keys,
as in `update_draft`: send the full `home.sections` array.

## Device tools

The tool list maps to existing read capabilities. The app calls each through `POST /sedra/app/invoke/{capability}`
as the signed-in person, so role, scopes, vendor seat, module gates, rate limits and audit apply there too:

`website.schema`, `website.get`, `catalog.products.search`, `catalog.products.get`, `catalog.categories.list`,
`inventory.levels.list`, `delivery.options.list`, `tenant.config.get` (business profile), `media.search`. Planned and
listed with reason `not_available_yet` until they exist: `website.themes.list`, `website.themes.get` (D4),
`calendar.upcoming`, `campaigns.get` (D5).

Never customers, orders, finance, payments, team, bookings or any write: enforced by a deny pattern as well as the
list, and tested. Withheld tools come back in `unavailable` with `role_too_low`, `vendor_seat`, `missing_scope`,
`missing_permission`, `module_inactive` or `feature_disabled`.

## Routing policy

Deterministic and pure (`lib/foulad/apple-fm/routing.ts`):

| Task | Rule |
| --- | --- |
| `calculation`, `pricing`, `stock`, `scheduling`, `policy`, `validation`, `recommendation_selection` | Always `deterministic` / `core`. |
| `site_draft`, `section_draft`, `campaign_overlay_draft`, `copy`, `seo`, `summary`, `layout_suggestion` in English | `on_device` when the app reports `device_model: available`; otherwise `cloud` if allowed, else templates. |
| Any generative task in Arabic | Never on device. Real businesses: `curated_template` (`arabic_templates_for_real_businesses`, owner decision 3). An eligible test business may use `cloud` on request. |
| `translation` | Templates, or `cloud` if allowed. |

Cloud is allowed only when all hold: the business is eligible for native AI (`native-ai/control.ts` eligibility, so
today only the allow-listed internal test business), it is a test business, a person asked for it, and the trigger is
not a schedule. `fallback` says what to do if the chosen path fails at run time (templates, never the cloud).

`device_model` values mirror `SystemLanguageModel.availability`: `available`, `device_not_eligible`,
`apple_intelligence_not_enabled`, `model_not_ready`, `unsupported_locale`, `unknown`.

## Usage telemetry

- Event fields are closed enums plus one number: `task` (routing tasks), `locale` (`en`, `ar`), `outcome` (`completed`,
  `validated`, `rejected_by_validation`, `fallback_template`, `fallback_cloud`, `cancelled`, `failed`, `unavailable`),
  `latency_ms` (0-600000, stored only as a bucket: `lt_500ms`, `500ms_1s`, `1s_2s`, `2s_5s`, `5s_10s`, `gte_10s`),
  `model` (availability), `count` (1-20, default 1). Unknown fields are refused (400), so no prompt, output or other
  text can be sent or stored.
- Stored as counters in `foulad_ai_device_usage` (one row per business, UTC day and dimension combination;
  `provider = "apple_on_device"`, no cost column). It follows the cloud ledger's store pattern (`native-ai/ledger.ts`),
  but in its own table, so no credit, ceiling or cloud usage total ever counts it.
- Rate limits: 30 requests per minute per IP on the route, and the pipeline's 30 writes per minute per person; at
  most 50 events per request. Writes take an `idempotency_key` (the route generates one if the app omits it; send one
  per batch so retries do not double count).

## Tests

- Unit: `src/lib/foulad/__tests__/apple-fm.unit.spec.ts` (schemas for every theme and target, safety, validate writes
  nothing, pointers, media, references, limits, routing table, telemetry privacy and aggregation, tool scoping).
- Integration (Postgres, app routes): `integration-tests/http/apple-fm-contract.spec.ts`.
- MCP coverage and merchant-only reviews updated (`mcp-coverage.ts`, `mcp-merchant-only.unit.spec.ts`).

## Next

- D4 (manifests merged in #115 and already used here for limits): the themes tools become available automatically once `website.themes.*` exist.
- D5: calendar and campaigns tools become available; the campaign record re-validates overlays with the same checks.
- Sedra-Apple: adopt `generation-schema`, `validate`, `assisted_by` on draft writes, the tool list, routing and telemetry.
