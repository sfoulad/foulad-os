# Sedra Address Intelligence and standard addresses

Status: implemented and tested on 2026-11-29 (suite `tools/e2e/address-acceptance.mjs`). Delivery enforcement starts in `warn` mode.
All API changes are additive. Every existing customer address and historical order is preserved.

## Findings (government GIS, 2026-11-29)

| Source | Result |
| --- | --- |
| Original locator used by Foulad-App and Fullstops: `locatorservices.gov.bh/locatorproxy/proxy.ashx` → `BahrainLocator_Query/MapServer/2` (BLOCK_NO, ROAD_NO, BUILDING_NO) | The proxy returns "Invalid Access". The ArcGIS service (11.1) returns `499 Token Required`, and its services directory lists no public services. **No longer publicly usable.** Getting around it (spoofed referrer, borrowed token) would be circumvention, so it is not done. |
| Bahrain Explorer (iGA GIS Directorate) | A public website for people. It has no published developer API or terms for machine use, so its internal endpoints are not used. |
| Ministry of Municipalities GeoExplorer (ma-investment.gov.bh ArcGIS) | 403 from this network. No public API documentation. |
| **iGA open data (www.data.gov.bh)** | 37 GIS place datasets, 9,164 places with block, governorate and WGS84 coordinates, under the **Bahrain Open Government Data License v1.1**. The licence allows commercial applications, with attribution and the government disclaimer. **Used.** |

The old Dart code converted ArcGIS x/y with an ad-hoc UTM string plus hand-tuned offsets. With access, the Core
locator requests `outSR=4326` and gets WGS84 directly.

## How a location is found

`resolveAddress` (country-independent) tries, in order:

1. **Official locator.** The Bahrain government ArcGIS query. Off until iGA issues Sedra a token: set
   `SEDRA_BH_LOCATOR=authorized` and `BH_LOCATOR_TOKEN` (optional `BH_LOCATOR_URL`). Result: `verified_official`.
2. **Building cache.** Map points that people confirmed for a building/road/block. Stored anonymously (no customer,
   order or person). Two confirmations within 75 m mark an entry `confirmed`. A far-off confirmation marks it `disputed`.
3. **Block index.** The block centre and radius from the open-data extract (`data/bh-blocks.json`: 416 blocks, 392
   with a governorate). Blocks missing from the index get a governorate only when at least 85% of neighbouring
   blocks agree. Area names are curated by Platform Admin, never guessed.
4. **Manual map pin.** Always available. The client opens its own map, centred on the block, at no cost to Sedra
   (Apple MapKit in the app; OpenStreetMap or the device map on the web).

Measured accuracy of block centres (leave-one-out over 9,061 public places): median 263 m, p75 438 m, p90 728 m, p95 1,056 m.
That is good enough to validate a block, identify the area and centre the map. It is **not** accurate enough to
deliver to a door, so Bahrain delivery always needs a confirmed pin unless an official or confirmed building
location exists.

Evidence from known public addresses (official coordinates from iGA open data vs. the Core lookup):

| Place | Block | Official | Core result | Distance |
| --- | --- | --- | --- | --- |
| Bahrain National Museum | 322 | 26.241057, 50.597635 | 26.233230, 50.600260 | 909 m (radius ±1,351 m) |
| Bab Al Bahrain | 304 | 26.233144, 50.575968 | 26.232110, 50.576336 | 121 m |
| Seef Mall (Seef) | 428 | 26.231530, 50.537680 | 26.234730, 50.538692 | 370 m |
| Salmaniya public school | 311 | 26.221727, 50.571332 | 26.219742, 50.571495 | 221 m |

All four returned the CAPITAL governorate.

Attribution (required by the licence, also returned as `attribution` by the API): "Block reference data derived by
Sedra from Information & eGovernment Authority open datasets via www.data.gov.bh, governed by the Bahrain Open
Government Data License (www.nea.gov.bh/Documents/OpenDataLicense.pdf). The government is not liable for any
damage or loss caused by the use of the datasets or derived analyses."

## SedraAddress v1 (one format everywhere)

The fields are:
- `v: 1`, `country_code`
- recipient and contact: `recipient_name`, `phone` (E.164)
- Bahrain structure: `area`, `region` / `region_ar` (governorate), `block`, `road`, `building`, `flat`, `floor`, `instructions`
- international lines: `address_1`, `address_2`, `city`, `province`, `postal_code`
- `address_text`: the formatted single line
- `location { lat, lng, source, accuracy_m, confirmed, confirmed_at }`
- `verification`: `verified_official`, `pin_confirmed`, `community_confirmed`, `approximate`, `unverified` or `legacy_unstructured`
- `lookup { source, attribution, checked_at }`

