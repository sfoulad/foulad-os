jest.mock("../scope", () => ({ TenantScope: {}, tenantCategoryIds: jest.fn(), scopedProductIds: jest.fn(), assertScopedProduct: jest.fn(), assertScopedOrder: jest.fn(), vendorOrderShares: jest.fn(), vendorProductIds: jest.fn() }))
import { z } from "zod"
import { Modules } from "@medusajs/framework/utils"
import { listCapabilities, getCapability } from "../capabilities"
import { defineCapability, type Capability } from "../registry"
import { invoke } from "../pipeline"
import type { Actor } from "../authz"
import { TENANT_MODULE } from "../../../modules/tenant"
import { AGENT_GOVERNANCE_MODULE } from "../../../modules/agent-governance"
import { BOOKING_MODULE } from "../../../modules/booking"

/**
 * MCP-S-02 contract: the consent screen promises that price changes by AI assistants need the owner's approval
 * (ai-authorization.ts SCOPE_INFO "catalog:write" and HUMAN_ONLY). Every capability whose input has a price or
 * amount field must therefore be approval-gated for API clients, or be exempted here with a reason.
 */
const PRICE_FIELD = /(^|_)(price|prices|amount|amounts)($|_)/i

/** Documented exemptions: capabilities whose price/amount input never changes an existing price. */
const PRICE_EXEMPT: Record<string, string> = {
  "catalog.products.create": "Creates a new product with the first prices of its new variants; no existing price is changed.",
  "catalog.variants.create": "Adds a new variant with its first price; no existing price is changed (changing it later needs approval).",
  "delivery.options.create": "Creates a new delivery option with its first fee; no existing fee is changed (changing it later needs approval).",
}

function fieldNames(schema: any, path = ""): string[] {
  if (!schema || typeof schema !== "object") return []
  const out: string[] = []
  for (const [k, v] of Object.entries<any>(schema.properties ?? {})) out.push(`${path}${k}`, ...fieldNames(v, `${path}${k}.`))
  if (schema.items) out.push(...fieldNames(schema.items, `${path}[].`))
  for (const s of [...(schema.anyOf ?? []), ...(schema.oneOf ?? []), ...(schema.allOf ?? [])]) out.push(...fieldNames(s, path))
  if (schema.additionalProperties && typeof schema.additionalProperties === "object") out.push(...fieldNames(schema.additionalProperties, `${path}*.`))
  return out
}
const priceFields = (c: Capability<any>) =>
  fieldNames(z.toJSONSchema(c.input, { io: "input" } as any)).filter((f) => PRICE_FIELD.test(f.split(".").pop()!))
const gatedForApiClients = (c: Capability<any>) => c.action === "sensitive" || !!c.humanApproval || !!c.humanOnly || !!c.platformOnly || !!c.apiClientApproval

describe("MCP-S-02: price and amount changes by API clients need approval", () => {
  const caps = listCapabilities()

  it("finds the capabilities with price or amount input (the scan works)", () => {
    const names = caps.filter((c) => priceFields(c).length).map((c) => c.name)
    for (const n of ["catalog.variants.update", "catalog.prices.bulk_update", "orders.refund", "payments.record", "delivery.options.update", "bookings.services.upsert"]) expect(names).toContain(n)
  })

  it("every capability with price or amount input is approval-gated for API clients or exempted with a reason", () => {
    const ungated = caps.filter((c) => priceFields(c).length && !gatedForApiClients(c) && !PRICE_EXEMPT[c.name]).map((c) => `${c.name} (${priceFields(c).join(", ")})`)
    expect(ungated).toEqual([])
  })

  it("exemptions are current, needed and explained", () => {
    for (const [name, reason] of Object.entries(PRICE_EXEMPT)) {
      const c = getCapability(name)
      expect(c).toBeDefined()
      expect(priceFields(c!).length).toBeGreaterThan(0)
      expect(gatedForApiClients(c!)).toBe(false)
      expect(reason.length).toBeGreaterThan(30)
    }
  })

  it("partial gates have a reason and say so in the description", () => {
    for (const c of caps.filter((x) => x.apiClientApproval)) {
      expect(c.apiClientApproval!.reason.length).toBeGreaterThan(5)
      expect(c.description).toMatch(/approval/i)
    }
  })

  it("catalog.variants.update: only a price change is gated", async () => {
    const when = getCapability("catalog.variants.update")!.apiClientApproval!.when
    expect(await when({} as any, { id: "variant_1", price: 0.01 })).toBe(true)
    expect(await when({} as any, { id: "variant_1", price: 0 })).toBe(true)
    expect(await when({} as any, { id: "variant_1", title: "Large", sku: "L-1", manage_inventory: false })).toBe(false)
  })

  it("delivery.options.update: only a fee change is gated", async () => {
    const when = getCapability("delivery.options.update")!.apiClientApproval!.when
    expect(await when({} as any, { id: "so_1", amount: 0 })).toBe(true)
    expect(await when({} as any, { id: "so_1", name: "Express", enabled: false })).toBe(false)
  })

  it("bookings.services.upsert: changing an existing service's price, deposit or fee is gated; other edits and new services are not", async () => {
    const stored = { id: "bsvc_1", tenant_id: "ten_a", price: "10.000", currency_code: "bhd", deposit: { type: "fixed", value: 2 }, cancellation_policy: { fee_type: "none" } }
    const listBookingServices = jest.fn(async (f: any) => (f.id === stored.id && f.tenant_id === stored.tenant_id ? [stored] : []))
    const ctx: any = { tenantId: "ten_a", container: { resolve: (k: string) => (k === BOOKING_MODULE ? { listBookingServices } : null) } }
    const when = getCapability("bookings.services.upsert")!.apiClientApproval!.when
    const base = { id: "bsvc_1", name: "Cut", price: 10, currency_code: "bhd", duration_min: 30, location_ids: ["bloc_1"] }
    expect(await when(ctx, base)).toBe(false)
    expect(await when(ctx, { ...base, name: "Haircut", deposit: { type: "fixed", value: 2 }, cancellation_policy: { fee_type: "none" } })).toBe(false)
    expect(await when(ctx, { ...base, price: 1 })).toBe(true)
    expect(await when(ctx, { ...base, currency_code: "usd" })).toBe(true)
    expect(await when(ctx, { ...base, deposit: { type: "fixed", value: 0 } })).toBe(true)
    expect(await when(ctx, { ...base, cancellation_policy: { fee_type: "fixed", fee_value: 50 } })).toBe(true)
    const { id: _id, ...create } = base
    expect(await when(ctx, create)).toBe(false)
    // Another business's service: not gated here, the handler answers not_found.
    expect(await when({ ...ctx, tenantId: "ten_b" }, base)).toBe(false)
  })
})

