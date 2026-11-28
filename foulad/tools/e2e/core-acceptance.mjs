#!/usr/bin/env node
/**
 * Sedra Core acceptance: business roles and sales channels, domain classification, entitlement catalog and plan
 * classification, user-facing error metadata, central customers, profile/identity/sessions, finance domains.
 * Uses designated QA businesses only (qa-shop, noqat, foulad-market); never foulad-store.
 *   BASE_URL=... SECRETS=... DEV_AUTH_SECRET=... SUPERADMIN_EMAIL=... node core-acceptance.mjs
 */
import fs from "node:fs"
import crypto from "node:crypto"

const BASE = (process.env.BASE_URL || "http://localhost:9000").replace(/\/$/, "")
const S = JSON.parse(fs.readFileSync(process.env.SECRETS || "../../apps/backend/.seed-secrets.json", "utf8"))
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(BASE)
if (Object.keys(S.tenants ?? {}).includes("foulad-store")) { console.error("Refusing: foulad-store is a real merchant and must never be used by test suites. Use qa-shop."); process.exit(2) }
if (!LOCAL && process.env.ALLOW_DEMO_MUTATIONS !== "1") { console.error(`Refusing to run write tests against ${BASE}. Set ALLOW_DEMO_MUTATIONS=1 to confirm QA data only.`); process.exit(2) }
const DEV = process.env.DEV_AUTH_SECRET
const SUPER = process.env.SUPERADMIN_EMAIL || "superadmin@foulad-os.test"
const QA = "qa-shop", MKT = "foulad-market", NOQAT = "noqat"
let failed = 0, total = 0
const rid = () => crypto.randomBytes(6).toString("hex")
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export async function http(method, path, { token, pk, body, headers } = {}) {
  for (let i = 0; i < 10; i++) {
    const res = await fetch(BASE + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(pk ? { "x-publishable-api-key": pk } : {}), ...(headers ?? {}) }, body: body ? JSON.stringify(body) : undefined })
    let json = null
    try { json = await res.json() } catch {}
    if (json?.error?.code === "rate_limited") { await sleep(10_000); continue }
    return { status: res.status, json }
  }
  throw new Error(`${path}: rate limited`)
}
async function check(name, fn) {
  total++
  try { await fn(); console.log(`ok   ${name}`) } catch (e) { failed++; console.log(`FAIL ${name}: ${e?.message ?? e}`) }
}
const assert = (c, m) => { if (!c) throw new Error(m) }
export const signIn = async (email, device = "core-acceptance") => {
  const r = await http("POST", "/sedra/app/auth/dev", { body: { secret: DEV, email, device_name: device } })
  assert(r.status === 200 && r.json?.access_token, `sign-in ${email}: ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`)
  return r.json
}

const admin = (await signIn(SUPER)).access_token

/* ---------------------------------------------------------------- business roles and channels */
await check("sales channels: own website active, Sedra Marketplace is participation (not operator mode)", async () => {
  const r = await http("GET", `/sedra/app/businesses/${QA}/sales-channels`, { token: admin })
  assert(r.status === 200, `status ${r.status}`)
  const ch = Object.fromEntries(r.json.sales_channels.map((c) => [c.id, c]))
  assert(ch.website?.active === true && ch.website.kind === "own_storefront", "website channel")
  assert(ch.marketplace?.kind === "marketplace_participation" && typeof ch.marketplace.approval_status === "string", "marketplace channel kind/approval_status")
  assert(ch.marketplace.marketplace?.is_sedra_marketplace === true, "Sedra Marketplace designated")
  assert(r.json.marketplace_operator?.enabled === false, "qa-shop is not an operator")
  assert(r.json.business_roles?.independent_merchant === true && r.json.business_roles.marketplace_operator === false, "roles")
  for (const c of r.json.sales_channels) assert(["available", "preview", "planned"].includes(c.status) && typeof c.active === "boolean" && c.name_ar, `channel ${c.id} shape`)
})
await check("operator mode reported separately for a marketplace", async () => {
  const r = await http("GET", `/sedra/app/businesses/${MKT}/sales-channels`, { token: admin })
  assert(r.status === 200 && r.json.marketplace_operator.enabled === true && typeof r.json.marketplace_operator.accepting_vendors === "boolean", JSON.stringify(r.json.marketplace_operator))
  assert(r.json.business_roles.marketplace_operator === true, "operator role")
})
await check("experience carries business_roles and marketplace_operator (additive)", async () => {
  const r = await http("GET", `/sedra/app/businesses/${QA}/experience`, { token: admin })
  assert(r.status === 200 && Array.isArray(r.json.screens) && r.json.business_roles && r.json.marketplace_operator, "fields")
})
await check("admin marketplace participations directory", async () => {
  const r = await http("GET", "/sedra/app/admin/marketplace/participations?limit=5", { token: admin })
  assert(r.status === 200 && Array.isArray(r.json.participations) && r.json.sedra_marketplace?.handle, `status ${r.status}`)
})

