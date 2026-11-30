/**
 * Route table: every customer-authenticated route is gated for PHONE sessions (owner rule 2026-11-30: SMS ownership
 * alone never exposes a previous owner's data). Walks the route files, so a new customer route that is not gated
 * fails here.
 * - /sedra|foulad/customer/*: each handler is called with a phone session on an account older than the session, for
 *   an item created before it; it must answer 403 step_up_required (or be an unauthenticated sign-in route).
 * - /store/*: each customer-authenticated store route must be in PHONE_GATED (api/middlewares.ts), or be listed below
 *   as not returning account data; the middleware itself is exercised once per gate kind.
 */
import fs from "fs"
import path from "path"
import jwt from "jsonwebtoken"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

jest.mock("../scope", () => ({ TenantScope: {} }))
import { AGENT_GOVERNANCE_MODULE } from "../../../modules/agent-governance"
import { PHONE_GATED } from "../../../api/middlewares"
import { phoneSessionGuard } from "../step-up"

const API = path.join(__dirname, "../../../api")
const SECRET = "s".repeat(32)
const now = () => Math.floor(Date.now() / 1000)
const OLD = new Date(Date.now() - 864e5)

function container() {
  const pis = [
    { id: "pi_phone", provider: "sedra_phone", entity_id: "fb-1", auth_identity_id: "ai_phone", customer_id: "cus_1", user_metadata: {}, created_at: new Date() },
    { id: "pi_code", provider: "sedra_email", entity_id: "me@example.com", auth_identity_id: "ai_code", customer_id: "cus_1", user_metadata: {}, created_at: OLD },
  ]
  return {
    resolve: (k: string) => ({
      [Modules.CUSTOMER]: { listCustomers: async () => [{ id: "cus_1", email: "me@example.com", has_account: true, created_at: OLD }], listCustomerAddresses: async () => [] },
      [ContainerRegistrationKeys.PG_CONNECTION]: { raw: async (sql: string, a: any[]) => {
        if (/sedra_item_created/.test(sql)) return { rows: [{ created_at: OLD }] }
        if (/from auth_identity/.test(sql)) return { rows: pis.filter((p) => p.customer_id === a[0]) }
        return { rows: [] }
      } },
      [ContainerRegistrationKeys.CONFIG_MODULE]: { projectConfig: { http: { jwtSecret: SECRET } } },
      [AGENT_GOVERNANCE_MODULE]: { createAuditLogs: async () => ({}) },
      [Modules.AUTH]: { listProviderIdentities: async () => [] },
      logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
    } as any)[k],
  }
}
const phoneToken = `Bearer ${jwt.sign({ actor_id: "cus_1", actor_type: "customer", auth_identity_id: "ai_phone", sedra_amr: "phone", auth_time: now() - 30, sf_since: now() - 30 }, SECRET)}`

function routeFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? routeFiles(path.join(dir, d.name)) : d.name === "route.ts" ? [path.join(dir, d.name)] : []))
}
const toPath = (file: string) => "/" + path.relative(API, path.dirname(file)).split(path.sep).map((s) => s.replace(/^\[(.+)\]$/, ":$1")).join("/")
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"]

/** Unauthenticated sign-in routes (no customer session, no account data) and the handoff (carries the window). */
const CUSTOMER_NOT_GATED: Record<string, string> = {
  "/foulad/customer/auth/providers": "public list of sign-in methods",
  "/foulad/customer/auth/:provider/start": "redirect to a provider (no session)",
  "/foulad/customer/auth/:provider/callback": "provider callback (no session)",
  "/foulad/customer/auth/id-token": "sign-in (no session)",
  "/foulad/customer/auth/complete": "sign-in completion (no session)",
  "/foulad/customer/auth/email/start": "sign-in code (no session)",
  "/foulad/customer/auth/email/verify": "sign-in (no session)",
  "/foulad/customer/auth/handoff": "moves this session to another store with the same window (sf_since)",
}
/** Bodies that pass validation for routes whose gate runs inside the handler (links). */
const BODY: Record<string, any> = {
  "POST /foulad/customer/account/link/start": { provider: "google", binding_hash: "a".repeat(64) },
  "POST /foulad/customer/account/link/complete": { code: "sdr_lnk_" + "c".repeat(30), binding: "b".repeat(64) },
  "POST /foulad/customer/account/link/email/verify": { email: "x@gmail.com", code: "123456" },
  "POST /foulad/customer/account/sign-in-methods": { provider: "google", id_token: "eyJ" + "x".repeat(40) },
  "POST /foulad/customer/account/profile": { first_name: "Mallory" },
}

