#!/usr/bin/env node
/**
 * Creates the "qa-shop" and "qa-market" test fixtures through the admin API (for environments where the seed script cannot
 * run, such as production) and records its keys in the secrets file used by the suites. Idempotent: existing
 * parts are reused; credentials are issued only when missing from the secrets file. Never writes to real
 * businesses (Foulad Store, Midad Store, the Sedra Marketplace). Marks the demo businesses as test businesses.
 *
 *   BASE_URL=... SECRETS=... DEV_AUTH_SECRET=... SUPERADMIN_EMAIL=... node qa-fixtures.mjs
 */
import fs from "node:fs"

const BASE = (process.env.BASE_URL || "http://localhost:9000").replace(/\/$/, "")
const FILE = process.env.SECRETS || "../../apps/backend/.seed-secrets.json"
const S = JSON.parse(fs.readFileSync(FILE, "utf8"))
const SUPER = process.env.SUPERADMIN_EMAIL || "superadmin@foulad-os.test"
const H = "qa-shop"
const save = () => fs.writeFileSync(FILE, JSON.stringify(S, null, 2) + "\n", { mode: 0o600 })

async function http(method, path, { token, body } = {}) {
  for (let i = 0; i < 6; i++) {
    const r = await fetch(BASE + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
    const json = await r.json().catch(() => null)
    if (json?.error?.code === "rate_limited") { await new Promise((res) => setTimeout(res, 10_000)); continue }
    return { status: r.status, json }
  }
  throw new Error(`${path} rate limited`)
}
const must = (r, what) => { if (r.status !== 200) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`); return r.json }
const tok = must(await http("POST", "/sedra/app/auth/dev", { body: { secret: process.env.DEV_AUTH_SECRET, email: SUPER, device_name: "qa-fixtures" } }), "sign-in").access_token
const inv = (cap, input, key) => http("POST", `/sedra/app/invoke/${cap}`, { token: tok, body: { tenant: H, input, ...(key ? { idempotency_key: key } : {}) } })

// 1. Business
const list = must(await http("GET", `/sedra/app/admin/tenants?q=${H}`, { token: tok }), "tenants")
let t = (list.tenants ?? list.data ?? []).find((x) => x.handle === H)
if (!t) {
  const r = must(await http("POST", "/sedra/app/admin/tenants", { token: tok, body: { handle: H, name: "QA Shop (automated tests)", mode: "single", default_locale: "en" } }), "create tenant")
  t = r.tenant
  S.tenants = { ...(S.tenants ?? {}), [H]: { tenant_id: t.id, publishable_key: r.publishable_key, region_id: S.tenants?.["midad-store"]?.region_id ?? null } }
  save()
  console.log("created qa-shop")
}
if (!S.tenants?.[H]?.publishable_key) throw new Error("qa-shop exists but its publishable key is not in the secrets file; add it manually")

// 2. Catalog (same items as the seed's fixture)
const CATS = [["power", "Power & Charging", "الطاقة والشحن"], ["audio", "Audio", "الصوتيات"], ["home", "Smart Home", "المنزل الذكي"]]
const PRODUCTS = [
  ["gan-charger-65w", "GaN Charger 65W", "power", 12.5, 40], ["power-bank-20k", "Power Bank 20,000 mAh", "power", 15.75, 25],
  ["usb-c-cable-2m", "USB-C Cable 2 m", "power", 3.25, 120], ["wireless-earbuds", "Wireless Earbuds", "audio", 22.0, 3],
  ["smart-plug", "Smart Plug (UK)", "home", 6.5, 60], ["mini-speaker", "Mini Bluetooth Speaker", "audio", 9.95, 15],
]
const existingCats = must(await inv("catalog.categories.list", {}), "categories").data
const catIds = {}
for (const [key, name, name_ar] of CATS) {
  const found = (existingCats.categories ?? existingCats).find?.((c) => c.name === name)
  catIds[key] = found?.id ?? must(await inv("catalog.categories.create", { name, name_ar, handle: `${H}-${key}` }, `qa-fixture:cat:${key}`), `category ${key}`).data.id
}
const have = new Set((must(await inv("catalog.products.search", { limit: 100 }), "search").data.products ?? []).map((p) => p.handle))
for (const [h, title, cat, price, stock] of PRODUCTS) {
  if (have.has(`${H}-${h}`)) continue
  must(await inv("catalog.products.create", { title, handle: `${H}-${h}`, status: "published", category_ids: [catIds[cat]], description: "Test fixture product.", variants: [{ title: "Default", sku: `QA--${h.toUpperCase()}`, price, initial_stock: stock }] }, `qa-fixture:product:${h}`), `product ${h}`)
}

// 3. Simulated vending machine
if (!S.devices?.["QATM-001"]) {
  const r = must(await http("POST", "/sedra/app/admin/devices", { token: tok, body: { tenant: H, code: "QATM-001", name: "QA vending machine (test)", city: "Manama" } }), "device")
  S.devices = { ...(S.devices ?? {}), "QATM-001": r.token }
  save()
}

// 3b. Brand, promotion and machine stock the platform suite relies on.
must(await inv("storefront.content.update", { theme_tokens: { primary: "#0B1F3A", accent: "#C9A227", background: "#F6F7F9", surface: "#FFFFFF", text: "#0E1726", muted: "#5B6676" } }, `qa-fixture:theme:${Date.now()}`), "theme")
const promo = await inv("promotions.create", { code: "WELCOME10", type: "percentage", value: 10, activate: true }, "qa-fixture:promo:WELCOME10")
if (promo.status !== 200 && promo.json?.error?.code !== "conflict") must(promo, "promotion")
{
  const prods = must(await inv("catalog.products.search", { limit: 100 }), "search").data.products ?? []
  const counts = []
  for (const h of ["gan-charger-65w", "usb-c-cable-2m", "smart-plug"]) {
    const p = prods.find((x) => x.handle === `${H}-${h}`)
    const full = p && must(await inv("catalog.products.get", { id: p.id }), "product").data
    if (full?.variants?.[0]?.id) counts.push({ variant_id: full.variants[0].id, quantity: 8 })
  }
  const nonce = Math.random().toString(36).slice(2) + Date.now()
  const r = await fetch(`${BASE}/sedra/devices/reconcile`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${S.devices["QATM-001"]}`, "x-device-timestamp": String(Date.now()), "x-device-nonce": nonce }, body: JSON.stringify({ counts }) })
  if (r.status !== 200) throw new Error(`machine stock ${r.status} ${await r.text()}`)
}