It is stored in `metadata.sedra_address` on Medusa addresses (customer address book, cart, order, stock location) and
in booking location JSON. Medusa's own columns stay filled, so existing screens keep working. Digits in
Arabic-Indic script are accepted.

## Country schemas (Core configuration)

- `GET /sedra/address/schemas` and `GET /sedra/address/schemas/{country}` are public. They return the fields, labels (en/ar), patterns, `required_for` (delivery, location, profile), `geo_unit`, `require_location_for_delivery`, `bbox` and `map_centre`.
- Bahrain delivery requires: recipient name, contact number, building, road and block, plus a confirmed map location. Flat, floor, area and instructions are optional.
- Other countries use an international schema (`address_1` and city required).
- Platform Admin: `GET` / `POST /sedra/app/admin/address/schemas { schema }` (audited).

## Endpoints

| Endpoint | Purpose |
| --- | --- |
| `POST /sedra/address/resolve` | `{ country_code, block, road?, building? }` returns `status` (building_match, area_match, not_found or invalid), `precision`, `location`, `area` (code, name, region), `requires_pin_confirmation`, `map_centre`, `source`, `attribution`. Public and rate-limited. |
| `POST /sedra/address/validate` | `{ purpose, address }` returns `ok`, `errors[]` (field, reason), `warnings[]` (for example `pin_far_from_block`), the normalized `address` and the resolution. Nothing is stored. |
| `POST /store/sedra/carts/{id}/delivery-address` | Publishable key; shopper sign-in optional. `{ address }` or `{ address_id }` (a saved address, owner only) sets the cart's delivery address. Returns `ok`, `errors`, `warnings`, `address`, `enforcement`. Shoppers never need phone verification. |
| `/sedra/customer/account/addresses` | Existing. Additive inputs: `recipient_name`, `floor`, `location { lat, lng, source, confirmed }`. Additive outputs: `sedra_address`, `ready_for_delivery`, `missing_for_delivery`. The same address book serves every Sedra store. |
| `GET /sedra/app/businesses/{t}/orders/{id}/delivery-location` | Operators and above, own orders only (vendors: their own shares). Returns the immutable snapshot, address, location and directions (Google Maps, Apple Maps, Waze, `geo:`). No API keys involved. |
| `GET`/`POST /sedra/app/businesses/{t}/orders/{id}/location-shares` | Managers and above. `{ hours: 1-72, include_contact? }` creates a link `…/sedra/sites/location/{token}`: expiring, revocable, view-counted, audited. Without `include_contact`, only the first name and no phone are shown. |
| `POST …/location-shares/{share}/revoke` | Stops a shared link immediately (audited). |

Listing, creating and revoking share links check that the order belongs to the business and, for a vendor-scoped
person, to their vendor; a share can only be revoked through its own order.
| `GET /sedra/sites/location/{token}` | Courier view: `private, no-store`, `noindex`, rate-limited. |
| `GET /sedra/app/admin/address/blocks?country&q` | Platform Admin. Block index with source and extraction date. |
| `POST /sedra/app/admin/address/blocks/{code}` | `{ area_name, area_name_ar }`. Curate area names. |
| `POST /sedra/app/admin/address/blocks/refresh` | Reload the bundled open-data extract. |

Capabilities (MCP and app invoke):
- `address.resolve`
- `orders.delivery_location.get` (contact numbers masked for AI)
- `locations.address.set` (branches, validated, dry_run)
- `bookings.locations.upsert` (now accepts `structured_address`)

Creating or revoking share links is human-only.

## Checkout enforcement and migration

- Policy `delivery_address_enforcement`: `off`, `warn` (default) or `enforce`. Set it with `POST /sedra/app/admin/onboarding/policy`; it is kept in history.
  - `warn` accepts the order, and `metadata.sedra_delivery.quality` shows the address quality.
  - `enforce` refuses `/store/carts/{id}/complete` for a delivery (not pickup) without a complete structured address and confirmed location (`delivery_address_incomplete`).
  - Completeness is re-derived from the stored `sedra_address` fields at checkout (`storedDeliveryStatus`). The `metadata.sedra_address_complete` flag is informational only, because address metadata is writable through the standard Medusa `POST /store/carts/{id}`.
  - A structured address whose Medusa columns (`address_1`, `country_code`) were changed later through the standard cart API is refused as `delivery_address_stale`. Clients must set delivery addresses through `/store/sedra/carts/{id}/delivery-address`.
