import { parsePhoneNumberFromString } from "libphonenumber-js/max"
import { FouladError } from "../errors"

/**
 * Countries where Sedra sends shopper sign-in SMS (owner decision 2026-11-30). Every other country is refused by
 * Core before anything is sent (`phone_country_not_supported`). The Firebase SMS region policy should hold the same
 * allowlist (owner checklist), so a client that reaches Firebase directly is refused there too.
 *
 * `price_usd`: Identity Platform price per SMS sent, read on 2026-11-30 from
 * https://cloud.google.com/identity-platform/pricing ("For phone authentication and multi-factor authentication").
 * The same page states: "The first ten SMS that you send per day are not billed." Used only for ESTIMATES in the
 * platform-admin view; Google's billing is authoritative. Recheck before changing limits.
 */
export const SMS_PRICES_CHECKED_AT = "2026-11-30"
export const SMS_PRICES_SOURCE = "https://cloud.google.com/identity-platform/pricing"
export const SMS_FREE_PER_DAY_NOTE = "Google's price list states that the first ten SMS sent per day are not billed (project-wide, phone and multi-factor authentication)."

export type PhoneCountry = { iso2: string; dial_code: string; name: { en: string; ar: string }; price_usd: number }
export const PHONE_COUNTRIES: PhoneCountry[] = [
  { iso2: "BH", dial_code: "+973", name: { en: "Bahrain", ar: "البحرين" }, price_usd: 0.04 },
  { iso2: "SA", dial_code: "+966", name: { en: "Saudi Arabia", ar: "السعودية" }, price_usd: 0.18 },
  { iso2: "AE", dial_code: "+971", name: { en: "United Arab Emirates", ar: "الإمارات" }, price_usd: 0.09 },
  { iso2: "KW", dial_code: "+965", name: { en: "Kuwait", ar: "الكويت" }, price_usd: 0.22 },
  { iso2: "QA", dial_code: "+974", name: { en: "Qatar", ar: "قطر" }, price_usd: 0.19 },
  { iso2: "OM", dial_code: "+968", name: { en: "Oman", ar: "عُمان" }, price_usd: 0.11 },
]
export const DEFAULT_PHONE_COUNTRY = "BH"
const BY_ISO = new Map(PHONE_COUNTRIES.map((c) => [c.iso2, c]))
export const phoneCountry = (iso2?: string | null) => (iso2 ? BY_ISO.get(String(iso2).toUpperCase()) ?? null : null)

/**
 * Firebase test numbers live in the fictional +1 NXX 555-01XX range (owner checklist: no other test numbers in the
 * Firebase project). Such a number never receives an SMS: Firebase answers with the configured fixed code.
 */
export const FICTIONAL_TEST_NUMBER = /^\+1[2-9]\d{2}55501\d{2}$/

/**
 * The test numbers Core may ask Firebase to "send" to: fictional AND listed in FIREBASE_TEST_PHONE_NUMBERS, which must
 * mirror the numbers configured in the Firebase console (owner checklist step 4). A fictional number that is NOT
 * configured in Firebase would be a real send (to a US number, outside the budget), so an unlisted fictional number
 * is refused before anything is sent (security review of #80, finding 5).
 */
export function configuredTestNumber(e164: string, env: Record<string, string | undefined> = process.env) {
  const n = String(e164 ?? "").replace(/[\s()-]/g, "")
  if (!FICTIONAL_TEST_NUMBER.test(n)) return false
  return String(env.FIREBASE_TEST_PHONE_NUMBERS ?? "").split(",").map((x) => x.trim().replace(/[\s()-]/g, "")).includes(n)
}

export type ParsedPhone = { e164: string; country: string; test_number: boolean }

/**
 * Parses a shopper's number. `defaultCountry` lets a shopper type a local number ("36001234" with BH). Refuses
 * invalid numbers, numbers that cannot receive SMS, and every country outside the allowlist. Fictional test numbers
 * are accepted only when configured (configuredTestNumber; they send no SMS) and marked `test_number`.
 */
export function parseShopperPhone(raw: string, defaultCountry?: string | null, env: Record<string, string | undefined> = process.env): ParsedPhone {
  const compact = String(raw ?? "").trim().replace(/[\s()-]/g, "")
  if (FICTIONAL_TEST_NUMBER.test(compact)) {
    if (!configuredTestNumber(compact, env)) throw new FouladError("invalid_input", "This test number is not configured", { reason: "test_number_not_configured" })
    return { e164: compact, country: "US", test_number: true }
  }
  const fallback = phoneCountry(defaultCountry)?.iso2
  const p = parsePhoneNumberFromString(String(raw ?? "").trim(), (fallback as any) || undefined)
  if (!p || !p.isValid()) throw new FouladError("invalid_input", "Enter a valid mobile number", { reason: "invalid_phone" })
  if (!p.country || !BY_ISO.has(p.country)) {
    throw new FouladError("invalid_input", "Phone sign-in is not available for this country", {
      reason: "phone_country_not_supported", country: p.country ?? null, supported: PHONE_COUNTRIES.map((c) => c.iso2),
    })
  }
  const type = p.getType()
  if (type && !["MOBILE", "FIXED_LINE_OR_MOBILE"].includes(type)) throw new FouladError("invalid_input", "Use a mobile number that can receive text messages", { reason: "not_a_mobile_number" })
  return { e164: p.number, country: p.country, test_number: false }
}

/**
 * The country preselected in the phone field. First supported value wins: an explicit choice, the storefront's
 * region country, the device or browser locale's region (ar-SA, en-AE), the Accept-Language header; else Bahrain.
 * Always overridable by the shopper.
 */
export function defaultPhoneCountry(hints: { country?: string | null; region?: string | null; locale?: string | null; acceptLanguage?: string | null }) {
  const fromLocale = (l?: string | null) => {
    for (const part of String(l ?? "").split(",")) {
      const m = part.trim().match(/^[a-z]{2,3}[-_]([A-Za-z]{2})\b/)
      if (m && phoneCountry(m[1])) return m[1].toUpperCase()
    }
    return null
  }
  return phoneCountry(hints.country)?.iso2 ?? phoneCountry(hints.region)?.iso2 ?? fromLocale(hints.locale) ?? fromLocale(hints.acceptLanguage) ?? DEFAULT_PHONE_COUNTRY
}

/** SMS language: Firebase localizes the code message from the X-Firebase-Locale header (Arabic or English). */
export const smsLocale = (locale?: string | null): "ar" | "en" => (String(locale ?? "").toLowerCase().startsWith("ar") ? "ar" : "en")
