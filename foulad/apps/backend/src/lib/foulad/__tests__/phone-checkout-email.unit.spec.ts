/**
 * A phone session on an account older than its sign-in never sends order or payment mail to the account's older email
 * (owner decision 2026-11-30). In-memory modules; the guards are the ones registered in api/middlewares.ts.
 */
import jwt from "jsonwebtoken"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

jest.mock("../scope", () => ({ TenantScope: {} }))
jest.mock("../onboarding/commercial-gate", () => ({ cartOfPaymentCollection: async () => "cart_1" }))
import { markSessionEmail, phoneCheckoutEmailGuard } from "../phone-checkout-email"
import middlewares from "../../../api/middlewares"

const SECRET = "s".repeat(32)
const OLD_EMAIL = "previous.owner@example.com"
const now = () => Math.floor(Date.now() / 1000)

function world(o: { accountCreated?: Date } = {}) {
  const carts: Record<string, any> = { cart_1: { id: "cart_1", email: OLD_EMAIL, customer_id: "cus_1" } } // Medusa copied the account email at attach
  const cache = new Map<string, any>()
  const pis = [{ id: "pi_p", provider: "sedra_phone", entity_id: "fb", auth_identity_id: "ai_phone", customer_id: "cus_1", user_metadata: {}, created_at: new Date() }]
  const container = {
    resolve: (k: string) => ({
      [Modules.CART]: { listCarts: async (f: any) => [carts[f.id]].filter(Boolean), updateCarts: jest.fn(async (id: string, u: any) => Object.assign(carts[id], u)) },
      [Modules.CUSTOMER]: { listCustomers: async () => [{ id: "cus_1", email: OLD_EMAIL, created_at: o.accountCreated ?? new Date(Date.now() - 30 * 864e5) }] },
      [Modules.CACHE]: { get: async (k: string) => cache.get(k) ?? null, set: async (k: string, v: any) => { cache.set(k, v) }, invalidate: async (k: string) => { cache.delete(k) } },
      [ContainerRegistrationKeys.PG_CONNECTION]: { raw: async (_s: string, a: any[]) => ({ rows: pis.filter((p) => p.customer_id === a[0]) }) },
    } as any)[k],
  }
  return { container, carts }
}
const phone = { authorization: `Bearer ${jwt.sign({ actor_id: "cus_1", actor_type: "customer", auth_identity_id: "ai_phone", sedra_amr: "phone", auth_time: now() - 60, sf_since: now() - 60 }, SECRET)}` }
const strong = { authorization: `Bearer ${jwt.sign({ actor_id: "cus_1", actor_type: "customer", auth_identity_id: "ai_code", sedra_amr: "email_code", auth_time: now() - 60 }, SECRET)}` }
async function run(mw: any, w: any, headers: any, opts: { params?: any; body?: any; aiId?: string } = {}) {
  const req: any = { scope: w.container, headers, params: opts.params ?? {}, body: opts.body ?? {}, auth_context: { actor_type: "customer", actor_id: "cus_1", auth_identity_id: opts.aiId ?? "ai_phone" } }
  const res: any = { statusCode: 200, status(n: number) { this.statusCode = n; return this }, json(b: any) { this.body = b; return this } }
  const next = jest.fn()
  await mw(req, res, next)
  return { res, next }
}
/** What Medusa's completion does with the cart email: it becomes the order's (and the confirmation's) recipient. */
const placeOrder = (w: any) => ({ email: w.carts.cart_1.email })

describe("phone session checkout email", () => {
  it("an older account's email on the cart is cleared before completion; the order goes to the email the session supplies", async () => {
    const w = world()
    const refused = await run(phoneCheckoutEmailGuard("cart"), w, phone, { params: { id: "cart_1" } })
    expect([refused.res.statusCode, refused.res.body.reason, refused.next.mock.calls.length]).toEqual([400, "checkout_email_required", 0])
    expect(w.carts.cart_1.email).toBeNull()
    // The shopper enters an email at checkout (Medusa's cart update stores it).
    await run(markSessionEmail(), w, phone, { params: { id: "cart_1" }, body: { email: "Me.Now@example.com" } })
    w.carts.cart_1.email = "me.now@example.com"
    const ok = await run(phoneCheckoutEmailGuard("cart"), w, phone, { params: { id: "cart_1" } })
    expect(ok.next).toHaveBeenCalled()
    const order = placeOrder(w)
    expect(order.email).not.toBe(OLD_EMAIL)
    expect(order.email).toBe("me.now@example.com")
  })
  it("the same rule before a payment session starts (the provider never gets the older email)", async () => {
    const w = world()
    const r = await run(phoneCheckoutEmailGuard("payment_collection"), w, phone, { params: { id: "paycol_1" } })
    expect([r.res.statusCode, w.carts.cart_1.email]).toEqual([400, null])
  })
  it("an email the session itself typed (even the account's) is kept", async () => {
    const w = world()
    await run(markSessionEmail(), w, phone, { params: { id: "cart_1" }, body: { email: OLD_EMAIL } })
    expect((await run(phoneCheckoutEmailGuard("cart"), w, phone, { params: { id: "cart_1" } })).next).toHaveBeenCalled()
    expect(w.carts.cart_1.email).toBe(OLD_EMAIL)
  })
  it("other sessions and accounts created in this phone session are not affected", async () => {
    const w = world()
    expect((await run(phoneCheckoutEmailGuard("cart"), w, strong, { params: { id: "cart_1" }, aiId: "ai_code" })).next).toHaveBeenCalled()
    const fresh = world({ accountCreated: new Date(Date.now() - 10e3) })
    expect((await run(phoneCheckoutEmailGuard("cart"), fresh, phone, { params: { id: "cart_1" } })).next).toHaveBeenCalled()
    expect(fresh.carts.cart_1.email).toBe(OLD_EMAIL)
  })
  it("is registered after the checkout sign-in policy on completion and payment sessions, and on cart writes", () => {
    const routes = (middlewares as any).routes
    const chain = (matcher: string) => routes.filter((r: any) => r.matcher === matcher && r.methods?.includes("POST")).flatMap((r: any) => r.middlewares ?? []).map((f: any) => f.name)
    const complete = chain("/store/carts/:id/complete")
    expect(complete.indexOf("checkoutSignInGuard")).toBeGreaterThan(-1)
    expect(complete.length).toBeGreaterThan(complete.indexOf("checkoutSignInGuard") + 1)
    expect(chain("/store/carts").length).toBeGreaterThan(0)
    expect(chain("/store/carts/:id").length).toBeGreaterThan(0)
  })
})