describe("customer routes: every authenticated handler is gated for a phone session", () => {
  const files = routeFiles(path.join(API, "foulad/customer"))
  it("finds the customer routes", () => expect(files.length).toBeGreaterThan(20))
  for (const file of files) {
    const p = toPath(file)
    const mod = require(file)
    for (const m of METHODS.filter((m) => typeof mod[m] === "function")) {
      it(`${m} ${p}`, async () => {
        if (CUSTOMER_NOT_GATED[p]) return
        let seq = Math.floor(Math.random() * 1e6)
        const req: any = { scope: container(), body: BODY[`${m} ${p}`] ?? {}, headers: { authorization: phoneToken, "x-forwarded-for": `10.6.${++seq % 250}.${seq % 250}` }, path: `${p}?${seq}`, params: { id: "item_old", provider: "google" }, query: {}, socket: {}, auth_context: { actor_type: "customer", actor_id: "cus_1", auth_identity_id: "ai_phone" } }
        const res: any = { statusCode: 200, setHeader() {}, status(n: number) { this.statusCode = n; return this }, json(b: any) { this.body = b; return this }, redirect() {} }
        await mod[m](req, res)
        expect([`${m} ${p}`, res.statusCode, res.body?.error?.details?.reason]).toEqual([`${m} ${p}`, 403, "step_up_required"])
      })
    }
  }
  it("every /sedra/customer route is an alias of a /foulad/customer route", () => {
    for (const f of routeFiles(path.join(API, "sedra/customer"))) expect(fs.readFileSync(f, "utf8")).toMatch(/export \* from "[./]+foulad\/customer\//)
  })
})

/** Store routes that never return or change customer account data (catalog, availability, carts, sign-in handoff). */
const STORE_NOT_GATED = new Set(["POST booking/bookings" /* creates a NEW reservation in this session */, "auth/handoff", "auth/handoff/exchange", "booking/availability", "booking/locations", "booking/services", "booking/staff", "carts/:id/checkout-policy", "carts/:id/delivery-address", "categories", "delivery-options", "payment-providers", "site", "tenant", "verification"])
const matches = (matcher: string, p: string) => new RegExp("^" + matcher.replace(/\*/g, ".*").replace(/:[a-z_]+/g, "[^/]+") + "$").test(p)
const gated = (p: string, m: string) => PHONE_GATED.some(([matcher, methods]) => methods.includes(m) && matches(matcher, p))

describe("store routes: every customer-data route is in PHONE_GATED", () => {
  for (const prefix of ["store/sedra", "store/foulad"]) {
    for (const file of routeFiles(path.join(API, prefix))) {
      const p = toPath(file)
      const rel = p.replace(`/${prefix}/`, "")
      const src = fs.readFileSync(file, "utf8")
      const target = /export \* from "([^"]+)"/.exec(src)
      const mod = target ? require(path.resolve(path.dirname(file), target[1])) : require(file)
      for (const m of METHODS.filter((m) => typeof mod[m] === "function")) {
        it(`${m} ${p}`, () => {
          if (STORE_NOT_GATED.has(rel) || STORE_NOT_GATED.has(`${m} ${rel}`)) return
          expect([`${m} ${p}`, gated(p, m)]).toEqual([`${m} ${p}`, true])
        })
      }
    }
  }
  it("stock store customer routes are gated", () => {
    for (const [p, m] of [["/store/orders", "GET"], ["/store/orders/order_1", "GET"], ["/store/customers/me", "GET"], ["/store/customers/me", "POST"], ["/store/customers/me/addresses", "GET"], ["/store/customers/me/addresses/addr_1", "POST"], ["/store/customers/me/addresses/addr_1", "DELETE"]]) {
      expect([p, m, gated(p, m)]).toEqual([p, m, true])
    }
  })
})

describe("the store middleware", () => {
  const run = async (gate: any, ac: any, params: any = {}, body: any = {}) => {
    const req: any = { scope: container(), headers: { authorization: phoneToken }, auth_context: ac, params, body }
    const res: any = { statusCode: 200, status(n: number) { this.statusCode = n; return this }, json(b: any) { this.body = b; return this } }
    const next = jest.fn()
    await phoneSessionGuard(gate)(req, res, next)
    return { res, next }
  }
  const phone = { actor_type: "customer", actor_id: "cus_1", auth_identity_id: "ai_phone" }
  it("refuses a phone session on history, items created before the session, and strong-only actions", async () => {
    for (const gate of ["history", "strong", { table: "order", param: "id" }]) {
      const { res, next } = await run(gate, phone, { id: "order_old" })
      expect([JSON.stringify(gate), res.statusCode, res.body.error.details.reason, next.mock.calls.length]).toEqual([JSON.stringify(gate), 403, "step_up_required", 0])
    }
  })
  it("lets a non-customer request and a strong session's history through", async () => {
    expect((await run("history", undefined)).next).toHaveBeenCalled()
    const strong = { actor_type: "customer", actor_id: "cus_1", auth_identity_id: "ai_code" }
    const req: any = { scope: container(), headers: { authorization: `Bearer ${jwt.sign({ actor_id: "cus_1", actor_type: "customer", auth_identity_id: "ai_code", sedra_amr: "email_code", auth_time: now() }, SECRET)}` }, auth_context: strong, params: {} }
    const next = jest.fn()
    await phoneSessionGuard("history")(req, { status: () => ({ json: () => {} }) } as any, next)
    expect(next).toHaveBeenCalled()
  })
})
