/**
 * Shared fixture isolation helpers for the Sedra end-to-end suites (foulad/tools/e2e/*.mjs and the MCP gateway tests).
 *
 * Several backends (different branches, different ports) share ONE local Postgres and several suites run at the same
 * time, often from concurrent agents. These helpers keep runs from interfering with each other:
 *
 *   - RUN_ID / runTag() / runEmail(): a per-run id that namespaces every entity a run creates.
 *   - withLock(): an advisory reader/writer lock (lock files under os.tmpdir(), keyed by database) for the few checks
 *     that must change a shared setting (website draft, modules, policies, the simulated vending machine...).
 *     Suites that only depend on the setting take it shared; the suite that changes it takes it exclusive.
 *   - cleanup(): a LIFO list of undo steps run in `finally` (archive own products, cancel own orders, revoke own
 *     credentials, restore settings).
 *   - createRunProduct() / ensureAvailable(): buy only products the run created (or a seeded fixture by handle, topped
 *     up relative to what is reserved), never "the first product in the list".
 *   - consistentRead(): read a value, read what it is compared with, read the value again; retry until it did not move,
 *     so global totals are compared against a stable snapshot instead of racing concurrent writers.
 *
 * Conventions and the port registry are documented in ../README.md.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import crypto from "node:crypto"

/* ------------------------------------------------------------------ run identity */
const clean = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16)
export const RUN_ID = clean(process.env.E2E_RUN_ID || process.env.RUN_ID) || crypto.randomBytes(4).toString("hex")
let seq = 0
/** Unique, run-scoped token: `${prefix}-${RUN_ID}-${n}${rand}` (lower case, safe for handles, SKUs and emails). */
export const runTag = (prefix = "e2e") => `${prefix}-${RUN_ID}-${(++seq).toString(36)}${crypto.randomBytes(2).toString("hex")}`
/** Unique test email (example.com is reserved; never a real person). */
export const runEmail = (prefix = "qa") => `${runTag(prefix)}@example.com`
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/* ------------------------------------------------------------------ advisory locks */
function dbKey() {
  // A remote deployment has its own database: runs against it coordinate with each other, not with local runs.
  try { const b = new URL(process.env.BASE_URL || "http://localhost"); if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(b.hostname)) return `remote-${b.host}` } catch {}
  const u = process.env.E2E_DATABASE_URL || process.env.DATABASE_URL
  if (u) { try { const x = new URL(u); return `${x.hostname}-${x.port || 5432}-${x.pathname.slice(1)}` } catch {} }
  return "127.0.0.1-55432-foulad_os" // the shared local development database
}
/** One namespace per database: every backend on the same database shares the same locks, whatever its port. */
export const LOCK_NAMESPACE = (process.env.E2E_LOCK_NAMESPACE || dbKey()).replace(/[^A-Za-z0-9._-]/g, "_")
export const LOCK_DIR = path.join(os.tmpdir(), "sedra-e2e-locks", LOCK_NAMESPACE)
const MAX_AGE_MS = Number(process.env.E2E_LOCK_MAX_AGE_MS || 45 * 60_000)
const DEFAULT_TIMEOUT_MS = Number(process.env.E2E_LOCK_TIMEOUT_MS || 20 * 60_000)
const SUITE = path.basename(process.argv[1] ?? "e2e")

/** Names of the shared settings the suites coordinate on. Keep this list and the README table in sync. */
export const LOCKS = {
  platformPolicy: "platform.onboarding-policy", // global onboarding / phone / delivery-address policies
  qaShopWebsite: "qa-shop.website", // website draft, publish, rollback, website address
  qaShopModules: "qa-shop.modules", // reservations module on/off
  qaShopParticipation: "qa-shop.qa-market-participation", // qa-shop joining / leaving qa-market
  qaShopOfflineMethods: "qa-shop.offline-methods", // offline payment settings
  qaShopTapAccount: "qa-shop.payment-accounts", // Tap sandbox account (gateways suite)
  qaMarketModules: "qa-market.modules", // marketplace module on/off, entitlement overrides
  noqatBilling: "noqat.payments-and-billing", // noqat payment accounts, plan and billing status
  vendingMachine: "device.QATM-001", // the simulated vending machine's stock
  addressBlock322: "address.block-322", // curated area name of block 322
  qaShopMedia: "qa-shop.media", // media library: identical bytes are deduplicated into one shared asset
}

