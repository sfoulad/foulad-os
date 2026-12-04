import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { FouladError, REASON_USER_MESSAGE } from "../errors"

/**
 * Staff-assisted bookings (owner decision 2026-12-04, ADR 0019 offline amendment): a hold or confirmation made from the merchant side
 * (the Sedra app, an API credential, an AI connection) must name a customer who is ALREADY linked to this business. There is no guest
 * path for any actor: free-text guest details are refused, and a contact that does not resolve to a linked customer is refused.
 *
 * - `customer_id`: must be linked to this business (TenantScope.hasCustomer).
 * - `contact`: resolved by exactly the rule of `orders.create` (identifyStaffContact: a verified contact of a customer this business
 *   already has). Only a signed-in staff member may use it (requireStaffActor), as for orders.create.
 * - Every other outcome (nothing given, guest details, an unknown id, another business's customer, an unverified or ambiguous
 *   contact) is ONE refusal with an identical response, so the answer is never an oracle for who is a Sedra customer.
 * Walk-ins who are not yet customers of the business are out of scope: this module never creates a customer or a link.
 */
export type StaffBookingIdentity = {
  customer_id?: string | null
  contact?: { name?: string; email?: string; phone?: string } | null
  /** Deprecated free-text guest details: accepted by the schema so old clients get the reason, always refused. */
  guest?: unknown
}

/** Whether `customerId` is already a customer of this business. Loaded lazily: the link definitions need the module runtime, and the engine imports this file. */
export async function isLinkedCustomer(c: any, tenantId: string, customerId: string | null | undefined): Promise<boolean> {
  if (!customerId) return false
  const { TenantScope } = require("../scope") as typeof import("../scope")
  return TenantScope.hasCustomer(c, tenantId, customerId)
}

/** 409 conflict, details.reason "customer_identification_required", en/ar message. Always identical. */
export const customerIdentificationRequired = () =>
  new FouladError("conflict", REASON_USER_MESSAGE.customer_identification_required.en, { reason: "customer_identification_required" }, { ...REASON_USER_MESSAGE.customer_identification_required })

/** The contact path is for a signed-in staff member only (same rule as orders.create); the message names bookings. */
function requireStaffForContact(actor: { type?: string } | null | undefined) {
  if (actor?.type !== "user") {
    throw new FouladError("forbidden", "Only signed-in business staff can identify a customer by phone or email. Use customer_id for an existing customer of the business.", { reason: "staff_only" }, {
      en: "Only signed-in business staff can identify a customer by phone or email. Use a customer of this business instead.",
      ar: "يمكن لموظفي النشاط التجاري المسجّلين فقط تحديد العميل برقم الهاتف أو البريد الإلكتروني. استخدم عميلًا من عملاء هذا النشاط التجاري بدلًا من ذلك.",
    })
  }
}

/** The id of the already-linked customer the booking is for, or throws customer_identification_required. */
export async function resolveStaffBookingCustomer(
  c: any, tenantId: string, actor: { type?: string } | null | undefined, input: StaffBookingIdentity,
): Promise<string> {
  if (input.guest) throw customerIdentificationRequired()
  let selected: string | null = null
  if (input.customer_id) {
    if (!(await isLinkedCustomer(c, tenantId, input.customer_id))) throw customerIdentificationRequired()
    selected = input.customer_id
  }
  let matched: string | null = null
  if (input.contact) {
    requireStaffForContact(actor)
    try {
      const { identifyStaffContact } = require("../staff-identification") as typeof import("../staff-identification")
      const id = await identifyStaffContact(c, tenantId, input.contact)
      matched = id.identity === "customer" ? id.customer_id : null
    } catch (e) {
      // No phone and no email is simply no identified customer.
      if ((e as any)?.details?.reason === "staff_identification_required") throw customerIdentificationRequired()
      throw e
    }
    if (!matched) throw customerIdentificationRequired()
  }
  // Both given: they must name the same customer.
  if (selected && matched && selected !== matched) throw customerIdentificationRequired()
  const customerId = selected ?? matched
  if (!customerId) throw customerIdentificationRequired()
  return customerId
}

/**
 * Confirmation from the merchant side: the booking must belong to a customer who is (still) linked to this business. A hold made
 * before this rule (a legacy guest hold, no customer) is attached to the identified customer with a compare-and-set, so two requests
 * cannot race; without an identified customer it is refused. A booking that already has a customer never changes customer here:
 * naming a different one is refused. Returns the booking as it now stands.
 */
export async function assertStaffConfirmCustomer(c: any, tenantId: string, actor: { type?: string; id?: string } | null | undefined, booking: any, input: StaffBookingIdentity) {
  const given = !!(input.customer_id || input.contact || input.guest)
  if (booking.customer_id) {
    if (!(await isLinkedCustomer(c, tenantId, booking.customer_id))) throw customerIdentificationRequired()
    if (given && (await resolveStaffBookingCustomer(c, tenantId, actor, input)) !== booking.customer_id) throw customerIdentificationRequired()
    return booking
  }
  const customerId = await resolveStaffBookingCustomer(c, tenantId, actor, input)
  const { rows } = await c.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(
    `update foulad_booking set customer_id = ?, updated_at = now() where id = ? and tenant_id = ? and customer_id is null and deleted_at is null returning id`,
    [customerId, booking.id, tenantId])
  if (!rows?.length) throw customerIdentificationRequired()
  return { ...booking, customer_id: customerId }
}
