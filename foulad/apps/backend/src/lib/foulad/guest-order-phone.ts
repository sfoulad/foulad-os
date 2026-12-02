import { parsePhoneNumberFromString } from "libphonenumber-js/max"

/**
 * Whether the phone stored on a guest order (shipping or contact address, free text) is the verified number `e164`
 * (D15 guest-order claim). The stored text is normalised with the order's own country (ISO 3166-1 alpha-2 on the address)
 * when it has no international prefix; the two E.164 values must be equal. Partial matches, other countries and
 * unparseable text never match.
 */
export function orderPhoneMatches(stored: string | null | undefined, addressCountry: string | null | undefined, e164: string): boolean {
  const raw = String(stored ?? "").trim()
  if (!raw) return false
  const country = /^[a-zA-Z]{2}$/.test(String(addressCountry ?? "")) ? (String(addressCountry).toUpperCase() as any) : undefined
  const compact = raw.replace(/^00/, "+")
  if (compact.replace(/[\s()-]/g, "") === e164) return true // already E.164 (also the fictional QA range, which libphonenumber may not validate)
  const p = parsePhoneNumberFromString(compact, country)
  return !!p && p.isValid() && p.number === e164
}