const held = new Map() // name -> { mode, count, file }
const lockPath = (name) => path.join(LOCK_DIR, name.replace(/[^A-Za-z0-9._-]/g, "_"))
const record = () => JSON.stringify({ pid: process.pid, run: RUN_ID, suite: SUITE, host: os.hostname(), at: Date.now() })
function readRecord(file) { try { return JSON.parse(fs.readFileSync(file, "utf8")) } catch { return null } }
function alive(pid) { try { process.kill(pid, 0); return true } catch (e) { return e.code === "EPERM" } }
function isStale(rec) { return !rec || !alive(rec.pid) || Date.now() - rec.at > MAX_AGE_MS }
function removeIfStale(file) {
  const rec = readRecord(file)
  if (rec === null && fs.existsSync(file)) { try { if (Date.now() - fs.statSync(file).mtimeMs < 5000) return false } catch { return true } }
  if (isStale(rec)) { try { fs.unlinkSync(file) } catch {} return true }
  return false
}
function writerHeld(dir) { const f = path.join(dir, "writer"); return fs.existsSync(f) && !removeIfStale(f) ? readRecord(f) : null }
function liveReaders(dir) {
  const rd = path.join(dir, "readers")
  let names = []
  try { names = fs.readdirSync(rd) } catch { return [] }
  return names.map((n) => path.join(rd, n)).filter((f) => !removeIfStale(f))
}

process.on("exit", () => { for (const h of held.values()) try { fs.unlinkSync(h.file) } catch {} })
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(130))

async function acquire(name, mode, timeoutMs) {
  const dir = lockPath(name)
  fs.mkdirSync(path.join(dir, "readers"), { recursive: true })
  const deadline = Date.now() + timeoutMs
  let told = false
  const waiting = (who) => { if (!told) { told = true; console.log(`  .. waiting for ${mode} lock ${name}${who ? ` (held by ${who.suite} run ${who.run})` : ""}`) } }
  const timeout = () => { throw new Error(`timed out after ${Math.round(timeoutMs / 1000)} s waiting for ${mode} lock ${name} (lock files: ${dir})`) }
  if (mode === "exclusive") {
    const file = path.join(dir, "writer")
    for (;;) {
      try { fs.writeFileSync(file, record(), { flag: "wx" }); break } catch (e) { if (e.code !== "EEXIST") throw e }
      if (!removeIfStale(file)) { waiting(readRecord(file)); if (Date.now() > deadline) timeout(); await sleep(250) }
    }
    // Writer intent is published: new readers back off. Wait for the current readers to finish.
    for (;;) {
      const readers = liveReaders(dir)
      if (!readers.length) return file
      waiting(readRecord(readers[0]))
      if (Date.now() > deadline) { try { fs.unlinkSync(file) } catch {} timeout() }
      await sleep(250)
    }
  }
  const file = path.join(dir, "readers", `${process.pid}-${crypto.randomBytes(4).toString("hex")}`)
  for (;;) {
    const w = writerHeld(dir)
    if (!w) {
      fs.writeFileSync(file, record(), { flag: "wx" })
      if (!writerHeld(dir)) return file // created, then checked: a writer that arrives later waits for us
      fs.unlinkSync(file)
    }
    waiting(w)
    if (Date.now() > deadline) timeout()
    await sleep(250)
  }
}

/**
 * Runs fn while holding the named lock. mode "exclusive" (changes the shared setting) or "shared" (depends on it).
 * Re-entrant within a process; asking for exclusive while holding shared drops the shared hold for the duration.
 */
