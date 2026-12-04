/**
 * Owner decision 2026-12-04: a staff-assisted booking (bookings.hold, bookings.confirm) needs an identified customer who is already
 * linked to this business. No guest path for any actor (people, API credentials, AI connections); a contact resolves by the same rule
 * as orders.create (identifyStaffContact); every other outcome is one identical refusal (customer_identification_required).
 */
const mockHas = jest.fn()
jest.mock("../scope", () => ({ TenantScope: { hasCustomer: (...a: any[]) => mockHas(...a) }, tenantCategoryIds: jest.fn(), scopedProductIds: jest.fn(), assertScopedProduct: jest.fn(), assertScopedOrder: jest.fn(), vendorOrderShares: jest.fn(), vendorProductIds: jest.fn() }))
const mockProven = jest.fn()
jest.mock("../customer-auth", () => ({ ...jest.requireActual("../customer-auth"), provenHolderOf: (...a: any[]) => mockProven(...a) }))
jest.mock("../shopper-phone/merchant-country", () => ({ merchantCountryOf: async () => "BH" }))
jest.mock("../onboarding/verification", () => ({ assertCanTransact: async () => undefined }))
const mockCreateHold = jest.fn()
const mockConfirmHold = jest.fn()
jest.mock("../booking/engine", () => ({ ...jest.requireActual("../booking/engine"), createHold: (...a: any[]) => mockCreateHold(...a), confirmHold: (...a: any[]) => mockConfirmHold(...a) }))
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { BOOKING_MODULE } from "../../../modules/booking"
import { listCapabilities } from "../capabilities"
import { REASON_USER_MESSAGE } from "../errors"

const actual = jest.requireActual("../booking/engine")
const cap = (name: string) => listCapabilities().find((c) => c.name === name)!
const SVC = "bsvc_" + "0".repeat(26), LOC = "bloc_" + "0".repeat(26), BKG = "bkg_" + "0".repeat(26)
const base = { service_id: SVC, location_id: LOC, starts_at: "2026-12-10T10:00:00+03:00" }

const pgRows = (rows: any[] = [], updated = true) => ({ raw: jest.fn(async (sql: string) => (/^\s*update/i.test(sql) ? { rows: updated ? [{ id: BKG }] : [] } : { rows })) })
const container = (booking: any = null, pg = pgRows()) => ({
  resolve: (k: string) => {
    if (k === ContainerRegistrationKeys.PG_CONNECTION) return pg
    if (k === BOOKING_MODULE) return { listBookings: async () => (booking ? [booking] : []) }
    throw new Error(`unexpected ${k}`)
  },
})
const person = { type: "user", id: "usr_1" }
const apiClient = { type: "api_client", id: "key_1", kind: "integration" }
const aiConnection = { type: "api_client", id: "key_2", kind: "ai_assistant" }
const ctxOf = (actor: any, channel: string, c: any = container()) => ({ container: c, tenantId: "t1", actor, channel }) as any

beforeEach(() => {
  mockHas.mockReset(); mockHas.mockResolvedValue(true)
  mockProven.mockReset(); mockProven.mockResolvedValue(null)
  mockCreateHold.mockReset(); mockCreateHold.mockResolvedValue({ booking: { id: BKG, tenant_id: "t1", customer_id: "cus_1", status: "hold" }, replayed: false, access_token: null })
  mockConfirmHold.mockReset(); mockConfirmHold.mockResolvedValue({ booking: { id: BKG, tenant_id: "t1", customer_id: "cus_1", status: "confirmed" } })
})

const refusal = { code: "conflict", status: 409, details: { reason: "customer_identification_required" } }