/* ---------------------------------------------------------------- domains */
await check("development hostnames are classified, never alerts", async () => {
  const r = await http("GET", "/sedra/app/admin/domains?refresh=1", { token: admin })
  assert(r.status === 200 && r.json.summary, `status ${r.status}`)
  for (const d of r.json.domains) {
    assert(d.state && d.environment && typeof d.alert === "boolean" && d.message?.en, `row ${d.host}`)
    if (/\.demo\.|\.test$|\.localhost$|foulad-os$/.test(d.host)) assert(d.environment === "development" && d.alert === false && d.stale === true, `${d.host} should be ignored`)
  }
  const hidden = await http("GET", "/sedra/app/admin/domains?include_ignored=0", { token: admin })
  assert(hidden.json.domains.every((d) => d.environment === "production" || d.environment === "preview"), "include_ignored=0")
})
if (LOCAL) await check("removing development hostnames is audited and keeps real ones", async () => {
  const r = await http("POST", `/sedra/app/admin/tenants/${QA}`, { token: admin, body: { remove_development_hosts: true } })
  assert(r.status === 200 && Array.isArray(r.json.removed_hosts), `status ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`)
  assert(r.json.tenant.domains.every((h) => !/\.demo\./.test(h)), "dev hosts removed")
})
await check("tenant directory carries industry and logo_url", async () => {
  const r = await http("GET", "/sedra/app/admin/tenants?limit=5", { token: admin })
  assert(r.status === 200 && r.json.tenants.every((t) => "industry" in t && "logo_url" in t && "marketplace_operator" in t), "fields")
  const d = await http("GET", `/sedra/app/admin/tenants/${QA}`, { token: admin })
  assert(d.status === 200 && "logo_url" in d.json.tenant && d.json.tenant.roles, "detail fields")
})

/* ---------------------------------------------------------------- plans, entitlements, metadata */
await check("entitlement catalog: names, kinds, value types", async () => {
  const r = await http("GET", "/sedra/app/admin/entitlements/catalog", { token: admin })
  assert(r.status === 200 && r.json.entitlements.length >= 10, `status ${r.status}`)
  for (const d of r.json.entitlements) assert(["module", "feature", "limit"].includes(d.kind) && d.name.en && d.name.ar && d.value_type && d.enforcement, `def ${d.key}`)
  assert(r.json.entitlements.some((d) => d.key === "features.custom_domains" && d.name.en === "Custom website domains"), "custom domains label")
})
await check("plans carry classification; non-commercial plans are never offerable", async () => {
  const r = await http("GET", "/sedra/app/admin/plans", { token: admin })
  assert(r.status === 200, `status ${r.status}`)
  for (const p of r.json.plans) {
    assert(p.classification && p.display_name && typeof p.offerable === "boolean", `plan ${p.code}`)
    if (p.classification !== "commercial") assert(p.offerable === false, `${p.code} must not be offerable`)
  }
  const bad = await http("POST", "/sedra/app/admin/plans", { token: admin, body: { code: `qa-x-${rid()}`, name: "x", entitlements: { modules: {}, features: { not_a_feature: true }, limits: {} } } })
  assert(bad.status === 400 && bad.json.error.details.unknown_keys?.length === 1, `unknown key rejected: ${bad.status}`)
})
await check("business entitlements are explained (included / custom allowance / not included / not implemented)", async () => {
  const r = await http("GET", `/sedra/app/businesses/${NOQAT}/entitlements`, { token: admin })
  assert(r.status === 200 && Array.isArray(r.json.definitions), `status ${r.status}`)
  const states = new Set(r.json.definitions.map((d) => d.state))
  assert(states.has("not_implemented"), "planned modules shown as not implemented")
  assert(r.json.definitions.every((d) => d.name?.en && d.source), "names and sources")
})
await check("module catalog carries category, availability and dependencies", async () => {
  const r = await http("GET", "/sedra/app/modules", { token: admin })
  assert(r.status === 200 && r.json.modules.every((m) => m.category && m.availability && Array.isArray(m.depends_on)), "module metadata")
})
await check("errors carry a stable code plus user_message {en, ar} and no internals", async () => {
  const r = await http("GET", "/sedra/app/businesses/does-not-exist/experience", { token: admin })
  assert(r.status === 403 && r.json.error.code === "tenant_forbidden" && r.json.error.user_message?.ar, JSON.stringify(r.json))
  assert(!/stack|select |postgres/i.test(JSON.stringify(r.json)), "no internals")
})

