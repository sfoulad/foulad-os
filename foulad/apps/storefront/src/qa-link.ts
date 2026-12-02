/** Worker-side helpers of the private QA storefront link (pure; used by address.ts). */
/**
 * Private QA storefront link (D15 qa mode; Core: lib/foulad/qa-link.ts). `?qa=<token>` (once, then a cookie) opens ONE test business that the
 * public resolver refuses. This Worker never verifies a token: Core does (signature, expiry, the business's test_business flag, and that the
 * token names exactly this address's business), so a forged, expired or foreign token resolves nothing. A QA response is never indexed or
 * cached. Real businesses resolve publicly first and never reach this path.
 */
export const QA_COOKIE = "fos_qa"
const QA_TOKEN = /^qa_[A-Za-z0-9_-]{60,300}$/
const QA_NO_INDEX = "noindex, nofollow, noarchive"

export function qaTokenOf(url: URL, cookieHeader: string | null): { token: string; fromQuery: boolean } | null {
  const q = url.searchParams.get("qa")
  if (q && QA_TOKEN.test(q)) return { token: q, fromQuery: true }
  const c = new RegExp(`(?:^|;\\s*)${QA_COOKIE}=([A-Za-z0-9_-]+)`).exec(cookieHeader ?? "")?.[1]
  return c && QA_TOKEN.test(c) ? { token: c, fromQuery: false } : null
}

/** Seconds the token still lives (read from its public payload; Core is the authority), at most 24 hours. */
export function qaCookieMaxAge(token: string, nowMs = Date.now()): number {
  try {
    const payload = token.slice(3, -43)
    const e = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")))?.e
    if (typeof e === "number") return Math.max(0, Math.min(24 * 3600, Math.floor(e - nowMs / 1000)))
  } catch { /* fall through */ }
  return 8 * 3600
}

/**
 * Private, never indexed, never cached. Referrer-Policy same-origin: the QA link never leaves sedra.one in a Referer, and
 * same-origin form POSTs keep a real Origin (no-referrer makes browsers send `Origin: null`, which the CSRF check refuses).
 */
export function qaPrivate(res: Response): Response {
  const h = new Headers(res.headers)
  h.set("x-robots-tag", QA_NO_INDEX)
  h.set("cache-control", "private, no-store")
  h.set("referrer-policy", "same-origin")
  h.delete("cdn-cache-control")
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h })
}
export const qaCookie = (token: string) => `${QA_COOKIE}=${token}; Path=/; Max-Age=${qaCookieMaxAge(token)}; HttpOnly; Secure; SameSite=Lax`