describe("bookings.hold: no guest path for any actor", () => {
  const hold = cap("bookings.hold")
  it("the schema still accepts guest (additive) and contact; the handler decides", () => {
    expect(hold.input.safeParse({ ...base, guest: { name: "Sam" } }).success).toBe(true)
    expect(hold.input.safeParse({ ...base, contact: { phone: "33123456" } }).success).toBe(true)
    expect(hold.input.safeParse({ ...base }).success).toBe(true)
  })
  it("an api_client with guest details is refused, and nothing is held", async () => {
    const err: any = await hold.handler(ctxOf(apiClient, "rest"), { ...base, guest: { name: "Walk In", phone: "33123456" } } as any).catch((e: any) => e)
    expect(err).toMatchObject(refusal)
    expect(mockCreateHold).not.toHaveBeenCalled()
  })
  it("an AI connection (MCP) with guest details is refused, and nothing is held", async () => {
    const err: any = await hold.handler(ctxOf(aiConnection, "mcp"), { ...base, guest: { name: "AI guest" } } as any).catch((e: any) => e)
    expect(err).toMatchObject(refusal)
    expect(mockCreateHold).not.toHaveBeenCalled()
  })
  it("signed-in staff with guest details is refused too (no actor type keeps the guest path), also alongside a linked customer_id", async () => {
    await expect(hold.handler(ctxOf(person, "app"), { ...base, guest: { name: "Walk In" } } as any)).rejects.toMatchObject(refusal)
    await expect(hold.handler(ctxOf(person, "app"), { ...base, customer_id: "cus_1", guest: { name: "Walk In" } } as any)).rejects.toMatchObject(refusal)
    expect(mockCreateHold).not.toHaveBeenCalled()
  })
  it("neither a customer nor a contact is refused with the same reason (not a schema error)", async () => {
    await expect(hold.handler(ctxOf(person, "app"), { ...base } as any)).rejects.toMatchObject(refusal)
    await expect(hold.preview!(ctxOf(person, "app"), { ...base } as any)).rejects.toMatchObject(refusal)
  })
  it("staff with a linked customer_id succeeds: the hold is made for that customer, with no guest", async () => {
    const out: any = await hold.handler(ctxOf(person, "app"), { ...base, customer_id: "cus_1" } as any)
    expect(mockHas).toHaveBeenCalledWith(expect.anything(), "t1", "cus_1")
    expect(mockCreateHold).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ customerId: "cus_1", guest: null, channel: "app" }))
    expect(out.booking.customer).toEqual({ customer_id: "cus_1" })
  })
  it("an api_client or AI connection may book for a linked customer_id (the same identified-customer rule)", async () => {
    for (const [actor, channel] of [[apiClient, "rest"], [aiConnection, "mcp"]] as const) {
      await hold.handler(ctxOf(actor, channel), { ...base, customer_id: "cus_1" } as any)
    }
    expect(mockCreateHold).toHaveBeenCalledTimes(2)
  })
  it("a customer_id that is not linked to this business is refused like no match", async () => {
    mockHas.mockResolvedValue(false)
    await expect(hold.handler(ctxOf(person, "app"), { ...base, customer_id: "cus_other" } as any)).rejects.toMatchObject(refusal)
    expect(mockCreateHold).not.toHaveBeenCalled()
  })
  it("staff with a contact matching their own customer links to it", async () => {
    mockProven.mockResolvedValue("cus_1")
    await hold.handler(ctxOf(person, "app"), { ...base, contact: { email: "sara@gmail.com" } } as any)
    expect(mockCreateHold).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ customerId: "cus_1", guest: null }))
  })
  it("staff with a contact matching ANOTHER business's customer is refused, with a response identical to no match", async () => {
    const run = async (holder: string | null, linked: boolean) => {
      mockProven.mockResolvedValue(holder); mockHas.mockResolvedValue(linked)
      const e: any = await hold.handler(ctxOf(person, "app"), { ...base, contact: { name: "Sara", email: "sara@gmail.com" } } as any).catch((x: any) => x)
      return { status: e.status, body: e.toJSON() }
    }
    const noMatch = await run(null, false)
    const otherBusiness = await run("cus_9", false)
    expect(noMatch).toMatchObject({ status: 409, body: { code: "conflict", details: { reason: "customer_identification_required" } } })
    expect(otherBusiness).toEqual(noMatch)
    expect(mockCreateHold).not.toHaveBeenCalled()
  })
  it("a contact with neither phone nor email is refused as no match", async () => {
    await expect(hold.handler(ctxOf(person, "app"), { ...base, contact: { name: "Sam" } } as any)).rejects.toMatchObject(refusal)
  })
  it("a contact and a customer_id that name different customers are refused", async () => {
    mockProven.mockResolvedValue("cus_2")
    await expect(hold.handler(ctxOf(person, "app"), { ...base, customer_id: "cus_1", contact: { email: "sara@gmail.com" } } as any)).rejects.toMatchObject(refusal)
  })
  it("the contact path is for signed-in staff only, as in orders.create: an API credential or AI connection gets staff_only", async () => {
    mockProven.mockResolvedValue("cus_1")
    for (const [actor, channel] of [[apiClient, "rest"], [aiConnection, "mcp"]] as const) {
      await expect(hold.handler(ctxOf(actor, channel), { ...base, contact: { email: "sara@gmail.com" } } as any)).rejects.toMatchObject({ code: "forbidden", details: { reason: "staff_only" } })
    }
    expect(mockCreateHold).not.toHaveBeenCalled()
  })
  it("the refusal carries en and ar messages", () => {
    const m = REASON_USER_MESSAGE.customer_identification_required
    expect(m.en).toMatch(/Guest bookings are not allowed/)
    expect(m.ar).toMatch(/الحجز كضيف غير مسموح/)
  })
})

