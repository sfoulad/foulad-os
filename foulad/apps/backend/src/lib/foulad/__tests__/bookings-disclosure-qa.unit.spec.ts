/**
 * QA review of the owner condition "minimum necessary disclosure, not merely phone masking" (defect demonstration,
 * expected to FAIL until fixed). bookings.list (and bookings.get, and every bookings write that returns
 * publicBooking) still gives an AI connection the guest's full name plus partially masked email and phone.
 */
import { BOOKING_MODULE } from "../../../modules/booking"

describe("QA: bookings for AI assistants", () => {
  it("bookings.list withholds the guest's name and contact details from an AI connection", async () => {
    require("../capabilities/bookings")
    const { getCapability } = require("../registry")
    const booking = {
      id: "bk_1", reference: "BK-1", status: "confirmed", starts_at: new Date(), ends_at: new Date(), currency_code: "bhd", price: 10, deposit_amount: 0, paid_amount: 0,
      guest: { name: "Layla QA", email: "layla@example.com", phone: "+97336000002" }, customer_note: null,
    }
    const container = { resolve: (k: string) => (k === BOOKING_MODULE ? { listAndCountBookings: async () => [[booking], 1] } : {}) }
    const ai = { type: "api_client", id: "apic_1", scopes: ["bookings:read"], memberships: { ten_1: "manager" }, platformAdmin: false }
    const out = await getCapability("bookings.list").handler({ container, tenantId: "ten_1", actor: ai } as any, { limit: 20, offset: 0 })
    const guest = out.bookings[0].customer
    expect(guest?.name ?? null).toBeNull()
    expect(guest?.email ?? null).toBeNull()
    expect(guest?.phone ?? null).toBeNull()
  })
})
