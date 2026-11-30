const providers = jest.fn(() => ({ email: true, apple: false, google: false, phone: false }))
jest.mock("../customer-auth-status", () => ({ offeredSignInMethods: () => providers() }))
const tenantsOfCart = jest.fn()
jest.mock("../onboarding/commercial-gate", () => ({ tenantsOfCart: (...a: any[]) => tenantsOfCart(...a) }))
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { TENANT_MODULE } from "../../../modules/tenant"
import { DEVICE_MODULE } from "../../../modules/device"
import { CHECKOUT_AUTH_COPY, cartCheckoutNotice, cartSignInCheck, checkoutPolicy, checkoutPolicyOfCart, mayCompleteCart, resolveCheckoutPolicy, setGuestCheckout, signInRefusal, signInRefusalMessage, signInRequiredBody } from "../checkout-policy"

const LIVE = { email: true, apple: false, google: false, phone: false }
const NONE = { email: false, apple: false, google: false, phone: false }

describe("checkout sign-in policy", () => {
  it("platform default is guest checkout allowed (no behaviour change)", () => {
    const p = checkoutPolicy({ settings: {} }, LIVE, {})
    expect(p).toMatchObject({ guest_checkout: true, sign_in_required: false, source: "platform_default", business_setting: null, platform_default: "guest_allowed" })
  })
  it("SEDRA_SIGN_IN_REQUIRED_DEFAULT=1 changes only businesses without a choice", () => {
    const env = { SEDRA_SIGN_IN_REQUIRED_DEFAULT: "1" }
    expect(checkoutPolicy({ settings: {} }, LIVE, env)).toMatchObject({ sign_in_required: true, source: "platform_default", platform_default: "sign_in_required" })
    expect(checkoutPolicy({ settings: { checkout: { guest_checkout: true } } }, LIVE, env)).toMatchObject({ guest_checkout: true, source: "business" })
    expect(checkoutPolicy({ settings: {} }, LIVE, { SEDRA_SIGN_IN_REQUIRED_DEFAULT: "true" }).sign_in_required).toBe(false)
  })
  it("a business can require sign-in; settings stored as a JSON string are read too", () => {
    expect(checkoutPolicy({ settings: JSON.stringify({ checkout: { guest_checkout: false } }) }, LIVE, {})).toMatchObject({ sign_in_required: true, business_setting: false })
  })
  it("a requirement is never dropped while no sign-in method is live: checkout is blocked instead (decision 2)", () => {
    const p: any = resolveCheckoutPolicy({ checkout: { guest_checkout: false } }, NONE, false)
    expect(p).toMatchObject({ guest_checkout: false, sign_in_required: true, sign_in_available: false, checkout_blocked_reason: "sign_in_unavailable" })
    expect(p.warning).toBe("Shoppers must have an account to check out. Only email and password registration is available right now.")
    expect(p.not_enforced_reason).toBeUndefined()
  })
  it("default for a new business is guest checkout, also with no sign-in method live (decision 1)", () => {
    for (const m of [LIVE, NONE]) expect(checkoutPolicy({ settings: {} }, m, {})).toMatchObject({ guest_checkout: true, sign_in_required: false, source: "platform_default" })
    expect((checkoutPolicy({ settings: {} }, NONE, {}) as any).checkout_blocked_reason).toBeUndefined()
  })
  it("existing explicit configurations keep their meaning (no migration, settings read as stored)", () => {
    expect(checkoutPolicy({ settings: { checkout: { guest_checkout: true } } }, LIVE, {})).toMatchObject({ guest_checkout: true, sign_in_required: false, source: "business", business_setting: true })
    expect(checkoutPolicy({ settings: { checkout: { guest_checkout: false } } }, LIVE, {})).toMatchObject({ guest_checkout: false, sign_in_required: true, source: "business", business_setting: false })
    const stored = { name_ar: "متجر", checkout: { guest_checkout: false, other: 1 } }
    const copy = JSON.parse(JSON.stringify(stored))
    checkoutPolicy({ settings: stored }, LIVE, {})
    expect(stored).toEqual(copy)
  })
})