export async function withLock(name, fn, { mode = "exclusive", timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const h = held.get(name)
  if (h && (h.mode === "exclusive" || mode === "shared")) { h.count++; try { return await fn() } finally { h.count-- } }
  let restoreShared = null
  if (h && h.mode === "shared") { try { fs.unlinkSync(h.file) } catch {} held.delete(name); restoreShared = h }
  const file = await acquire(name, mode, timeoutMs)
  held.set(name, { mode, count: 1, file })
  try { return await fn() } finally {
    try { fs.unlinkSync(file) } catch {}
    held.delete(name)
    if (restoreShared) held.set(name, { ...restoreShared, file: await acquire(name, "shared", timeoutMs) })
  }
}
export const withShared = (name, fn, opts = {}) => withLock(name, fn, { ...opts, mode: "shared" })
/**
 * Takes a lock for the rest of the run (or until release() is called): for suites whose checks all depend on a
 * shared setting, e.g. a shared hold on the platform policy while the onboarding suite may change it.
 */
export async function holdLock(name, { mode = "shared", timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  if (held.has(name)) return () => {}
  const file = await acquire(name, mode, timeoutMs)
  held.set(name, { mode, count: 1, file })
  return () => { try { fs.unlinkSync(file) } catch {} held.delete(name) }
}
/** Holds several locks (sorted, so two runs never wait on each other in opposite order). */
export async function withLocks(specs, fn) {
  const list = [...specs].sort((a, b) => a.name.localeCompare(b.name))
  const run = (i) => (i === list.length ? fn() : withLock(list[i].name, () => run(i + 1), { mode: list[i].mode ?? "exclusive" }))
  return run(0)
}

/* ------------------------------------------------------------------ cleanup */
/** LIFO undo list. Call run() in a finally block; failures are logged, never hide the suite's own result. */
export function cleanup() {
  const steps = []
  return {
    defer(label, fn) { steps.push([label, fn]); return fn },
    async run() {
      while (steps.length) {
        const [label, fn] = steps.pop()
        try { await fn() } catch (e) { console.log(`  cleanup: ${label} failed: ${e?.message ?? e}`) }
      }
    },
  }
}

/* ------------------------------------------------------------------ HTTP */
/** Minimal JSON client with the same rate-limit patience the suites use (waits instead of loosening limits). */
export function api(base) {
  const BASE = base.replace(/\/$/, "")
  async function http(method, p, { token, pk, body, headers } = {}) {
    for (let i = 0; ; i++) {
      const r = await fetch(BASE + p, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(pk ? { "x-publishable-api-key": pk } : {}), ...(headers ?? {}) }, body: body ? JSON.stringify(body) : undefined })
      const json = await r.json().catch(() => null)
      if ((r.status === 429 || json?.error?.code === "rate_limited") && i < 8) { await sleep(Math.min(65_000, (json?.error?.details?.retry_after_ms ?? 10_000) + 500)); continue }
      return { status: r.status, json }
    }
  }
  return { base: BASE, http }
}
export async function devSignIn(client, secret, email, device = SUITE) {
  const r = await client.http("POST", "/sedra/app/auth/dev", { body: { secret, email, device_name: device } })
  if (!r.json?.access_token) throw new Error(`dev sign-in ${email}: ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`)
  return r.json.access_token
}
/**
 * Capability caller bound to one credential and business. agent: true uses the Agent API (AI credentials).
 * call(cap, input, { write }) adds a run-scoped idempotency key for writes.
 */
export function invoker(client, { token, tenant, agent = false }) {
  const prefix = agent ? "/sedra/agent/invoke/" : "/sedra/app/invoke/"
  return (cap, input = {}, { write = false, extra = {} } = {}) => client.http("POST", prefix + cap, { token, body: { tenant, input, ...(write ? { idempotency_key: runTag("idem") } : {}), ...extra } })
}

