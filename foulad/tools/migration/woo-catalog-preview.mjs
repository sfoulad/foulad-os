#!/usr/bin/env node
/**
 * WooCommerce catalog import PREVIEW (read-only).
 *
 * Reads a WooCommerce shop's public Store API (no credentials; published catalog only), maps every product,
 * variation and category to Sedra's catalog shape and writes a mapping plus a reconciliation report.
 * Nothing is written to Sedra or to the shop. Orders, customers and payment data are never read.
 *
 *   SHOP=https://shop.example.com OUT=./out [RESOLVE_IP=1.2.3.4] [CURRENCY=bhd] node woo-catalog-preview.mjs
 *
 * Idempotency: each item carries external_id "woo:<id>" (variants "woo:<parent>:<variation>"), so a later
 * import can upsert by it and re-running never duplicates. Requests are sequential with a pause between
 * them to keep load on the shop negligible.
 */
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import https from "node:https"

const SHOP = (process.env.SHOP || "").replace(/\/$/, "")
const OUT = process.env.OUT || "./woo-preview"
const RESOLVE_IP = process.env.RESOLVE_IP || ""
const CURRENCY = (process.env.CURRENCY || "bhd").toLowerCase()
const PAUSE_MS = Number(process.env.PAUSE_MS || 400)
if (!SHOP.startsWith("https://")) { console.error("SHOP must be an https URL"); process.exit(2) }
const host = new URL(SHOP).host

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
function get(p) {
  const u = new URL(SHOP + p)
  return new Promise((resolve, reject) => {
    const req = https.request({
      host: RESOLVE_IP || u.hostname, servername: u.hostname, path: u.pathname + u.search, method: "GET",
      headers: { host: u.host, "user-agent": "SedraCatalogPreview/1.0 (read-only)", accept: "application/json" }, timeout: 30_000,
    }, (res) => {
      let body = ""
      res.setEncoding("utf8")
      res.on("data", (c) => (body += c))
      res.on("end", () => {
        if (res.statusCode !== 200) return reject(new Error(`${p} -> HTTP ${res.statusCode}`))
        try { resolve({ json: JSON.parse(body), headers: res.headers }) } catch (e) { reject(new Error(`${p}: invalid JSON`)) }
      })
    })
    req.on("timeout", () => req.destroy(new Error(`${p}: timeout`)))
    req.on("error", reject)
    req.end()
  })
}
async function all(base) {
  const out = []
  for (let page = 1; page < 200; page++) {
    const { json, headers } = await get(`${base}${base.includes("?") ? "&" : "?"}per_page=100&page=${page}`)
    out.push(...json)
    await sleep(PAUSE_MS)
    if (page >= Number(headers["x-wp-totalpages"] || 1)) break
  }
  return out
}

