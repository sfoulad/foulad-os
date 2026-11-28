#!/usr/bin/env node
/**
 * Creates the "qa-shop" test fixture through the admin API (for environments where the seed script cannot
 * run, such as production) and records its keys in the secrets file used by the suites. Idempotent: existing
 * parts are reused; credentials are issued only when missing from the secrets file. Never touches other
 * businesses except granting the QA API clients the same demo access the seed gives them.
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
await issue("finance", { name: "QA finance assistant (refund proposals)", kind: "ai_assistant", preset: "custom", scopes: [...READ, "payments:sensitive"], tenants: [{ tenant: H, role: "manager" }, { tenant: "midad-store", role: "manager" }], expires_in_days: 365 })

// 5. The real merchant must never appear in test secrets.
if (S.tenants?.["foulad-store"]) { delete S.tenants["foulad-store"]; save() }
if (S.devices?.["FATM-001"]) { delete S.devices["FATM-001"]; save() }
console.log("qa-shop fixture ready")