describe("createHold: the last stop for every merchant-side caller", () => {
  const input = (over: any = {}) => ({ serviceId: "svc_1", locationId: "loc_1", startsAt: new Date("2026-12-10T07:00:00Z"), createdBy: "x", customerId: null, guest: null, ...over })
  const c = () => ({ tenantId: "t1", container: container() }) as any
  it("refuses guest details on every non-online channel, before anything else happens", async () => {
    for (const channel of ["app", "rest", "mcp", "sedra_ai", "workflow", "device", "admin", "test"]) {
      await expect(actual.createHold(c(), input({ channel, guest: { name: "Walk In" } }))).rejects.toMatchObject(refusal)
    }
  })
  it("refuses no customer, and a customer not linked to the business", async () => {
    await expect(actual.createHold(c(), input({ channel: "rest" }))).rejects.toMatchObject(refusal)
    mockHas.mockResolvedValue(false)
    await expect(actual.createHold(c(), input({ channel: "rest", customerId: "cus_9" }))).rejects.toMatchObject(refusal)
  })
  it("an idempotent replay for a linked customer still replays", async () => {
    const prev = { id: "bk_1", service_id: "svc_1", starts_at: new Date("2026-12-10T07:00:00Z"), customer_id: "cus_1" }
    const out = await actual.createHold({ tenantId: "t1", container: container(prev) }, input({ channel: "rest", customerId: "cus_1", idempotencyKey: "k" }))
    expect(out).toMatchObject({ replayed: true, booking: { id: "bk_1" } })
  })
})

describe("bookings.confirm: the booking must belong to a customer linked to the business", () => {
  const confirm = cap("bookings.confirm")
  const hold = (over: any = {}) => ({ id: BKG, tenant_id: "t1", status: "hold", customer_id: "cus_1", ...over })
  it("a hold of a linked customer confirms for staff, an api_client and an AI connection", async () => {
    for (const [actor, channel] of [[person, "app"], [apiClient, "rest"], [aiConnection, "mcp"]] as const) {
      await confirm.handler(ctxOf(actor, channel, container(hold())), { id: BKG } as any)
    }
    expect(mockConfirmHold).toHaveBeenCalledTimes(3)
    expect(mockConfirmHold).toHaveBeenLastCalledWith(expect.anything(), BKG, expect.any(String), expect.objectContaining({ staff: true }))
  })
  it("a hold whose customer is no longer linked is refused", async () => {
    mockHas.mockResolvedValue(false)
    await expect(confirm.handler(ctxOf(person, "app", container(hold())), { id: BKG } as any)).rejects.toMatchObject(refusal)
    expect(mockConfirmHold).not.toHaveBeenCalled()
  })
  it("a guest hold with no customer is refused for every actor, also when guest details are sent", async () => {
    const c = () => container(hold({ customer_id: null, guest: { name: "Old guest" } }))
    for (const [actor, channel] of [[person, "app"], [apiClient, "rest"], [aiConnection, "mcp"]] as const) {
      await expect(confirm.handler(ctxOf(actor, channel, c()), { id: BKG } as any)).rejects.toMatchObject(refusal)
      await expect(confirm.handler(ctxOf(actor, channel, c()), { id: BKG, guest: { name: "Old guest" } } as any)).rejects.toMatchObject(refusal)
    }
    expect(mockConfirmHold).not.toHaveBeenCalled()
  })
  it("a guest hold with no customer is attached to the identified linked customer (compare-and-set), then confirmed", async () => {
    const pg = pgRows()
    await confirm.handler(ctxOf(person, "app", container(hold({ customer_id: null }), pg)), { id: BKG, customer_id: "cus_1" } as any)
    expect(pg.raw).toHaveBeenCalledWith(expect.stringMatching(/customer_id is null/), ["cus_1", BKG, "t1"])
    expect(mockConfirmHold).toHaveBeenCalledTimes(1)
  })
  it("a lost race on the attach is refused", async () => {
    await expect(confirm.handler(ctxOf(person, "app", container(hold({ customer_id: null }), pgRows([], false))), { id: BKG, customer_id: "cus_1" } as any)).rejects.toMatchObject(refusal)
  })
  it("naming a different customer than the booking's is refused (never moved)", async () => {
    mockHas.mockResolvedValue(true)
    await expect(confirm.handler(ctxOf(person, "app", container(hold())), { id: BKG, customer_id: "cus_2" } as any)).rejects.toMatchObject(refusal)
  })
})

describe("confirmHold: the last stop for staff confirmation", () => {
  it("refuses a booking with no customer or an unlinked one when staff: true", async () => {
    for (const booking of [{ id: BKG, tenant_id: "t1", status: "hold", customer_id: null }, { id: BKG, tenant_id: "t1", status: "hold", customer_id: "cus_9" }]) {
      mockHas.mockResolvedValue(false)
      await expect(actual.confirmHold({ tenantId: "t1", container: container(booking) } as any, BKG, "user:u", { staff: true })).rejects.toMatchObject(refusal)
    }
  })
})