/* ------------------------------------------------------------------ products and stock */
/**
 * Creates a product owned by this run (handle `${tenant}-${runTag}`), published with stock unless told otherwise.
 * Returns { id, handle, title, variant_id }. Pass `undo` (from cleanup()) and `approver` (a human session that can
 * approve the deletion) to have it deleted at the end of the run; without an approver it is moved to draft instead.
 */
export async function createRunProduct(call, { tenant, title, price = 4.5, stock = 50, status = "published", undo, approve } = {}) {
  const tag = runTag("e2e")
  const handle = `${tenant}-${tag}`
  const r = await call("catalog.products.create", { title: `${title ?? "E2E item"} ${tag}`, handle, status, description: "Created by an automated test run; removed at the end of the run.", variants: [{ title: "Default", sku: tag.toUpperCase(), price, initial_stock: stock }] }, { write: true })
  if (!r.json?.ok) throw new Error(`create run product: ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`)
  const p = { id: r.json.data.id, handle, title: `${title ?? "E2E item"} ${tag}`, variant_id: r.json.data.variants[0].id }
  if (undo) undo.defer(`remove product ${handle}`, () => removeProducts(call, [p.id], { approve }))
  return p
}
/**
 * Deletes products (sensitive: an approval request) and approves it with `approve(approvalId)` when given; otherwise,
 * or if approval is not possible, moves them to draft so they never reach a storefront.
 */
export async function removeProducts(call, ids, { approve } = {}) {
  if (!ids.length) return
  const r = await call("catalog.products.delete", { ids }, { write: true, extra: { reason: "automated test cleanup" } })
  if (r.status === 202 && r.json?.approval_id && approve) {
    const d = await approve(r.json.approval_id)
    if (d?.json?.status === "executed") return
    console.log(`  cleanup: product deletion not executed (${d?.json?.result?.error?.message?.slice(0, 120) ?? d?.status}); moving to draft`)
  } else if (r.json?.ok && r.json.status === "success") return
  for (const id of ids) await call("catalog.products.update", { id, status: "draft" }, { write: true })
}
/** A seeded fixture product by its stable handle (never "the first product"). */
export async function productByHandle(call, handle) {
  const r = await call("catalog.products.get", { handle })
  if (!r.json?.ok) throw new Error(`fixture ${handle} missing: ${r.status} ${JSON.stringify(r.json).slice(0, 200)} (run qa-fixtures.mjs)`)
  return r.json.data
}
/**
 * Makes sure `min` units of a variant are AVAILABLE (stocked minus reserved). Reservations from other runs' open
 * orders and carts are left alone: stock is set to reserved + min + margin instead of a fixed number.
 */
export async function ensureAvailable(call, { product_id, variant_id, min = 5, margin = 20 }) {
  const lv = await call("inventory.levels.list", { product_id })
  const rows = (lv.json?.data ?? []).filter((x) => x.variant_id === variant_id)
  let row = rows.sort((a, b) => b.available_quantity - a.available_quantity)[0]
  if (!row) {
    const loc = (await call("inventory.stock_locations.list", {})).json?.data?.[0]?.id
    if (!loc) throw new Error(`no stock location for ${variant_id}`)
    row = { location_id: loc, reserved_quantity: 0, available_quantity: 0 }
  }
  if (row.available_quantity >= min) return row.available_quantity
  const target = row.reserved_quantity + min + margin
  const s = await call("inventory.levels.set", { variant_id, location_id: row.location_id, stocked_quantity: target, note: `e2e top-up (run ${RUN_ID})` }, { write: true })
  if (!s.json?.ok) throw new Error(`top up ${variant_id}: ${s.status} ${JSON.stringify(s.json).slice(0, 200)}`)
  return min + margin
}
/**
 * Releases the reservations of the run's own orders: cancels them, or, when an order cannot be canceled because money
 * was taken (captured or recorded payment), fulfils it instead. Never moves money.
 */