// 4. AI credentials used by the suites
const issue = async (key, body) => {
  if (S.api_clients?.[key]?.grants === "qa-shop") return
  const r = must(await http("POST", "/sedra/app/admin/api-clients", { token: tok, body }), `api client ${key}`)
  S.api_clients = { ...(S.api_clients ?? {}), [key]: { id: r.api_client.id, name: r.api_client.name, token: r.token, grants: "qa-shop" } }
  save()
}
await issue("operator", { name: "QA operator (QA Shop + Noqat)", kind: "ai_assistant", preset: "operator", tenants: [{ tenant: H, role: "manager" }, { tenant: "noqat", role: "viewer" }], expires_in_days: 365 })
const READ = ["platform:read", "catalog:read", "inventory:read", "orders:read", "customers:read", "promotions:read", "reports:read", "storefront:read", "operations:read", "bookings:read"]
// The finance assistant may propose refunds, so it is granted on test businesses only (never Midad Store).
if (S.api_clients?.finance && S.api_clients.finance.grants !== "qa-only") {
  await http("POST", `/sedra/app/admin/api-clients/${S.api_clients.finance.id}/revoke`, { token: tok })
  delete S.api_clients.finance
  save()
}
if (!S.api_clients?.finance) {
  const r = must(await http("POST", "/sedra/app/admin/api-clients", { token: tok, body: { name: "QA finance assistant (refund proposals)", kind: "ai_assistant", preset: "custom", scopes: [...READ, "payments:sensitive"], tenants: [{ tenant: H, role: "manager" }, { tenant: "arab-backup", role: "manager" }], expires_in_days: 365 } }), "api client finance")
  S.api_clients.finance = { id: r.api_client.id, name: r.api_client.name, token: r.token, grants: "qa-only" }
  save()
}

