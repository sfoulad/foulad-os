jest.mock("../customer-auth", () => ({ customerProviders: () => ({ email: true, apple: false, google: false, phone: false }) }))
import { checkoutPolicy, mayCompleteCart, resolveCheckoutPolicy, setGuestCheckout } from "../checkout-policy"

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
  it("is never enforced while no sign-in method is live", () => {
    const p = resolveCheckoutPolicy({ checkout: { guest_checkout: false } }, NONE, false)
    expect(p).toMatchObject({ guest_checkout: true, sign_in_required: false, not_enforced_reason: "no_sign_in_method_live" })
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
  it("refuses to require sign-in when customers cannot sign in", async () => {
    const f = fake({})
    await expect(setGuestCheckout(f.c, "t1", false, NONE)).rejects.toMatchObject({ code: "invalid_input" })
    expect(f.updates).toEqual([])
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
  it("only the signed-in owner of the cart, with an account, passes", async () => {
    expect((await mayCompleteCart(container({ id: "c1", customer_id: "cus_1", customer: { has_account: true } }), "c1", required, "cus_1")).ok).toBe(true)
    expect(await mayCompleteCart(container({ id: "c1", customer_id: "cus_2", customer: { has_account: true } }), "c1", required, "cus_1")).toEqual({ ok: false, reason: "cart_not_signed_in" })
    expect(await mayCompleteCart(container({ id: "c1", customer_id: "cus_1", customer: { has_account: false } }), "c1", required, "cus_1")).toEqual({ ok: false, reason: "cart_not_signed_in" })
  })
})