export async function cancelOrders(call, ids) {
  for (const id of ids.filter(Boolean)) {
    const r = await call("orders.cancel", { order_id: id, reason: "automated test cleanup" }, { write: true })
    if (r.json?.ok || /already canceled/i.test(r.json?.error?.message ?? "")) continue
    const f = await call("orders.fulfillment.create", { order_id: id }, { write: true })
    if (!f.json?.ok) console.log(`  cleanup: order ${id} neither canceled (${r.status} ${r.json?.error?.message?.slice(0, 80) ?? ""}) nor fulfilled (${f.status} ${f.json?.error?.message?.slice(0, 80) ?? ""})`)
  }
}
/** Rejects approval requests this run created and will not decide (keeps the approvals queue clean). */
export async function rejectApprovals(client, token, ids) {
  for (const id of ids.filter(Boolean)) await client.http("POST", `/sedra/app/approvals/${id}/decide`, { token, body: { decision: "reject" } })
}
/** Removes team members this run invited (by email) from a business. Needs an owner session. */
export async function removeMembers(call, emails) {
  if (!emails.length) return
  const list = (await call("team.members.list", {})).json?.data ?? []
  for (const m of list.filter((x) => emails.includes(x.email))) await call("team.members.remove", { member_id: m.member_id }, { write: true })
}
/** Shipping option a checkout may use: a stable one of the business, never one another run created and will delete. */
export function stableShippingOption(options, kind = "delivery") {
  const runCreated = (o) => /^QA pickup /.test(o.name ?? "") || /^E2E /.test(o.name ?? "")
  const isPickup = (o) => !!(o.data?.pickup || /-pickup(-|$)/.test(o.type?.code ?? ""))
  return options.filter((o) => !runCreated(o)).find((o) => (kind === "pickup") === isPickup(o))
}

/* ------------------------------------------------------------------ consistent reads */
/**
 * Global totals move while other runs write. Reads `subject`, then `other`, then `subject` again; when the subject did
 * not change in between, the pair is a consistent snapshot. Retries up to `attempts` times.
 */
export async function consistentRead(subject, other, { attempts = 6, key = (x) => JSON.stringify(x), pause = 500 } = {}) {
  let last
  for (let i = 0; i < attempts; i++) {
    const a = await subject()
    const b = await other()
    const a2 = await subject()
    last = [a, b]
    if (key(a) === key(a2)) return last
    await sleep(pause * (i + 1))
  }
  return last
}

/* ------------------------------------------------------------------ shared configuration fixtures */
/** The offline payment configuration of QA Shop (the offline-payments suite asserts exactly this). */
export const QA_OFFLINE_METHODS = {
  cash_on_delivery: { enabled: true, instructions_en: "Please have the exact amount ready.", instructions_ar: "يرجى تجهيز المبلغ" },
  cash_at_pickup: { enabled: true }, card_terminal: { enabled: true }, cash_in_store: { enabled: true },
  bank_transfer: { enabled: true, bank: { bank_name: "QA Bank", account_name: "QA Shop WLL", iban: "bh67 bmag 0000 1299 1234 56", reference_instructions_en: "Use your order number as the reference:" } },
}
/** Suites that pay offline (cash on delivery) make sure the QA configuration is in place instead of relying on run order. */
export async function ensureQaOfflineMethods(client, ownerToken, tenant = "qa-shop") {
  return withLock(LOCKS.qaShopOfflineMethods, async () => {
    const cur = await client.http("GET", `/sedra/app/businesses/${tenant}/payments/offline-methods`, { token: ownerToken })
    const on = (m) => cur.json?.methods?.find((x) => x.method === m)?.enabled
    if (cur.status === 200 && on("cash_on_delivery") && on("bank_transfer") && on("cash_at_pickup")) return
    const r = await client.http("POST", `/sedra/app/businesses/${tenant}/payments/offline-methods`, { token: ownerToken, body: { methods: QA_OFFLINE_METHODS } })
    if (r.status !== 200) throw new Error(`offline methods: ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`)
  })
}
