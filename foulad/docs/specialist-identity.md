# Specialist identity and name personalisation (Build 13)

Status: on branch `feat/specialist-identity`, not deployed. Release after #43 by the owner's process.

Owner decision **D14** (Living Workforce proposal, #47): name personalisation ships in Build 13, released standalone
and independent of AI. It is **not AI**: no model and no credits, on every plan including free, with no
entitlement or activation gate. Arabic names and short role titles are approved (**D15**).

This is carved out of the Living Office (PR #45, `living-office-contracts.md` §5.7 on that branch) and reuses its
pieces:
- the capability names `office.personalisation.get` and `office.personalisation.set`;
- the routes;
- the storage: the workspace settings `office` JSON in the business-memory module (included here unchanged from
  #45, migrations included);
- the personalisation options.

When #45 merges, its own copies of the personalisation capabilities and defaults must be removed in favour of
`lib/foulad/specialist-identity.ts` (merge note on #45).

## Specialists

| key | default_name en / ar | role en / ar |
| --- | --- | --- |
| manager | Khalid / خالد | Business Manager / المدير |
| sales | Sara / سارة | Sales & Orders / المبيعات |
| finance | Zain / زين | Finance & Payments / المالية |
| inventory | Ali / علي | Inventory & Operations / المخزون |
| marketing | Maryam / مريم | Marketing / التسويق |
| support | Noor / نور | Customer Support / الدعم |

- Keys are permanent.
- `specialist_id` is stable per business and key: `spc_` + 26 chars of base32(sha256(`tenant_id:key`)).
- Personal names are customisable per business. Role titles are standardised and localised, and never
  merchant-editable.
- Default looks (`look:v1:…`) follow #47.
- Renaming never touches keys, roles, skills, permissions or assignment history.

## API

`GET /sedra/app/businesses/{t}/office/personalisation[?lang=en|ar]` (viewer and above; `/foulad` alias).
The language comes from `lang` or `Accept-Language` and defaults to English.

```
{
  specialists: { [key]: { display_name?, palette? } },        // stored overrides (unchanged from #45)
  seasonal_decorations: boolean,
  options: { skin, hair, shirt, hair_style, accessory, display_name },
  keys: ["manager","sales","finance","inventory","marketing","support"],
  identities: [{
    key, specialist_id,
    role: { en, ar }, default_name: { en, ar },
    display_name: string | null,
    name: { resolved, en, ar },                                // display_name ?? default_name; resolved in the request language
    palette: { skin?, hair?, shirt?, hair_style?, accessory? } | null,
    default_appearance: "look:v1:…",
    customised: boolean
  }],
  revision: number
}
```

`POST` to the same path (manager and above, people only; send `Idempotency-Key`):

```
{ if_revision?: number, only_if_default?: boolean, seasonal_decorations?: boolean,
  specialists?: { [key]: { display_name?: string | null, palette?: {...} | null } | null } }
```

- **Display names.** Trimmed, 1-24 characters, any script. Control and invisible formatting characters are refused.
- **Restore.** `display_name: null` restores one name; `{ key: null }` restores all defaults for that specialist.
- **Concurrency.** Pass `if_revision` from the last read; a stale value returns 409 `conflict` with `reason
  revision_mismatch` and `current_revision`. The store itself is a compare-and-set on the revision, so concurrent
  writers can never both succeed. `revision` increments on every write.
- **Migration.** `only_if_default: true` is the one-time import of names the app stored locally. Each name applies
  only where Core has no customised name; the others are skipped. Restores (null) are not allowed in this mode.
  It is atomic per request, works with `if_revision`, and is audited with `source: app_migration`.
- **Response.** The GET shape plus `applied: [key]` and `skipped: [{ key, reason: "core_customised" }]`.

## Audit

Every change writes an audit entry (`office.personalisation.changed`) in the merchant's activity history. It records
who, the channel, the source (`merchant` or `app_migration`), the new revision, and per specialist the old → new
display name and whether the look changed. The pipeline's own audit of the call is kept too. No secrets.

## Where names are shown

`identitiesFor(container, tenantId, lang)` and `specialistIdentity(container, tenantId, key, lang)` resolve names.
On `foulad/main`, no existing channel shows specialist names yet: notifications have no `data.specialist`, and the
dashboard and MCP results have no names. Using the helpers in notifications, the feed and MCP is part of #45 and
Wave 1, so no new channel is built here.
