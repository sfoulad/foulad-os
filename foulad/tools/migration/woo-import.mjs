#!/usr/bin/env node
/**
 * Imports a catalog preview (mapping.json from woo-catalog-preview.mjs) into a Sedra business through the
 * governed Agent capabilities (validated, tenant-scoped, audited). Idempotent: categories and products are
 * matched by deterministic handles, and every write carries an idempotency key, so re-running never
 * duplicates. Only the catalog is imported: never orders, customers or payment data.
 *
 *   BASE_URL=... DEV_AUTH_SECRET=... SUPERADMIN_EMAIL=... TENANT=<handle> MAPPING=.../mapping.json \
 *   IMAGES=.../images-map.json EXCLUDE=9269,9218 OUT=.../import-report.json node woo-import.mjs [--dry-run]
 */
import fs from "node:fs"

const BASE = (process.env.BASE_URL || "http://localhost:9000").replace(/\/$/, "")
const T = process.env.TENANT
const M = JSON.parse(fs.readFileSync(process.env.MAPPING, "utf8"))
const IMAGES = process.env.IMAGES ? JSON.parse(fs.readFileSync(process.env.IMAGES, "utf8")) : {}
const EXCLUDE = new Set((process.env.EXCLUDE || "").split(",").filter(Boolean).map(Number))
const DRY = process.argv.includes("--dry-run")
if (!T) { console.error("TENANT required"); process.exit(2) }

async function http(method, path, { token, body } = {}) {
  for (let i = 0; i < 8; i++) {
    const r = await fetch(BASE + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
    const json = await r.json().catch(() => null)
    if (json?.error?.code === "rate_limited") { await new Promise((res) => setTimeout(res, 10_000)); continue }
    return { status: r.status, json }
  }
  throw new Error(`${path} rate limited`)
}
const tok = (await http("POST", "/sedra/app/auth/dev", { body: { secret: process.env.DEV_AUTH_SECRET, email: process.env.SUPERADMIN_EMAIL, device_name: "catalog-import" } })).json?.access_token
if (!tok) throw new Error("sign-in failed")
const inv = async (cap, input, key) => {
  const r = await http("POST", `/sedra/app/invoke/${cap}`, { token: tok, body: { tenant: T, input, ...(key ? { idempotency_key: key } : {}) } })
  if (r.status !== 200) throw new Error(`${cap}: ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`)
  return r.json.data
}

const report = { tenant: T, started_at: new Date().toISOString(), dry_run: DRY, categories: { created: 0, existing: 0 }, products: { created: 0, existing: 0, excluded: [] }, items: [] }

// Categories (business-scoped; matched by handle).
const existingCats = await inv("catalog.categories.list", {})
const catId = {}
for (const c of M.categories) {
  const handle = `${T}-${c.handle}`.slice(0, 120)
  const found = existingCats.find((x) => x.handle === handle || x.name === c.name)
  if (found) { catId[c.external_id] = found.id; report.categories.existing++; continue }
  if (!M.products.some((p) => !EXCLUDE.has(p.source_id) && p.category_external_ids.includes(c.external_id))) continue
  if (DRY) { catId[c.external_id] = `(new ${handle})`; report.categories.created++; continue }
  catId[c.external_id] = (await inv("catalog.categories.create", { name: c.name, handle }, `woo-import:${T}:${c.external_id}`)).id
  report.categories.created++
}

const existing = new Map(((await inv("catalog.products.search", { limit: 100 })).products ?? []).map((p) => [p.handle, p]))
for (const p of M.products) {
  if (EXCLUDE.has(p.source_id)) { report.products.excluded.push({ external_id: p.external_id, title: p.title }); continue }
  const handle = `${T}-${p.handle}`.slice(0, 120)
  const imgs = p.images.map((i) => IMAGES[i.url]).filter(Boolean)
  const item = { external_id: p.external_id, source_url: p.source_url, title: p.title, handle, images: imgs.length, price: p.variants[0]?.price, in_stock_at_source: p.in_stock }
  if (existing.has(handle)) { report.products.existing++; report.items.push({ ...item, status: "existing", id: existing.get(handle).id }); continue }
  if (imgs.length < p.images.length) throw new Error(`${p.external_id}: ${p.images.length - imgs.length} image(s) not copied yet`)
  const input = {
    title: p.title, handle, description: p.description ?? undefined, status: "published",
    thumbnail: imgs[0], images: imgs, external_id: p.external_id,
    category_ids: p.category_external_ids.map((id) => catId[id]).filter(Boolean),
    // Stock levels are not public; quantities start at 0 and are set after a count (no overselling).
    variants: p.variants.map((v) => ({ title: v.title, ...(v.sku ? { sku: v.sku } : {}), price: Number(v.price), initial_stock: 0 })),
  }
  if (DRY) { report.products.created++; report.items.push({ ...item, status: "would_create" }); continue }
  const r = await inv("catalog.products.create", input, `woo-import:${T}:${p.external_id}`)
  report.products.created++
  report.items.push({ ...item, status: "created", id: r.id })
}

// Reconciliation: every included source product has exactly one Sedra product.
const after = DRY ? existing : new Map(((await inv("catalog.products.search", { limit: 100 })).products ?? []).map((p) => [p.handle, p]))
const included = M.products.filter((p) => !EXCLUDE.has(p.source_id))
report.reconciliation = {
  source_products: M.products.length, excluded: report.products.excluded.length, expected_in_sedra: included.length,
  found_in_sedra: DRY ? report.products.existing : included.filter((p) => after.has(`${T}-${p.handle}`.slice(0, 120))).length,
  prices_match: DRY ? null : included.every((p) => {
    const s = after.get(`${T}-${p.handle}`.slice(0, 120))
    const amt = s?.variants?.[0]?.prices?.find?.((x) => x.currency_code === "bhd")?.amount
    return amt !== undefined && Math.abs(Number(amt) - Number(p.variants[0].price)) < 0.0005
  }),
}
report.finished_at = new Date().toISOString()
if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(report, null, 2) + "\n")
console.log(JSON.stringify({ categories: report.categories, products: { created: report.products.created, existing: report.products.existing, excluded: report.products.excluded.length }, reconciliation: report.reconciliation }))