describe("MCP-S-02: the pipeline turns a gated part into an approval request for API clients only", () => {
  const handler = jest.fn(async (_ctx: any, i: any) => ({ id: i.id, updated: Object.keys(i).filter((k) => k !== "id") }))
  defineCapability({
    name: "zz_test.partial.update", title: "Test", description: "Test capability with a partly gated price.", action: "write",
    scope: "catalog:write", minRole: "operator", tenantScoped: true,
    input: z.object({ id: z.string(), title: z.string().optional(), price: z.number().optional() }).strict(),
    apiClientApproval: { reason: "price changes", when: (_ctx, i) => i.price !== undefined },
    handler,
  })

  function container() {
    const gov = {
      createAuditLogs: jest.fn(async (r: any) => ({ id: `aud_${Math.random()}`, ...r })),
      listIdempotencyRecords: jest.fn(async () => []),
      createIdempotencyRecords: jest.fn(async (r: any) => r),
      createApprovalRequests: jest.fn(async (r: any) => ({ id: "apr_1", ...r })),
    }
    const tenants = { listTenants: async () => [{ id: "ten_a", handle: "shop", status: "active", settings: {} }] }
    const emit = jest.fn(async () => undefined)
    const c = { resolve: (k: string) => (({ [TENANT_MODULE]: tenants, [AGENT_GOVERNANCE_MODULE]: gov, [Modules.EVENT_BUS]: { emit }, logger: { error: () => undefined } } as any)[k]) }
    return { c, gov }
  }
  let n = 0
  const call = (c: any, actor: Actor, input: any, opts: any = { channel: "mcp" }) =>
    invoke(c, actor, { capability: "zz_test.partial.update", tenant: "ten_a", input, idempotency_key: `idem-key-${++n}` }, opts)
  const ai: Actor = { type: "api_client", id: "apic_1", scopes: ["catalog:write"], platformAdmin: false, memberships: { ten_a: "manager" } }
  const person: Actor = { type: "user", id: "user_1", scopes: "*", platformAdmin: false, memberships: { ten_a: "operator" } }
  beforeEach(() => handler.mockClear())

  it("an API client's price change returns pending_approval and changes nothing", async () => {
    const { c, gov } = container()
    const r = await call(c, ai, { id: "v1", price: 0.01 })
    expect(r.status).toBe("pending_approval")
    expect(r.approval_id).toBe("apr_1")
    expect(handler).not.toHaveBeenCalled()
    expect(gov.createApprovalRequests).toHaveBeenCalledWith(expect.objectContaining({ capability: "zz_test.partial.update", requested_by_type: "api_client", requested_by_id: "apic_1", input: { id: "v1", price: 0.01 } }))
    expect(gov.createAuditLogs).toHaveBeenCalledWith(expect.objectContaining({ status: "pending_approval" }))
  })

  it("an API client's non-price edit runs directly", async () => {
    const { c, gov } = container()
    const r = await call(c, ai, { id: "v1", title: "Large" })
    expect(r.status).toBe("success")
    expect(handler).toHaveBeenCalledTimes(1)
    expect(gov.createApprovalRequests).not.toHaveBeenCalled()
  })

  it("a person's own price edit runs directly", async () => {
    const { c, gov } = container()
    const r = await call(c, person, { id: "v1", price: 12 }, { channel: "app" })
    expect(r.status).toBe("success")
    expect(handler).toHaveBeenCalledTimes(1)
    expect(gov.createApprovalRequests).not.toHaveBeenCalled()
  })

  it("the approved execution runs the change", async () => {
    const { c, gov } = container()
    const r = await invoke(c, ai, { capability: "zz_test.partial.update", tenant: "ten_a", input: { id: "v1", price: 0.01 } }, { channel: "app", approvedExecution: { approvalId: "apr_1" } })
    expect(r.status).toBe("success")
    expect(handler).toHaveBeenCalledTimes(1)
    expect(gov.createApprovalRequests).not.toHaveBeenCalled()
  })

  it("a dry run by an API client previews without creating an approval", async () => {
    const { c, gov } = container()
    const r = await invoke(c, ai, { capability: "zz_test.partial.update", tenant: "ten_a", input: { id: "v1", price: 1 }, dry_run: true }, { channel: "mcp" })
    expect(r.status).toBe("dry_run")
    expect(handler).not.toHaveBeenCalled()
    expect(gov.createApprovalRequests).not.toHaveBeenCalled()
  })
})