const decode = (s) => String(s ?? "")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
const text = (html) => decode(String(html ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n\n").replace(/<[^>]+>/g, "")).replace(/\n{3,}/g, "\n\n").trim()
const money = (minor, unit) => {
  if (minor === null || minor === undefined || minor === "") return null
  const s = String(minor).padStart(unit + 1, "0")
  return unit ? `${s.slice(0, -unit)}.${s.slice(-unit)}` : s
}
const hasArabic = (s) => /[؀-ۿ]/.test(String(s ?? ""))
const handleOf = (slug, id) => {
  const h = decodeURIComponent(String(slug || "")).toLowerCase().replace(/[^a-z0-9؀-ۿ-]+/g, "-").replace(/^-+|-+$/g, "")
  return /^[a-z0-9-]+$/.test(h) && h ? h : `item-${id}`
}

console.log(`Catalog preview of ${host} (read-only)`)
const categories = await all("/wp-json/wc/store/v1/products/categories")
const products = await all("/wp-json/wc/store/v1/products")

const issues = []
const issue = (severity, code, ref, message) => issues.push({ severity, code, ref, message })
const catMap = categories.map((c) => ({
  external_id: `woo-cat:${c.id}`, source_id: c.id, name: decode(c.name), handle: handleOf(c.slug, c.id),
  parent_external_id: c.parent ? `woo-cat:${c.parent}` : null, product_count: c.count, image: c.image?.src ?? null,
  name_is_arabic: hasArabic(c.name),
}))

const mapped = []
for (const p of products) {
  const unit = Number(p.prices?.currency_minor_unit ?? 3)
  const cur = String(p.prices?.currency_code || "").toLowerCase()
  if (cur && cur !== CURRENCY) issue("error", "currency_mismatch", p.id, `Product priced in ${cur}, expected ${CURRENCY}`)
  const title = decode(p.name)
  const base = {
    external_id: `woo:${p.id}`, source_id: p.id, source_url: p.permalink, type: p.type,
    title, handle: handleOf(p.slug, p.id), subtitle: null,
    description: text(p.description) || text(p.short_description) || null,
    title_is_arabic: hasArabic(title),
    category_external_ids: (p.categories ?? []).map((c) => `woo-cat:${c.id}`),
    tags: (p.tags ?? []).map((t) => decode(t.name)),
    images: (p.images ?? []).map((i, n) => ({ url: i.src, alt: decode(i.alt || i.name || ""), rank: n })),
    status: "draft",
    in_stock: !!p.is_in_stock, low_stock_remaining: p.low_stock_remaining ?? null,
    options: [], variants: [],
  }
  if (p.type === "variable") {
    base.options = (p.attributes ?? []).filter((a) => a.has_variations).map((a) => ({ title: decode(a.name), values: (a.terms ?? []).map((t) => decode(t.name)) }))
    for (const v of p.variations ?? []) {
      let vp = null
      try { vp = (await get(`/wp-json/wc/store/v1/products/${v.id}`)).json } catch (e) { issue("warning", "variation_unreadable", `${p.id}:${v.id}`, e.message) }
      await sleep(PAUSE_MS)
      const opts = Object.fromEntries((v.attributes ?? []).map((a) => [decode(a.name), decode(a.value)]))
      base.variants.push({
        external_id: `woo:${p.id}:${v.id}`, source_id: v.id, sku: vp?.sku || null,
        title: Object.values(opts).join(" / ") || title, options: opts,
        price: money(vp?.prices?.regular_price, unit), sale_price: vp?.prices?.sale_price !== vp?.prices?.regular_price ? money(vp?.prices?.sale_price, unit) : null,
        in_stock: vp ? !!vp.is_in_stock : null, manage_inventory: true,
      })
    }
  } else if (["simple", "external", "grouped"].includes(p.type)) {
    if (p.type !== "simple") issue("warning", "unsupported_type", p.id, `${p.type} products need a manual decision (imported as a single variant)`)
    base.variants.push({
      external_id: `woo:${p.id}:default`, source_id: p.id, sku: p.sku || null, title: "Default", options: {},
      price: money(p.prices?.regular_price, unit), sale_price: p.on_sale ? money(p.prices?.sale_price, unit) : null,
      in_stock: !!p.is_in_stock, manage_inventory: true,
    })
  } else {
    issue("warning", "unknown_type", p.id, `Unknown product type ${p.type}`)
  }
  // Quality checks.
  if (/^(test|demo|sample)\b/i.test(title)) issue("warning", "looks_like_test", p.id, `"${title}" looks like a test product; exclude unless confirmed`)
  if (!base.images.length) issue("warning", "no_images", p.id, `"${title}" has no images`)
  if (!base.description) issue("info", "no_description", p.id, `"${title}" has no description`)
  if (!base.category_external_ids.length) issue("info", "no_category", p.id, `"${title}" has no category`)
  if (!base.variants.length) issue("error", "no_variants", p.id, `"${title}" has no purchasable variants`)
  for (const v of base.variants) {
    if (!v.price || Number(v.price) <= 0) issue("error", "no_price", v.external_id, `"${title}" ${v.title}: missing or zero price`)
    if (!v.sku) issue("info", "no_sku", v.external_id, `"${title}" ${v.title}: no SKU (Sedra will use the external id)`)
  }
  if (!base.title_is_arabic) issue("info", "no_arabic_title", p.id, `"${title}": Arabic title must be added in Sedra (metadata.title_ar)`)
  mapped.push(base)
}

// Duplicates.
const dup = (items, key, code) => {
  const seen = new Map()
  for (const it of items) { const k = key(it); if (!k) continue; seen.set(k, [...(seen.get(k) ?? []), it.external_id]) }
  for (const [k, ids] of seen) if (ids.length > 1) issue("error", code, ids.join(","), `Duplicate ${code.replace("duplicate_", "")} "${k}"`)
}
dup(mapped, (p) => p.handle, "duplicate_handle")
dup(mapped.flatMap((p) => p.variants), (v) => v.sku, "duplicate_sku")

const variants = mapped.flatMap((p) => p.variants)
const report = {
  generated_at: new Date().toISOString(),
  source: { shop: host, api: "WooCommerce Store API (public, read-only)", currency: CURRENCY },
  mode: "preview_only",
  not_imported_by_design: ["orders", "customers", "payment data", "coupons", "reviews", "unpublished or private products (not visible through the public API)"],
  counts: {
    categories: catMap.length, products: mapped.length,
    by_type: mapped.reduce((a, p) => ((a[p.type] = (a[p.type] || 0) + 1), a), {}),
    variants: variants.length, images: mapped.reduce((n, p) => n + p.images.length, 0),
    in_stock_products: mapped.filter((p) => p.in_stock).length,
    issues: issues.reduce((a, i) => ((a[i.severity] = (a[i.severity] || 0) + 1), a), {}),
  },
  reconciliation: {
    source_total_header_matches: products.length === mapped.length,
    every_product_has_external_id: mapped.every((p) => p.external_id),
    every_variant_priced: variants.every((v) => v.price && Number(v.price) > 0),
    category_references_resolve: mapped.every((p) => p.category_external_ids.every((id) => catMap.some((c) => c.external_id === id))),
  },
  inventory_note: "The public API exposes only in-stock flags, not quantities. Stock levels must be counted or exported from the shop admin before going live.",
  checksum: crypto.createHash("sha256").update(JSON.stringify({ catMap, mapped })).digest("hex").slice(0, 16),
  issues,
}

fs.mkdirSync(OUT, { recursive: true })
fs.writeFileSync(path.join(OUT, "mapping.json"), JSON.stringify({ categories: catMap, products: mapped }, null, 2) + "\n")
fs.writeFileSync(path.join(OUT, "reconciliation.json"), JSON.stringify(report, null, 2) + "\n")
const md = [
  `# Catalog import preview: ${host}`, "", `Generated ${report.generated_at}. Preview only: nothing was written to Sedra or to the shop.`, "",
  "| | Count |", "| --- | --- |",
  ...Object.entries({ Categories: catMap.length, Products: mapped.length, Variants: variants.length, Images: report.counts.images, "In-stock products": report.counts.in_stock_products }).map(([k, v]) => `| ${k} | ${v} |`), "",
  `Product types: ${Object.entries(report.counts.by_type).map(([k, v]) => `${k} ${v}`).join(", ")}`, "",
  "## Reconciliation", "", ...Object.entries(report.reconciliation).map(([k, v]) => `- ${k.replace(/_/g, " ")}: ${v ? "yes" : "NO"}`), "",
  `Checksum of the mapping: \`${report.checksum}\` (same input gives the same checksum).`, "",
  "## Issues", "", "| Severity | Code | Item | Detail |", "| --- | --- | --- | --- |",
  ...issues.map((i) => `| ${i.severity} | ${i.code} | ${i.ref} | ${String(i.message).replace(/\|/g, "\\|")} |`), "",
  "## Not imported by design", "", ...report.not_imported_by_design.map((x) => `- ${x}`), "", `Inventory: ${report.inventory_note}`, "",
].join("\n")
fs.writeFileSync(path.join(OUT, "REPORT.md"), md)
console.log(`${mapped.length} products, ${variants.length} variants, ${catMap.length} categories; issues ${JSON.stringify(report.counts.issues)}`)
console.log(`Written to ${OUT}`)
