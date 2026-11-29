/**
 * Minimum-necessary disclosure for AI assistants and API clients (every actor that is not a person signed in to
 * the Sedra app). People's views are never changed by this module: callers apply it only when isPerson() is false.
 *
 * For assistants:
 *  - contact values (email, phone, customer_email, ...) are withheld, not masked; a has_<key> boolean says whether
 *    one exists (for example has_phone, has_email),
 *  - person names (first_name, last_name, full_name, recipient_name) are withheld,
 *  - addresses keep city / area / block / province / country only (see deliveryView "assistant" and assistantShipTo).
 * A capability that needs contact for its documented purpose must say so and require an explicit scope; none does
 * today. The per-capability table is in docs/address-intelligence.md.
 */
export const isPerson = (actor: any) => actor?.type === "user"

const CONTACT_KEY = /^(email|phone|customer_email|customer_phone|guest_email|guest_phone|contact_email|contact_phone)$/
const NAME_KEY = /^(first_name|last_name|full_name|recipient_name)$/

/** Deep copy with contact values replaced by null plus has_<key>, and person names replaced by null. */
export function withholdContact<T>(v: T): T {
  const walk = (o: any): any => {
    if (Array.isArray(o)) return o.map(walk)
    if (!o || typeof o !== "object" || o instanceof Date) return o
    const out: Record<string, any> = {}
    for (const [k, x] of Object.entries(o)) {
      if (CONTACT_KEY.test(k) && (typeof x === "string" || x === null)) {
        out[k] = null
        out[`has_${k}`] = typeof x === "string" && x.trim() !== ""
      } else if (NAME_KEY.test(k) && (typeof x === "string" || x === null)) {
        out[k] = null
      } else out[k] = walk(x)
    }
    return out
  }
  return walk(v)
}

/** An order's ship_to for assistants: same keys as the people's view, location at city/province level only. */
export function assistantShipTo(a: any) {
  if (!a) return null
  return {
    name: null, company: null, address_1: null, address_2: null, city: a.city ?? null, province: a.province ?? null, postal_code: null, country_code: a.country_code ?? null,
    phone: null, has_phone: !!(a.phone && String(a.phone).trim()), redacted: true,
  }
}
