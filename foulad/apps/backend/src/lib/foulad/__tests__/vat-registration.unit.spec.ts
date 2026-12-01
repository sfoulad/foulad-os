/**
 * VAT by registration status (owner directive 2026-12-01): the setting (default not registered, owner-set, validated
 * number) and the Sedra tax provider's decision (only registered businesses' lines get VAT, per line on marketplace
 * carts, shipping follows the storefront's business, no VAT when the business can't be read).
 */
import { normalizeVatNumber, registeredLines, setVatRegistration, vatRegistrationOf, vatTaxLines } from "../vat"
import SedraVatTaxProvider from "../../../modules/tax-sedra/service"
import { TENANT_MODULE } from "../../../modules/tenant"
import { ROUTE_COVERAGE } from "../mcp-coverage"

const rate = { id: "txr_bh", rate: 10, name: "Bahrain VAT", code: "VAT" }
const item = (id: string, product_id: string | null) => ({ line_item: { id, product_id }, rates: [rate] })
const ship = (id: string) => ({ shipping_line: { id }, rates: [rate] })

describe("VAT registration setting", () => {
  it("defaults to not registered", () => {
    for (const t of [{}, { settings: null }, { settings: {} }, { settings: { vat: null } }, { settings: { vat: {} } }, { settings: { vat: { registered: "true" } } }, { settings: { vat: { registered: 1 } } }, { settings: "not json" }, null]) {
      expect(vatRegistrationOf(t)).toEqual({ registered: false, number: null })
    }
  })

  it("is registered only when settings.vat.registered === true", () => {
    expect(vatRegistrationOf({ settings: { vat: { registered: true, number: "200000000000003" } } })).toEqual({ registered: true, number: "200000000000003" })
    expect(vatRegistrationOf({ settings: JSON.stringify({ vat: { registered: true } }) })).toEqual({ registered: true, number: null })
    expect(vatRegistrationOf({ settings: { vat: { registered: false, number: "200000000000003" } } }).registered).toBe(false)
  })

  it("validates the 15-digit VAT number (spaces and hyphens ignored)", () => {
    expect(normalizeVatNumber("200 0000-0000 0003")).toBe("200000000000003")
    expect(normalizeVatNumber(null)).toBeNull()
    expect(normalizeVatNumber(undefined)).toBeNull()
    expect(normalizeVatNumber("  ")).toBeNull()
    for (const bad of ["12345", "2000000000000031", "20000000000000A", "VAT200000000000003"]) {
      expect(() => normalizeVatNumber(bad)).toThrow(expect.objectContaining({ code: "invalid_input" }))
    }
  })

  it("registering without a VAT number is refused", async () => {
    const c = { resolve: () => ({ retrieveTenant: async () => ({ id: "ten_1", settings: {} }), updateTenants: jest.fn() }) }
    await expect(setVatRegistration(c, "ten_1", { registered: true }, "user:u1")).rejects.toMatchObject({ details: { reason: "vat_number_required" } })
    await expect(setVatRegistration(c, "ten_1", { registered: true, number: " " }, "user:u1")).rejects.toMatchObject({ details: { reason: "vat_number_required" } })
  })

  it("setVatRegistration changes only settings.vat and returns the new status", async () => {
    const tenant = { id: "ten_1", settings: { checkout: { guest_checkout: false }, name_ar: "س" } }
    const updates: any[] = []
    const svc = { retrieveTenant: jest.fn(async () => tenant), updateTenants: jest.fn(async (u: any) => updates.push(u)) }
    const c = { resolve: (k: string) => (k === TENANT_MODULE ? svc : null) }
    const r = await setVatRegistration(c, "ten_1", { registered: true, number: "200-000-000-000-003" }, "user:u1")
    expect(r).toEqual({ previous: { registered: false, number: null }, vat: { registered: true, number: "200000000000003" } })
    expect(updates[0].settings).toEqual({ checkout: { guest_checkout: false }, name_ar: "س", vat: { registered: true, number: "200000000000003", updated_at: expect.any(String), updated_by: "user:u1" } })
    await expect(setVatRegistration(c, "ten_1", { registered: true, number: "123" }, "user:u1")).rejects.toMatchObject({ code: "invalid_input" })
    expect(updates).toHaveLength(1)
  })

  it("the app route is mapped: GET readable through checkout.settings.get, POST owner-only (not an AI tool)", () => {
    expect(ROUTE_COVERAGE["GET vat"]).toEqual({ capability: "checkout.settings.get" })
    expect(ROUTE_COVERAGE["POST vat"]).toHaveProperty("exempt")
  })
})