describe("setGuestCheckout", () => {
  const fake = (settings: any) => {
    const updates: any[] = []
    const tenants = { retrieveTenant: async () => ({ id: "t1", settings }), updateTenants: async (u: any) => updates.push(u) }
    return { updates, c: { resolve: () => tenants } }
  }
  it("stores the choice and keeps other settings", async () => {
    const f = fake({ name_ar: "متجر", checkout: { other: 1 } })
    const p = await setGuestCheckout(f.c, "t1", false, LIVE)
    expect(f.updates[0].settings).toEqual({ name_ar: "متجر", checkout: { other: 1, guest_checkout: false } })
    expect(p.sign_in_required).toBe(true)
  })
  it("null returns to the platform default", async () => {
    const f = fake({ checkout: { guest_checkout: false } })
    await setGuestCheckout(f.c, "t1", null, LIVE)
    expect(f.updates[0].settings.checkout).toEqual({})
  })
  it("stores the merchant's requirement while customers cannot sign in, with a warning that only email and password registration is available", async () => {
    const f = fake({})
    const p: any = await setGuestCheckout(f.c, "t1", false, NONE)
    expect(f.updates[0].settings).toEqual({ checkout: { guest_checkout: false } })
    expect(p).toMatchObject({ sign_in_required: true, sign_in_available: false, checkout_blocked_reason: "sign_in_unavailable" })
    expect(p.warning).toBe(CHECKOUT_AUTH_COPY.merchant_unavailable)
  })
})

describe("mayCompleteCart", () => {
  const required = resolveCheckoutPolicy({ checkout: { guest_checkout: false } }, LIVE, false)
  const guest = resolveCheckoutPolicy({}, LIVE, false)
  const container = (cart: any) => ({ resolve: () => ({ graph: async () => ({ data: cart ? [cart] : [] }) }) })
  it("guests pass when guest checkout is allowed", async () => {
    expect((await mayCompleteCart(container(null), "c1", guest, null)).ok).toBe(true)
  })
  it("anonymous requests are refused when sign-in is required", async () => {
    expect(await mayCompleteCart(container({ id: "c1", customer_id: "cus_1", customer: { has_account: true } }), "c1", required, null)).toEqual({ ok: false, reason: "sign_in_required" })
  })
  it("no sign-in method live: refused with sign_in_unavailable, never let through as a guest", async () => {
    const blocked = resolveCheckoutPolicy({ checkout: { guest_checkout: false } }, NONE, false)
    expect(await mayCompleteCart(container({ id: "c1", customer_id: null }), "c1", blocked, null)).toEqual({ ok: false, reason: "sign_in_unavailable" })
    expect(await mayCompleteCart(container({ id: "c1", customer_id: "cus_2", customer: { has_account: true } }), "c1", blocked, "cus_1")).toEqual({ ok: false, reason: "sign_in_unavailable" })
  })
  it("only the signed-in owner of the cart, with an account, passes", async () => {
    expect((await mayCompleteCart(container({ id: "c1", customer_id: "cus_1", customer: { has_account: true } }), "c1", required, "cus_1")).ok).toBe(true)
    expect(await mayCompleteCart(container({ id: "c1", customer_id: "cus_2", customer: { has_account: true } }), "c1", required, "cus_1")).toEqual({ ok: false, reason: "cart_not_signed_in" })
    expect(await mayCompleteCart(container({ id: "c1", customer_id: "cus_1", customer: { has_account: false } }), "c1", required, "cus_1")).toEqual({ ok: false, reason: "cart_not_signed_in" })
  })
})