- **Building cache contributions** come from placed orders (once per order, on `order.placed`), from signed-in customers saving an address, and from merchant branch addresses. Anonymous cart edits and `/sedra/address/validate` never write to the cache.
- **Switch to `enforce` only after** storefront checkout and Sedra Apple send structured addresses through `/store/sedra/carts/{id}/delivery-address`. Today's storefront sends one free-text line.
- **Order snapshot.** On `order.placed`, `order.metadata.sedra_delivery` stores `{ v, captured_at, address, hash, method, quality, delivery }`. It is written once and never changed, so later edits to a saved address don't affect orders. Orders placed earlier keep their stored address and are shown with `immutable: false`.
- **Existing addresses.** The one-time migration script `address-intelligence-setup` only loads the block index. Existing customer addresses and orders are **not written**: their structured view (`legacy_unstructured` or `unverified`) is derived on read, and an address gains a stored `sedra_address` only when its owner saves it again.

## Storefront checkout: what has to change (not done yet)

Today `apps/storefront/src/index.tsx` (`GET /checkout` section 2 and `POST /checkout/address`) builds one free-text
`address_1` ("Building …, Road …, Block/Area …") and sends it with the standard `store.updateCart({ shipping_address })`.
That address has no `sedra_address`, so it is `legacy_unstructured`: accepted in `warn`, refused in `enforce`.
Changes needed before the policy can be switched to `enforce`:

1. **Form fields.** Split the combined "Block / area" input into `block` (numeric, 3-4 digits) and an optional `area`.
   Split "Building / flat" into `building` and `flat`, and add `floor`. Use `recipient_name` and `phone` from step 1
   (`sedra_checkout.name` / `phone`). Read labels, patterns and required fields from
   `GET /sedra/address/schemas/bh` instead of hard-coding them, and drop the hard-coded `city=Manama` default.
2. **Map pin.** After block (and road and building) are entered, call `POST /sedra/address/resolve`, show a map
   centred on `location` (or `map_centre`) using OpenStreetMap tiles or a `geo:` / Apple / Google Maps hand-off (no paid
   map API), and have the shopper drag and confirm the pin. Send `location { lat, lng, source: "pin", confirmed: true }`.
   Without JavaScript, offer "Use my location" only as progressive enhancement; the no-JS fallback cannot satisfy
   `enforce`, so the form must say so. Show the iGA attribution text returned by `resolve` under the map.
3. **Submit path.** Replace `store.updateCart(cart.id, { shipping_address: addr, billing_address: addr })` for
   delivery with `POST /store/sedra/carts/{id}/delivery-address { address }`, or `{ address_id }` for a saved address
   (signed-in only; the backend re-validates it). Then set `billing_address` separately if still needed (it must not
   overwrite `shipping_address`). Show `errors[]` per field (`required`, `invalid_format`, `invalid_phone`,
   `location_confirmation_required`, `outside_country`) and `warnings[]` (`unknown_block`, `pin_far_from_block`) next
   to the inputs. In `warn` mode a 200 with `ok: false` must still prompt the shopper to complete the address.
4. **Pickup.** Keep the current pickup path (the standard cart update with the pickup point). Pickup methods are
   exempt from the check.
5. **Saved addresses.** List them with `ready_for_delivery` and `missing_for_delivery` from
   `/sedra/customer/account/addresses`. An address that is not ready opens the form pre-filled instead of being
   selectable. The "save this address" checkbox must send `block`, `flat`, `floor`, `recipient_name` and the confirmed
   `location` (today it sends `area` in place of the block and no location).
6. **Errors at place order.** `POST /store/carts/{id}/complete` can return 400 `delivery_address_incomplete` (reason
   `delivery_address_missing`, `delivery_address_incomplete` or `delivery_address_stale`). Redirect to
   `/checkout?edit=2` with a localized message.
7. **Account pages** (`account.tsx` `AddressForm`, `addressLine`): the same field split, pin and schema-driven labels.

## Prepared for Sedra Driver (not built yet)

`order.metadata.sedra_delivery.delivery` reserves:
- `status`
- `zone_id`
- `driver_id`
- `assigned_at`
- `distance_m`
- `proof`
- `cod`

Driver assignment, tracking, zones, distance pricing, proof of delivery and cash-on-delivery reconciliation will fill
these fields, using the confirmed coordinates and the location-share mechanism (a driver link is a share with
contact). Business branches carry structured, located addresses, which makes them the origin for distance pricing.

## Owner actions

1. Ask the iGA GIS Directorate for an authorized token for the Bahrain locator (BahrainLocator_Query), or for a
   published address API with commercial-use terms. Until then, the open-data block index and confirmed pins are used.
2. Keep the attribution statement visible wherever block-derived locations are shown (storefront address form, app
   map screen, developer portal).