/* ---------------------------------------------------------------- profile, identities, sessions */
const qaEmail = () => `qa-user-${rid()}@sedra-qa.test`
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
const A = await signIn(qaEmail(), "iPhone QA A")
const A2 = await signIn((await http("GET", "/sedra/app/me/profile", { token: A.access_token })).json.profile.email, "iPad QA A2")
await check("profile: read and partial update (full name, display name, phone, notification preferences)", async () => {
  const u = await http("PATCH", "/sedra/app/me/profile", { token: A.access_token, body: { full_name: "Qa Person Test", display_name: "QA", phone: "+973 3300 0000", preferences: { notifications: { orders: false } } } })
  assert(u.status === 200, `status ${u.status} ${JSON.stringify(u.json).slice(0, 200)}`)
  const p = u.json.profile
  assert(p.first_name === "Qa" && p.last_name === "Person Test" && p.full_name === "Qa Person Test" && p.display_name === "QA" && p.phone_verified === false, "fields")
  assert(p.preferences.notifications.orders === false && p.preferences.notifications.approvals === true, "preferences")
  const bad = await http("PATCH", "/sedra/app/me/profile", { token: A.access_token, body: { preferences: { notifications: { nope: true } } } })
  assert(bad.status === 400, `unknown category ${bad.status}`)
})
await check("avatar: upload validated by content, replace, remove", async () => {
  const up = await http("POST", "/sedra/app/me/avatar", { token: A.access_token, body: { image_base64: PNG, content_type: "image/png" } })
  assert(up.status === 200 && up.json.avatar_url && up.json.content_type === "image/png", `upload ${up.status} ${JSON.stringify(up.json).slice(0, 200)}`)
  const fake = await http("POST", "/sedra/app/me/avatar", { token: A.access_token, body: { image_base64: Buffer.from("<svg onload=alert(1)></svg>").toString("base64") } })
  assert(fake.status === 400 && fake.json.error.details.reason === "unsupported_type", `non-image refused ${fake.status}`)
  const mismatch = await http("POST", "/sedra/app/me/avatar", { token: A.access_token, body: { image_base64: PNG, content_type: "image/jpeg" } })
  assert(mismatch.status === 400 && mismatch.json.error.details.reason === "type_mismatch", "type mismatch")
  const prof = await http("GET", "/sedra/app/me/profile", { token: A.access_token })
  assert(prof.json.profile.avatar_url === up.json.avatar_url, "avatar on profile")
  const del = await http("DELETE", "/sedra/app/me/avatar", { token: A.access_token })
  assert(del.status === 200 && del.json.avatar_url === null, "removed")
})
await check("identities: link a proven identity, refuse one owned by another user, never unlink the last", async () => {
  const B = await signIn(qaEmail(), "QA B")
  const bEmail = (await http("GET", "/sedra/app/me/profile", { token: B.access_token })).json.profile.email
  const taken = await http("POST", "/sedra/app/me/identities/dev/link", { token: A.access_token, body: { secret: DEV, email: bEmail } })
  assert(taken.status === 409 && taken.json.error.details.reason === "identity_in_use", `in use ${taken.status} ${JSON.stringify(taken.json).slice(0, 200)}`)
  const extra = qaEmail()
  const ok = await http("POST", "/sedra/app/me/identities/dev/link", { token: A.access_token, body: { secret: DEV, email: extra } })
  assert(ok.status === 200 && ok.json.identity.provider === "dev" && ok.json.already_linked === false, `link ${ok.status}`)
  const again = await signIn(extra, "via linked identity")
  const idA = (await http("GET", "/sedra/app/me/profile", { token: A.access_token })).json.profile.user_id
  const idAgain = (await http("GET", "/sedra/app/me/profile", { token: again.access_token })).json.profile.user_id
  assert(idA && idA === idAgain, "linked identity signs in to the same account")
  const forged = await http("POST", "/sedra/app/me/identities/dev/link", { token: A.access_token, body: { secret: "x".repeat(38), email: qaEmail() } })
  assert(forged.status === 401, `unproven identity refused ${forged.status}`)
  const list = await http("GET", "/sedra/app/me/identities", { token: A.access_token })
  assert(list.status === 200 && list.json.identities.length === 2 && list.json.can_unlink === true, "two identities")
  const un = await http("DELETE", `/sedra/app/me/identities/${ok.json.identity.id}`, { token: A.access_token })
  assert(un.status === 200 && un.json.remaining === 1, `unlink ${un.status}`)
  const last = await http("DELETE", "/sedra/app/me/identities/dev", { token: A.access_token })
  assert(last.status === 409 && last.json.error.details.reason === "last_sign_in_method", `last ${last.status}`)
  await http("POST", "/sedra/app/me/delete-request", { token: B.access_token, body: { confirm: "DELETE" } })
})
await check("sessions: list without secrets, revoke one (its refresh fails), revoke all keeps current", async () => {
  const s = await http("GET", "/sedra/app/me/sessions", { token: A.access_token })
  assert(s.status === 200 && s.json.sessions.length >= 2 && s.json.sessions.some((x) => x.is_current), `list ${s.status}`)
  assert(!/refresh|hash|fos_rt_/.test(JSON.stringify(s.json)), "no token material")
  const other = s.json.sessions.find((x) => !x.is_current && x.device_name === "iPad QA A2")
  assert(other, "second session listed")
  const one = await http("GET", `/sedra/app/me/sessions/${other.id}`, { token: A.access_token })
  assert(one.status === 200 && one.json.session.id === other.id, "detail")
  const rv = await http("DELETE", `/sedra/app/me/sessions/${other.id}`, { token: A.access_token })
  assert(rv.status === 200 && rv.json.revoked === true, "revoke")
  const refresh = await http("POST", "/sedra/app/auth/refresh", { body: { refresh_token: A2.refresh_token } })
  assert(refresh.status === 401, `revoked session cannot refresh (${refresh.status})`)
  const access = await http("GET", "/sedra/app/me/profile", { token: A2.access_token })
  assert(access.status === 401, `revoked access token refused (${access.status})`)
  const C2 = await signIn((await http("GET", "/sedra/app/me/profile", { token: A.access_token })).json.profile.email, "QA A3")
  const all = await http("POST", "/sedra/app/me/sessions/revoke-all", { token: A.access_token, body: {} })
  assert(all.status === 200 && all.json.revoked >= 1 && all.json.kept_current === true, "revoke all")
  assert((await http("GET", "/sedra/app/me/profile", { token: C2.access_token })).status === 401, "other device signed out")
  assert((await http("GET", "/sedra/app/me/profile", { token: A.access_token })).status === 200, "current kept")
})
await check("sessions are private: another user's session id is not found", async () => {
  const B = await signIn(qaEmail(), "QA B2")
  const mine = (await http("GET", "/sedra/app/me/sessions", { token: A.access_token })).json.sessions[0]
  const r = await http("DELETE", `/sedra/app/me/sessions/${mine.id}`, { token: B.access_token })
  assert(r.status === 404, `cross-user revoke ${r.status}`)
  await http("POST", "/sedra/app/me/delete-request", { token: B.access_token, body: { confirm: "DELETE" } })
})
await check("data export and account deletion (confirmation, sole owner refused, sign-in afterwards is a new account)", async () => {
  const ex = await http("GET", "/sedra/app/me/data-export", { token: A.access_token })
  assert(ex.status === 200 && ex.json.profile && Array.isArray(ex.json.identities) && !/subject|refresh_hash/.test(JSON.stringify(ex.json)), "export")
  const noConfirm = await http("POST", "/sedra/app/me/delete-request", { token: A.access_token, body: { confirm: "yes" } })
  assert(noConfirm.status === 400, "confirmation required")
  const owner = await http("POST", "/sedra/app/me/delete-request", { token: admin, body: { confirm: "DELETE" } })
  assert(owner.status === 409 && ["platform_admin", "sole_owner"].includes(owner.json.error.details.reason), "admin refused")
  const email = (await http("GET", "/sedra/app/me/profile", { token: A.access_token })).json.profile.email
  const del = await http("POST", "/sedra/app/me/delete-request", { token: A.access_token, body: { confirm: "DELETE" } })
  assert(del.status === 200 && del.json.deleted === true, `delete ${del.status} ${JSON.stringify(del.json).slice(0, 200)}`)
  assert((await http("GET", "/sedra/app/me/profile", { token: A.access_token })).status === 401, "signed out")
  const fresh = await signIn(email, "after delete")
  const p = (await http("GET", "/sedra/app/me/profile", { token: fresh.access_token })).json.profile
  assert(p.full_name === null && p.user_id !== del.json.user_id, "new empty account")
  await http("POST", "/sedra/app/me/delete-request", { token: fresh.access_token, body: { confirm: "DELETE" } })
})