describe("cart-level rule (payment webhooks, payment sessions)", () => {
  const settings: Record<string, any> = { shop: {}, strict: { checkout: { guest_checkout: false } }, market: {} }
  const make = (cart: any, vends: any[] = []) => {
    const calls = { graph: 0 }
    const c = {
      resolve: (k: string) => {
        if (k === TENANT_MODULE) return { retrieveTenant: async (id: string) => ({ id, handle: id, name: id.toUpperCase(), settings: settings[id] }) }
        if (k === DEVICE_MODULE) return { listVendTransactions: async (f: any) => vends.filter((v) => v.cart_id === f.cart_id) }
        if (k === ContainerRegistrationKeys.QUERY) return { graph: async () => { calls.graph++; return { data: cart ? [cart] : [] } } }
        throw new Error(k)
      },
    }
    return { c, calls }
  }
  beforeEach(() => { tenantsOfCart.mockReset(); providers.mockReturnValue(LIVE) })

  it("no business, or every business allows guests: allowed without reading the cart (default unchanged)", async () => {
    tenantsOfCart.mockResolvedValue([])
    expect(await checkoutPolicyOfCart(make(null).c, "c1")).toBeNull()
    tenantsOfCart.mockResolvedValue(["shop"])
    const f = make({ id: "c1", customer_id: null })
    expect((await cartSignInCheck(f.c, "c1")).ok).toBe(true)
    expect(f.calls.graph).toBe(0)
  })
  it("a marketplace cart follows the strictest business in it (a vendor that requires sign-in)", async () => {
    tenantsOfCart.mockResolvedValue(["market", "shop", "strict"])
    expect((await checkoutPolicyOfCart(make(null).c, "c1"))?.sign_in_required).toBe(true)
  })
  it("guest carts are refused; carts of a registered customer account pass", async () => {
    tenantsOfCart.mockResolvedValue(["strict"])
    expect(await cartSignInCheck(make({ id: "c1", customer_id: "cus_g", customer: { has_account: false } }).c, "c1")).toMatchObject({ ok: false, reason: "sign_in_required" })
    expect(await cartSignInCheck(make({ id: "c1", customer_id: null }).c, "c1")).toMatchObject({ ok: false })
    expect((await cartSignInCheck(make({ id: "c1", customer_id: "cus_1", customer: { has_account: true } }).c, "c1")).ok).toBe(true)
  })
  it("device vending carts (created by Core for a machine) are exempt", async () => {
    tenantsOfCart.mockResolvedValue(["strict"])
    expect((await cartSignInCheck(make({ id: "c1", customer_id: "cus_g", customer: { has_account: false } }, [{ id: "vend_1", cart_id: "c1" }]).c, "c1")).ok).toBe(true)
  })
  it("the vending exemption needs a server-stored vend transaction for THIS cart; cart metadata never claims it", async () => {
    tenantsOfCart.mockResolvedValue(["strict"])
    const meta = { id: "c1", customer_id: null, metadata: { channel: "vending", foulad_device_id: "dev_1" } }
    expect(await cartSignInCheck(make(meta).c, "c1")).toMatchObject({ ok: false, reason: "sign_in_required" })
    expect(await cartSignInCheck(make(meta, [{ id: "vend_9", cart_id: "c_other" }]).c, "c1")).toMatchObject({ ok: false, reason: "sign_in_required" })
  })
  it("listings lookups fail closed: tenantsOfCart is called strict", async () => {
    tenantsOfCart.mockResolvedValue(["shop"])
    await checkoutPolicyOfCart(make(null).c, "c1")
    expect(tenantsOfCart).toHaveBeenCalledWith(expect.anything(), "c1", { strict: true })
    tenantsOfCart.mockRejectedValue(Object.assign(new Error("x"), { code: "unavailable" }))
    await expect(cartSignInCheck(make(null).c, "c1")).rejects.toMatchObject({ code: "unavailable" })
  })
  it("a failed listings read is retried once before failing closed", async () => {
    const { FouladError } = jest.requireActual("../errors")
    tenantsOfCart.mockRejectedValueOnce(new FouladError("unavailable", "x")).mockResolvedValueOnce(["strict"])
    expect((await checkoutPolicyOfCart(make(null).c, "c1"))?.sign_in_required).toBe(true)
    expect(tenantsOfCart).toHaveBeenCalledTimes(2)
    tenantsOfCart.mockReset()
    tenantsOfCart.mockRejectedValue(new FouladError("unavailable", "x"))
    await expect(checkoutPolicyOfCart(make(null).c, "c1")).rejects.toMatchObject({ code: "unavailable" })
    expect(tenantsOfCart).toHaveBeenCalledTimes(2)
    tenantsOfCart.mockReset()
    tenantsOfCart.mockRejectedValue(new Error("boom"))
    await expect(checkoutPolicyOfCart(make(null).c, "c1")).rejects.toThrow("boom")
    expect(tenantsOfCart).toHaveBeenCalledTimes(1)
  })
  it("no sign-in method live: a guest cart is refused with sign_in_unavailable (decision 2)", async () => {
    tenantsOfCart.mockResolvedValue(["strict"])
    const c = make({ id: "c1", customer_id: null }).c
    expect(await cartSignInCheck(c, "c1")).toMatchObject({ ok: false, reason: "sign_in_required" })
    providers.mockReturnValue(NONE)
    expect(await cartSignInCheck(c, "c1")).toMatchObject({ ok: false, reason: "sign_in_unavailable" })
  })
  it("cart notice before checkout details: marketplace with one requiring vendor says marketplace_strictest", async () => {
    tenantsOfCart.mockResolvedValue(["market", "shop", "strict"])
    const n = await cartCheckoutNotice(make({ id: "c1", customer_id: null }).c, "c1", null)
    expect(n).toMatchObject({ sign_in_required: true, sign_in_available: true, reason: "marketplace_strictest", businesses: [{ handle: "strict", name: "STRICT" }], password_registration: true, may_checkout: false, refusal_reason: "sign_in_required", user_message: CHECKOUT_AUTH_COPY.shopper.sign_in_required.user_message })
    expect(Object.keys(n.businesses[0]).sort()).toEqual(["handle", "name"])
  })
  it("cart notice: single business policy, guest default, unavailable", async () => {
    tenantsOfCart.mockResolvedValue(["strict"])
    expect(await cartCheckoutNotice(make({ id: "c1", customer_id: "cus_1", customer: { has_account: true } }).c, "c1", "cus_1")).toMatchObject({ reason: "business_policy", may_checkout: true, refusal_reason: null })
    tenantsOfCart.mockResolvedValue(["shop", "market"])
    expect(await cartCheckoutNotice(make({ id: "c1" }).c, "c1", null)).toMatchObject({ sign_in_required: false, reason: null, businesses: [], may_checkout: true })
    tenantsOfCart.mockResolvedValue(["market", "strict"])
    providers.mockReturnValue(NONE)
    expect(await cartCheckoutNotice(make({ id: "c1", customer_id: null }).c, "c1", null)).toMatchObject({ sign_in_required: true, sign_in_available: false, reason: "sign_in_unavailable", may_checkout: false, refusal_reason: "sign_in_unavailable", password_registration: true, user_message: CHECKOUT_AUTH_COPY.shopper.sign_in_unavailable.user_message })
  })
  it("refusals: 401 sign_in_required, 403 cart_not_signed_in, 403 sign_in_unavailable with an English and Arabic explanation", () => {
    expect(signInRefusal("sign_in_required", LIVE).status).toBe(401)
    expect(signInRefusal("cart_not_signed_in", LIVE).status).toBe(403)
    const u: any = signInRefusal("sign_in_unavailable", NONE, [{ handle: "strict", name: "Strict" }])
    expect(u.status).toBe(403)
    expect(u.body).toMatchObject({ code: "sign_in_required", error: { code: "forbidden", details: { reason: "sign_in_unavailable", businesses: [{ handle: "strict", name: "Strict" }] } } })
    expect(u.body.error.user_message.en).toBe("This store requires an account to order. Create one with email and password, or contact the store.")
    expect(u.body.error.user_message.ar).toMatch(/البريد الإلكتروني وكلمة المرور/)
    expect(u.body.error.details.password_registration).toBe(true)
    expect(signInRefusalMessage("sign_in_unavailable")).toMatch(/Reason: sign_in_unavailable$/)
    for (const r of ["sign_in_required", "cart_not_signed_in", "sign_in_unavailable"] as const) {
      const um = signInRefusal(r, LIVE).body.error.user_message
      expect(Object.keys(um).sort()).toEqual(["ar", "en"])
    }
  })
  it("401 body keeps the Medusa-style fields and the Sedra error envelope", () => {
    const b: any = signInRequiredBody("sign_in_required", LIVE)
    expect(b).toMatchObject({ ok: false, type: "unauthorized", code: "sign_in_required", error: { code: "unauthenticated", details: { reason: "sign_in_required", sign_in_methods: LIVE } } })
    expect(typeof b.error.message).toBe("string")
    expect(b.error.user_message.en).toMatch(/sign in/i)
  })
})
