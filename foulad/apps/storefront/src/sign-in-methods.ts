/**
 * Which sign-in methods to show a shopper (pure, unit-tested), from Core's GET /sedra/customer/auth/providers.
 * Core is the authority: a method is shown only when its boolean is true (Core sets it only when the method works
 * for real shoppers, or for test-only methods in local development) and, when Core sends `methods.<m>`, that detail
 * does not say the method is off. Anything missing or malformed, or a failed request, shows nothing: never assume a
 * method works.
 */
export type Offered = { email: boolean; apple: boolean; google: boolean; phone: boolean }
export const NONE: Offered = { email: false, apple: false, google: false, phone: false }

export function offeredMethods(p: unknown): Offered {
  if (!p || typeof p !== "object") return { ...NONE }
  const r = p as Record<string, any>
  const one = (m: keyof Offered) => {
    if (r[m] !== true) return false
    const d = r.methods?.[m]
    return !(d && typeof d === "object" && (d.available === false || d.status === "off"))
  }
  return { email: one("email"), apple: one("apple"), google: one("google"), phone: one("phone") }
}
