# Business profile contract (Core side)

Status: implemented on branch `feat/business-profile` (2026-12-01). Everything is additive and optional: no existing
field, route or behaviour changes, and an incomplete profile never blocks checkout or publishing.
Owner of the app side: Sedra-Apple.

The business profile is the single source of truth for a business's public identity. It is reused by the storefront
(contact, footer, logo, favicon, social links), the legal pages (tokens), the Sedra app and AI assistants (MCP).

All app routes are under `/sedra/app` (the `/foulad/app` aliases behave identically). Errors use the standard
envelope; branch on `details.reason`.

## Endpoints

| Route | Capability (min role) | Request | Response |
| --- | --- | --- | --- |
| `GET /businesses/{t}/profile` | `business.profile.get` (viewer; scope `platform:read`) | none | the profile (below) |
| `POST /businesses/{t}/profile` | `business.profile.update` (manager; scope `storefront:write`) | any subset of the fields below, plus optional `idempotency_key` and `dry_run: true` | `{ tenant_id, industry, changed: ["contact.phone", ...], profile }`; dry run: `{ preview: { will_change, legal_identity, requires_owner, values_are_verified: false } }` |

Both are also reachable through `POST /sedra/app/invoke/{capability}`, the Agent API and MCP (`business_profile_get`,
`business_profile_update`). `business.profile.get` is one of the on-device model tools (`GET ai/device-tools`): it
is business-public information with no restricted data.

The earlier body `{ industry }` (owner) and its `industry` response field are unchanged.

## Update body

Every key is optional; give at least one. `null` clears a value. Localized texts are `{ en?, ar? }` (at least one).

| Field | Type | Who |
| --- | --- | --- |
| `trading_name` | `{en, ar}`, max 80 | manager, owner |
| `contact` | `{ phone?, whatsapp?, email?, address?: {en, ar} }` (each nullable; phone digits, spaces, `+`, `-`, brackets) | manager, owner |
| `opening_hours` | `{en, ar}`, max 500 | manager, owner |
| `logo`, `favicon` | `{ asset_id: "med_..." }`: an image in this business's media library (another business's image: 400 `asset_not_found`) | manager, owner |
| `social` | `[{ network: instagram\|x\|facebook\|tiktok\|snapchat\|youtube\|linkedin\|whatsapp, url: https }]`, max 10 | manager, owner |
| `legal_name` | `{en, ar}`, max 200 | owner |
| `legal_entity_type` | string, max 80 | owner |
| `cr_number` | letters, digits, hyphens, max 30 | owner |
| `cr_branch` | letters, digits, hyphens, max 10 | owner |
| `registered_address` | `{en, ar}`, max 300 | owner |
| `industry` | as before | owner |

Refusals: a manager changing legal identity or industry: 403 `forbidden`, `details.reason: "owner_only"`; a viewer:
403 `tenant_forbidden`.

There is no field to mark anything verified. Values entered here are always `unverified`.

## Profile (response)

Every field except `industry` is a field view:

```json
{ "value": <value or null>, "status": "verified" | "unverified" | "lapsed" | "missing", "source": "...", "updated_at": "...", "verified_at": "...", "unverified_value": <...> }
```

- `status`: `verified` only from a completed business verification (verified or expiring_soon); `unverified`:
  entered by the business; `lapsed`: verified once, verification no longer current (expired, suspended, revoked);
  `missing`: no value.
- `source`: `business_verification`, `merchant` (a person), `assistant_proposal` (an AI proposal a person approved),
  `website` (the website's own store name, contact, logo, favicon or social links, used while the profile has no value),
  `business_name` (trading name falls back to the business name).
- `unverified_value`: present on a verified legal field when the business entered a different value (it needs
  re-verification; the verified value is what customers see).

```json
{
  "tenant_id": "ten_...", "industry": null,
  "trading_name": { ... }, "legal_name": { ... }, "legal_entity_type": { ... }, "cr_number": { ... }, "cr_branch": { ... },
  "registered_address": { ... },
  "contact": { "phone": { ... }, "whatsapp": { ... }, "email": { ... }, "address": { ... } },
  "opening_hours": { ... }, "logo": { "value": { "asset_id": "med_...", "url": "https://..." }, ... }, "favicon": { ... }, "social": { ... },
  "verification": { "status": "not_started", "verified": false, "verified_at": null },
  "completeness": { "missing": ["legal_name", "cr_number"], "blocks_selling": false },
  "updated_at": "..."
}
```

Legal identity precedence: current verified value, else the business-entered value, else the lapsed verified value.
When verification reaches `verified` (automatic approval, reviewer approval, reinstatement, renewal), Core records the
verified legal name, entity type, CR number and branch on the profile; later edits to the verification details are
not shown as verified until the next approval.

## AI assistants

- `business.profile.get`: any assistant with `platform:read` and a seat in the business.
- `business.profile.update` with public or legal fields: always a proposal (`status: "pending_approval"`,
  nothing changes) because profile values are live on the storefront at once. A manager or owner approves public
  fields; legal identity must be approved by the owner (a manager's approval fails with
  `owner_approval_required`). The approved change is recorded with `source: "assistant_proposal"`, the approval id
  and the approving person. `industry` keeps its earlier rule (owner-level credential, direct).
- Approval presentation: kind `config_change`, summary "Business profile change proposed by an assistant".

## Storefront (`GET /store/sedra/site`, additive)

- `site.business`: the public subset, in every mode (published, preview, unpublished):
  `{ trading_name, legal_name, legal_entity_type, cr_number, cr_branch, registered_address, legal_identity_verified,
  contact: { phone?, whatsapp?, email?, address?, opening_hours? }, logo_url, favicon_url, social }`.
- `site.config` as rendered: the profile's trading name (`branding.store_name`, en/ar), logo, favicon, contact,
  opening hours and social links take precedence over the website's own; the website's values remain the fallback
  (never migrated or erased), and the trading name then falls back to the business name. Presentation (colours,
  fonts, navigation, footer text) stays in the website draft. `{{tokens}}` in texts
  are resolved (see `docs/merchant/legal-templates/README.md`). The stored draft and published configuration are never
  changed, and the draft keeps its tokens for editing.

## Not in this release

Receipts and invoices showing the seller identity, and a VAT number token, are next-release backlog.
