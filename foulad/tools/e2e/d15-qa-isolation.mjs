#!/usr/bin/env node
/**
 * D15 QA-mode isolation check (SEDRA_CUSTOMER_AUTH_V2=qa), and the owner's private QA storefront link.
 *
 * check (default):
 *   1. qa-shop: creates ONE cart with one in-stock item (store API, qa-shop's own publishable key) and reads
 *      /store/foulad/carts/:id/checkout-policy. Expects sign_in_required=true and customer_auth_v2=true.
 *   2. Real businesses: PUBLIC reads only (GET /store/foulad/tenant with each storefront's publishable key from
 *      apps/storefront/wrangler.jsonc). Never creates a cart on a real business. Expects guest_checkout=true and
 *      sign_in_required=false, exactly as with the switch off.
 * mint: POST /sedra/app/qa/storefront-link for qa-shop as a QA identity and prints the link to STDOUT only (a bearer
 *   link: never write it to a file, a log or a repository).
 *
 *   BASE_URL=https://api.sedra.one SECRETS=<seed secrets json> node tools/e2e/d15-qa-isolation.mjs
 *   BASE_URL=... QA_AUTH_SECRET_FILE=... QA_EMAIL=... node tools/e2e/d15-qa-isolation.mjs mint [ttl_minutes]
 *
 * Writes only to qa-shop (one cart). Prints no tokens, keys or customer data in check mode.
 */
import fs from "node:fs"

const BASE = (process.env.BASE_URL || "https://api.sedra.one").replace(/\/$/, "")
const MODE = process.argv[2] || "check"
const QA = "qa-shop"

async function http(method, path, { token, pk, body, headers } = {}) {
  const r = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(pk ? { "x-publishable-api-key": pk } : {}), ...(headers ?? {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: r.status, json: await r.json().catch(() => ({})) }
}

if (MODE === "mint") {
  const secret = process.env.QA_AUTH_SECRET_FILE ? fs.readFileSync(process.env.QA_AUTH_SECRET_FILE, "utf8").trim() : process.env.DEV_AUTH_SECRET
  const email = process.env.QA_EMAIL
  if (!secret || !email) { console.error("Set QA_AUTH_SECRET_FILE (or DEV_AUTH_SECRET) and QA_EMAIL"); process.exit(2) }
  const ttl = Math.min(1440, Math.max(1, Number(process.argv[3] || 1440)))
  const s = await http("POST", "/sedra/app/auth/dev", { body: { secret, email, device_name: "d15-qa-link" } })
  if (!s.json.access_token) { console.error(`QA sign-in failed (${s.status})`); process.exit(1) }
  const r = await http("POST", "/sedra/app/qa/storefront-link", { token: s.json.access_token, body: { business: QA, ttl_minutes: ttl } })
  const d = r.json.data ?? r.json
  const url = d.url ?? d.link ?? d.storefront_url
  if (r.status !== 200 || !url) { console.error(`mint failed (${r.status}) ${JSON.stringify(r.json.error ?? {}).slice(0, 200)}`); process.exit(1) }
  console.log(url)
  console.error(`expires_at ${d.expires_at ?? "?"}`)
  process.exit(0)
}

let failed = 0
const check = (name, ok, detail) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` ${JSON.stringify(detail)}` : ""}`); if (!ok) failed++ }

// 1. qa-shop cart policy
const S = JSON.parse(fs.readFileSync(process.env.SECRETS || new URL("../../apps/backend/.seed-secrets.json", import.meta.url).pathname, "utf8"))
const qa = S.tenants?.[QA]
if (!qa?.publishable_key) { console.error(`${QA} publishable key missing from SECRETS`); process.exit(2) }
let region = qa.region_id
if (!region) region = (await http("GET", "/store/regions", { pk: qa.publishable_key })).json.regions?.[0]?.id
const prods = (await http("GET", `/store/products?region_id=${region}&limit=50&fields=id,variants.id,variants.inventory_quantity,variants.manage_inventory`, { pk: qa.publishable_key })).json.products ?? []
const variant = prods.flatMap((p) => p.variants ?? []).find((v) => v.manage_inventory === false || (v.inventory_quantity ?? 0) > 0)
check(`${QA}: an in-stock variant exists`, !!variant)
if (variant) {
  const cart = (await http("POST", "/store/carts", { pk: qa.publishable_key, body: { region_id: region } })).json.cart
  check(`${QA}: cart created`, !!cart?.id)
  if (cart?.id) {
    const li = await http("POST", `/store/carts/${cart.id}/line-items`, { pk: qa.publishable_key, body: { variant_id: variant.id, quantity: 1 } })
    check(`${QA}: item added`, li.status === 200, li.status === 200 ? null : { status: li.status })
    const p = await http("GET", `/store/foulad/carts/${cart.id}/checkout-policy`, { pk: qa.publishable_key })
    const c = p.json.checkout ?? {}
    check(`${QA}: cart requires sign-in (D15 applies)`, c.sign_in_required === true, { status: p.status, sign_in_required: c.sign_in_required })
    check(`${QA}: customer_auth_v2 is true`, c.customer_auth_v2 === true, { customer_auth_v2: c.customer_auth_v2 })
  }
}

// 2. Real businesses: public reads only
const raw = fs.readFileSync(new URL("../../apps/storefront/wrangler.jsonc", import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "")
const envs = Object.entries(JSON.parse(raw).env).filter(([, v]) => v.vars?.PUBLISHABLE_KEY)
for (const [name, v] of envs) {
  const t = await http("GET", "/store/foulad/tenant", { pk: v.vars.PUBLISHABLE_KEY })
  const ten = t.json.tenant ?? t.json
  const c = ten.checkout ?? {}
  check(`${name} (${ten.handle}): unchanged, guest checkout and no sign-in required`, t.status === 200 && c.guest_checkout === true && c.sign_in_required === false, { guest_checkout: c.guest_checkout, sign_in_required: c.sign_in_required })
}

console.log(failed ? `${failed} check(s) FAILED` : "QA isolation PASS")
process.exit(failed ? 1 : 0)