/* ---------------------------------------------------------------- central customers */
const PK = (h) => S.tenants[h].publishable_key
async function registerCustomer(email, password = `Qa-${rid()}-pass`) {
  const reg = await http("POST", "/auth/customer/emailpass/register", { body: { email, password } })
  assert(reg.status === 200 && reg.json?.token, `register ${reg.status}`)
  const c = await http("POST", "/store/customers", { token: reg.json.token, pk: PK(QA), body: { email, first_name: "Qa", last_name: "Shopper" } })
  assert(c.status === 200, `create customer ${c.status} ${JSON.stringify(c.json).slice(0, 200)}`)
  const login = await http("POST", "/auth/customer/emailpass", { body: { email, password } })
  return { token: login.json.token, id: c.json.customer.id, email, password }
}
const shopper = await registerCustomer(`qa-shopper-${rid()}@sedra-qa.test`)
await check("one customer, several businesses: register once, link to two stores", async () => {
  for (const h of [QA, NOQAT]) {
    const r = await http("POST", "/store/sedra/customers/link", { token: shopper.token, pk: PK(h) })
    assert(r.status === 200 && r.json.linked === true, `link ${h} ${r.status}`)
  }
  const acct = await http("GET", "/store/sedra/account", { token: shopper.token, pk: PK(QA) })
  assert(acct.status === 200 && acct.json.businesses.length === 2 && acct.json.customer.id === shopper.id, `account ${acct.status} ${JSON.stringify(acct.json).slice(0, 200)}`)
  assert(!("notes" in acct.json.businesses[0]), "no merchant data to the customer")
})
await check("platform directory: unique customers vs business relationships, detail with counts only", async () => {
  const r = await http("GET", `/sedra/app/admin/customers?q=${encodeURIComponent(shopper.email)}`, { token: admin })
  assert(r.status === 200 && r.json.count === 1 && r.json.customers[0].businesses_count === 2, `directory ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`)
  assert(r.json.totals.unique_registered_customers >= 1 && r.json.totals.business_relationships >= 2, "totals")
  const d = await http("GET", `/sedra/app/admin/customers/${shopper.id}`, { token: admin })
  assert(d.status === 200 && d.json.businesses_count === 2 && d.json.customer.sign_in_methods.length >= 1, `detail ${d.status}`)
  assert(!JSON.stringify(d.json).includes("notes") || d.json.businesses.every((b) => !("notes" in b)), "no notes")
  const t = await http("GET", `/sedra/app/admin/tenants/${QA}/customers?q=${encodeURIComponent(shopper.email)}`, { token: admin })
  assert(t.status === 200 && t.json.customers[0]?.id === shopper.id && Array.isArray(t.json.customers[0].total_spent), `tenant customers ${t.status}`)
})
await check("merchant isolation: notes stay with one business; unrelated businesses get 404", async () => {
  const w = await http("PATCH", `/sedra/app/businesses/${QA}/customers/${shopper.id}`, { token: admin, body: { notes: "QA-only note", marketing_consent: true, communication_preferences: { email: true } } })
  assert(w.status === 200 && w.json.relationship.notes === "QA-only note" && w.json.relationship.marketing_consent === true, `write ${w.status} ${JSON.stringify(w.json).slice(0, 200)}`)
  const other = await http("GET", `/sedra/app/businesses/${NOQAT}/customers/${shopper.id}`, { token: admin })
  assert(other.status === 200 && other.json.relationship.notes === null && other.json.relationship.marketing_consent === false, "noqat does not see qa-shop's note")
  const unrelated = await http("GET", `/sedra/app/businesses/midad-store/customers/${shopper.id}`, { token: admin })
  assert(unrelated.status === 404, `unrelated ${unrelated.status}`)
  const list = await http("GET", `/sedra/app/businesses/midad-store/customers?q=${encodeURIComponent(shopper.email)}`, { token: admin })
  assert(list.status === 200 && list.json.count === 0, "not in another business's directory")
  const member = await signIn(qaEmail(), "QA outsider")
  const deny = await http("GET", `/sedra/app/businesses/${QA}/customers`, { token: member.access_token })
  assert(deny.status === 403, `non-member ${deny.status}`)
  const denyAdmin = await http("GET", "/sedra/app/admin/customers", { token: member.access_token })
  assert(denyAdmin.status === 403, `non-admin directory ${denyAdmin.status}`)
  await http("POST", "/sedra/app/me/delete-request", { token: member.access_token, body: { confirm: "DELETE" } })
})
await check("cross-domain sign-in: host-bound, PKCE-checked, single-use handoff", async () => {
  const verifier = crypto.randomBytes(32).toString("base64url")
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url")
  const host = LOCAL ? "localhost" : "midad.sedra.one"
  const bad = await http("POST", "/store/sedra/auth/handoff", { token: shopper.token, pk: PK(QA), body: { host: "evil.example.com", code_challenge: challenge } })
  assert(bad.status === 400 && bad.json.error.details.reason === "unknown_host", `unknown host ${bad.status}`)
  const st = await http("POST", "/store/sedra/auth/handoff", { token: shopper.token, pk: PK(QA), body: { host, code_challenge: challenge } })
  assert(st.status === 200 && st.json.code?.startsWith("sdr_ho_"), `start ${st.status} ${JSON.stringify(st.json).slice(0, 200)}`)
  const target = LOCAL ? QA : "midad-store"
  const wrong = await http("POST", "/store/sedra/auth/handoff/exchange", { pk: PK(target), body: { code: st.json.code, code_verifier: "x".repeat(43), host } })
  assert(wrong.status === 401, `wrong verifier ${wrong.status}`)
  const st2 = await http("POST", "/store/sedra/auth/handoff", { token: shopper.token, pk: PK(QA), body: { host, code_challenge: challenge } })
  const ok = await http("POST", "/store/sedra/auth/handoff/exchange", { pk: PK(target), body: { code: st2.json.code, code_verifier: verifier, host } })
  assert(ok.status === 200 && ok.json.token && ok.json.customer_id === shopper.id, `exchange ${ok.status} ${JSON.stringify(ok.json).slice(0, 200)}`)
  const me = await http("GET", "/store/sedra/account", { token: ok.json.token, pk: PK(target) })
  assert(me.status === 200 && me.json.customer.id === shopper.id, "token works on the destination store")
  const replay = await http("POST", "/store/sedra/auth/handoff/exchange", { pk: PK(target), body: { code: st2.json.code, code_verifier: verifier, host } })
  assert(replay.status === 401, `replay ${replay.status}`)
})
await check("customer data export and erasure (orders kept, sign-in removed)", async () => {
  const ex = await http("GET", "/store/sedra/account/data-export", { token: shopper.token, pk: PK(QA) })
  assert(ex.status === 200 && Array.isArray(ex.json.orders) && Array.isArray(ex.json.consents), `export ${ex.status}`)
  const del = await http("POST", "/store/sedra/account/delete-request", { token: shopper.token, pk: PK(QA), body: { confirm: "DELETE" } })
  assert(del.status === 200 && del.json.deleted === true && del.json.kept.includes("orders"), `erase ${del.status} ${JSON.stringify(del.json).slice(0, 200)}`)
  const login = await http("POST", "/auth/customer/emailpass", { body: { email: shopper.email, password: shopper.password } })
  assert(login.status === 401, `sign-in after erase ${login.status}`)
  const d = await http("GET", `/sedra/app/admin/customers/${shopper.id}`, { token: admin })
  assert(d.status === 200 && d.json.customer.account_status === "erased" && d.json.customer.email === null, "erased in directory")
})

await check("customer migration: dry-run report, idempotent link backfill, nothing merged", async () => {
  const dry = await http("POST", "/sedra/app/admin/customers/reconcile", { token: admin, body: {} })
  assert(dry.status === 200 && dry.json.dry_run === true && dry.json.merged === 0 && typeof dry.json.ambiguous_guest_records === "number", `dry ${dry.status}`)
  if (LOCAL) {
    await http("POST", "/sedra/app/admin/customers/reconcile", { token: admin, body: { dry_run: false } })
    const again = await http("POST", "/sedra/app/admin/customers/reconcile", { token: admin, body: {} })
    assert(again.json.relationships_to_link === 0, "idempotent")
  }
})

export const results = { failed, total }
if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(`${total - failed}/${total} passed`)
  process.exit(failed ? 1 : 0)
}