// 4b. QA marketplace with two vendors (the suites never write to the Sedra Marketplace).
{
  const MH = "qa-market"
  const found = (must(await http("GET", `/sedra/app/admin/tenants?q=${MH}`, { token: tok }), "tenants").tenants ?? []).find((x) => x.handle === MH)
  if (!found) {
    const r = must(await http("POST", "/sedra/app/admin/tenants", { token: tok, body: { handle: MH, name: "QA Marketplace (automated tests)", mode: "marketplace", default_locale: "en", test_business: true } }), "create qa-market")
    S.tenants = { ...(S.tenants ?? {}), [MH]: { tenant_id: r.tenant.id, publishable_key: r.publishable_key, region_id: S.tenants?.[H]?.region_id ?? null } }
    save()
    console.log("created qa-market")
  }
  if (!S.tenants?.[MH]?.publishable_key) throw new Error("qa-market exists but its publishable key is not in the secrets file; add it manually")
  for (const m of ["commerce.physical", "marketplace"]) must(await http("POST", `/sedra/app/businesses/${MH}/modules/${m}`, { token: tok, body: { enabled: true } }), `module ${m}`)
  const VENDORS = [
    ["qa-vendor-a", "QA Vendor A", "owner@qa-vendor-a.example.com", 12, [["vendor-a-mug", "QA Mug", 18.5], ["vendor-a-tote", "QA Tote Bag", 24.0]]],
    ["qa-vendor-b", "QA Vendor B", "owner@qa-vendor-b.example.com", 8, [["vendor-b-coffee", "QA Coffee 250 g", 4.75], ["vendor-b-dates", "QA Dates Box", 3.9]]],
  ]
  S.vendors = S.vendors ?? {}
  for (const [vh, name, email, rate, products] of VENDORS) {
    const owner = must(await http("POST", "/sedra/app/auth/dev", { body: { secret: process.env.DEV_AUTH_SECRET, email, device_name: "qa-fixtures" } }), `sign-in ${vh}`)
    const me = must(await http("GET", "/sedra/app/me", { token: owner.access_token }), "me")
    let seat = me.businesses.find((b) => b.handle === MH && b.vendor)
    if (!seat) {
      const a = await http("POST", "/sedra/app/applications", { token: owner.access_token, body: { kind: "marketplace_vendor", marketplace: MH, business_name: name, category: "Test" } })
      const appId = a.json?.application?.id ?? me.application?.id
      if (!appId) throw new Error(`application ${vh}: ${a.status} ${JSON.stringify(a.json).slice(0, 200)}`)
      must(await http("POST", `/sedra/app/admin/applications/${appId}/decide`, { token: tok, body: { decision: "approve", handle: vh, commission_rate: rate } }), `approve ${vh}`)
      seat = must(await http("GET", "/sedra/app/me", { token: owner.access_token }), "me").businesses.find((b) => b.handle === MH && b.vendor)
    }
    S.vendors[vh] = { vendor_id: seat.vendor.id, owner_email: email }
    save()
    const vinv = (cap, input, key) => http("POST", `/sedra/app/invoke/${cap}`, { token: owner.access_token, body: { tenant: MH, input, ...(key ? { idempotency_key: key } : {}) } })
    const mine = new Set((must(await vinv("catalog.products.search", { limit: 100 }), "vendor search").data.products ?? []).map((p) => p.handle))
    for (const [ph, title, price] of products) {
      if (mine.has(`${MH}-${ph}`)) continue
      must(await vinv("catalog.products.create", { title, handle: `${MH}-${ph}`, status: "published", description: "Test fixture product.", variants: [{ title: "Default", sku: `QAM-${ph.toUpperCase()}`, price, initial_stock: 50 }] }, `qa-fixture:${vh}:${ph}`), `product ${ph}`)
    }
  }
}

// 4c. Demo and leftover test businesses are flagged as test businesses (hidden from public and from reports).
for (const h of ["noqat", "arab-backup", ...(process.env.EXTRA_TEST_BUSINESSES ?? "").split(",").filter(Boolean)]) {
  const r = await http("POST", `/sedra/app/admin/tenants/${h}`, { token: tok, body: { test_business: true } })
  if (r.status !== 200) console.log(`could not flag ${h}: ${r.status}`)
}

// 5. The real merchant must never appear in test secrets.
if (S.tenants?.["foulad-store"]) { delete S.tenants["foulad-store"]; save() }
if (S.devices?.["FATM-001"]) { delete S.devices["FATM-001"]; save() }
console.log("qa-shop and qa-market fixtures ready")
