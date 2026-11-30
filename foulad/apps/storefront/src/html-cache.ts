/**
 * Anonymous HTML cache (AR-03 phase B). Development only: off unless HTML_CACHE=1, and reviewed before production.
 *
 * A page is cached only when ALL of these hold:
 * - the request is a GET for an allow-listed public page (home, product list, product, website page, search form),
 *   with only that page's allow-listed query parameters, each at most once;
 * - the request carries no Authorization header and no cookie other than a valid `fos_lang` and Cloudflare's own
 *   bot cookies (so no session, customer, cart, preview, recent-search or order cookie);
 * - Core gave the business a `cache_version` (see the backend's storefront-cache-version.ts);
 * - the rendered response is a 200 text/html without Set-Cookie.
 * Account, cart, checkout, order, sign-in, language switch, search results (`q`), previews and every other route are
 * never cached, because they are not on the allow-list.
 *
 * Key: host + base path (/<address>) + path + normalised query + locale + currency + build (deploy version id) +
 * Core's cache_version + publishable key. Nothing is shared across businesses, domains, addresses or deploys.
 */
import { STALE_IF_ERROR_S } from "./edge"

/** Seconds a page is fresh, then served once more while it refreshes. */
export const HTML_FRESH_S = 30
export const HTML_SWR_S = 30
/** Renderer version used when no deploy version id is bound (local and tests). Bump when HTML changes shape. */
export const RENDERER_VERSION = "html-1"
const MAX_BYTES = 2_000_000

/** Allow-listed public pages and the query parameters each may carry. */
const PAGES: Array<[RegExp, string[]]> = [
  [/^\/$/, ["lang"]],
  [/^\/products$/, ["lang", "category", "sort"]],
  [/^\/products\/[^/]+$/, ["lang", "variant"]],
  [/^\/pages\/[^/]+$/, ["lang"]],
  [/^\/search$/, ["lang"]],
]
/** Cookies that do not make a page personal. Anything else (any fos_*, sedra_* or unknown cookie) bypasses. */
const NEUTRAL_COOKIES = /^(__cf_bm|cf_clearance|_cfuvid)$/
const LOCALES = new Set(["en", "ar"])

export type Verdict = { cacheable: true; query: string } | { cacheable: false; reason: string }

/** Whether a request may be answered from (and stored in) the HTML cache. `path` is the path inside the store. */
export function classifyRequest(method: string, path: string, search: string, cookieHeader: string | null, authorization: string | null): Verdict {
  if (method !== "GET") return { cacheable: false, reason: "method" }
  if (authorization) return { cacheable: false, reason: "authorization" }
  const page = PAGES.find(([re]) => re.test(path))
  if (!page) return { cacheable: false, reason: "route" }
  for (const part of (cookieHeader ?? "").split(";")) {
    const i = part.indexOf("=")
    const name = (i < 0 ? part : part.slice(0, i)).trim()
    if (!name || NEUTRAL_COOKIES.test(name)) continue
    if (name === "fos_lang" && LOCALES.has(part.slice(i + 1).trim())) continue
    return { cacheable: false, reason: "cookie" }
  }
  const params = [...new URLSearchParams(search)]
  const seen = new Set<string>()
  for (const [k, v] of params) {
    if (!page[1].includes(k)) return { cacheable: false, reason: "query" }
    if (seen.has(k)) return { cacheable: false, reason: "query" }
    if (k === "lang" && !LOCALES.has(v)) return { cacheable: false, reason: "query" }
    if (v.length > 200) return { cacheable: false, reason: "query" }
    seen.add(k)
  }
  params.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  return { cacheable: true, query: new URLSearchParams(params).toString() }
}

export type HtmlKeyParts = { host: string; base: string; path: string; query: string; locale: string; currency: string; build: string; version: string; pk: string }

export function htmlCanonicalKey(k: HtmlKeyParts) {
  return JSON.stringify(["sf-html-v1", k.host.toLowerCase(), k.base, k.path, k.query, k.locale, k.currency, k.build, k.version, k.pk])
}

export async function htmlKeyUrl(k: HtmlKeyParts) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(htmlCanonicalKey(k)))
  const hex = [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("")
  return `https://${k.host.toLowerCase()}/__sedra-html/v1/${hex}`
}

/** Whether a rendered page may be stored. */
export function storableResponse(res: Response) {
  if (res.status !== 200) return false
  if (!(res.headers.get("content-type") ?? "").includes("text/html")) return false
  if (res.headers.has("set-cookie")) return false
  if (((res.headers as any).getSetCookie?.() ?? []).length) return false
  const len = Number(res.headers.get("content-length") ?? 0)
  return !(len && len > MAX_BYTES)
}

export type HtmlEntry = { body: string; storedAt: number; fresh: number; swr: number }

export function toStored(body: string, storedAt: number): Response {
  return new Response(body, {
    headers: {
      "content-type": "text/html; charset=UTF-8",
      // Only for the Cache API's own retention; shoppers never see this header.
      "cache-control": `public, max-age=${HTML_FRESH_S + HTML_SWR_S + STALE_IF_ERROR_S}`,
      "x-sedra-stored-at": String(storedAt), "x-sedra-fresh": String(HTML_FRESH_S), "x-sedra-swr": String(HTML_SWR_S),
    },
  })
}

export async function fromStored(res: Response | undefined): Promise<HtmlEntry | null> {
  if (!res) return null
  const storedAt = Number(res.headers.get("x-sedra-stored-at"))
  if (!storedAt) return null
  return { body: await res.text(), storedAt, fresh: Number(res.headers.get("x-sedra-fresh")), swr: Number(res.headers.get("x-sedra-swr")) }
}

export function ageState(e: HtmlEntry, now: number): "fresh" | "stale" | "expired" {
  const age = now - e.storedAt
  if (age < e.fresh * 1000) return "fresh"
  if (age < (e.fresh + e.swr) * 1000) return "stale"
  return "expired"
}

/** What shoppers receive for any page, cached or not: no shared cache may store it; the content varies by cookie. */
export const CLIENT_HEADERS = { "cache-control": "private, no-store", vary: "Cookie" }