describe("VAT tax lines (decision)", () => {
  it("only lines of registered businesses get VAT; shipping follows the storefront's business", () => {
    const lines = vatTaxLines(
      [item("li_a", "prod_registered"), item("li_b", "prod_unregistered"), item("li_c", null)],
      [ship("sm_1"), ship("sm_2")],
      { products: new Set(["prod_registered"]), shipping: new Set(["sm_2"]) },
      "sedra"
    )
    expect(lines).toEqual([
      { rate_id: "txr_bh", rate: 10, name: "Bahrain VAT", code: "VAT", line_item_id: "li_a", provider_id: "sedra" },
      { rate_id: "txr_bh", rate: 10, name: "Bahrain VAT", code: "VAT", shipping_line_id: "sm_2", provider_id: "sedra" },
    ])
  })

  it("nobody registered: no tax lines at all", () => {
    expect(vatTaxLines([item("li_a", "p1")], [ship("sm_1")], { products: new Set(), shipping: new Set() }, "sedra")).toEqual([])
  })
})

describe("registeredLines (lookup)", () => {
  it("decides items by product owner and shipping by the cart or order's storefront business", async () => {
    const calls: any[] = []
    const pg = {
      raw: jest.fn(async (sql: string, b: any[]) => {
        calls.push({ sql, b })
        if (sql.includes("foulad_tenant_foulad_tenant_product_product")) {
          return { rows: [{ id: "p_reg", settings: { vat: { registered: true } } }, { id: "p_unreg", settings: {} }] }
        }
        return { rows: [{ id: "sm_reg", settings: JSON.stringify({ vat: { registered: true } }) }, { id: "sm_unreg", settings: { vat: { registered: false } } }] }
      }),
    }
    const r = await registeredLines(pg, ["p_reg", "p_unreg", "p_orphan", "p_reg", ""], ["sm_reg", "sm_unreg"])
    expect([...r.products]).toEqual(["p_reg"])
    expect([...r.shipping]).toEqual(["sm_reg"])
    expect(calls[0].b).toEqual(["p_reg", "p_unreg", "p_orphan"])
    expect(calls[1].sql).toMatch(/cart_shipping_method/)
    expect(calls[1].sql).toMatch(/order_shipping/)
    expect(calls[1].b).toEqual(["sm_reg", "sm_unreg", "sm_reg", "sm_unreg"])
  })

  it("no lines: no queries", async () => {
    const pg = { raw: jest.fn() }
    expect(await registeredLines(pg, [], [])).toEqual({ products: new Set(), shipping: new Set() })
    expect(pg.raw).not.toHaveBeenCalled()
  })
})

describe("Sedra VAT tax provider", () => {
  const ctx: any = { address: { country_code: "bh" } }
  const logger = { error: jest.fn() }

  it("registered as tp_sedra_vat's provider with Medusa's system arithmetic for registered businesses", async () => {
    const lookup = jest.fn(async () => ({ products: new Set(["p1"]), shipping: new Set(["sm_1"]) }))
    const p = new SedraVatTaxProvider({ __pg_connection__: {}, logger }, {}, lookup as any)
    expect(SedraVatTaxProvider.identifier).toBe("sedra")
    const lines = await p.getTaxLines([item("li_1", "p1"), item("li_2", "p2")] as any, [ship("sm_1")] as any, ctx)
    expect(lookup).toHaveBeenCalledWith({}, ["p1", "p2"], ["sm_1"])
    expect(lines.map((l: any) => l.line_item_id ?? l.shipping_line_id)).toEqual(["li_1", "sm_1"])
    expect(lines.every((l: any) => l.rate === 10 && l.code === "VAT")).toBe(true)
  })

  it("fails closed: when the business can't be read, no VAT is added", async () => {
    const lookup = jest.fn(async () => {
      throw new Error("db down")
    })
    const p = new SedraVatTaxProvider({ __pg_connection__: {}, logger }, {}, lookup as any)
    expect(await p.getTaxLines([item("li_1", "p1")] as any, [ship("sm_1")] as any, ctx)).toEqual([])
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining("no VAT added"))
  })

  it("no lines: no lookup", async () => {
    const lookup = jest.fn()
    expect(await new SedraVatTaxProvider({}, {}, lookup as any).getTaxLines([], [], ctx)).toEqual([])
    expect(lookup).not.toHaveBeenCalled()
  })
})
