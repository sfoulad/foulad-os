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
 * Key: scheme + host + port + base path (/<address>) + path + the exact query string + locale + currency + build
 * (deploy version id) + Core's cache_version (which includes the public website URL) + publishable key. Canonical and
 * hreflang links are built from the request origin (or the website URL) and the raw path and query, so every input
 * they use is in the key. Nothing is shared across businesses, domains, addresses, schemes, ports or deploys.
 */
import type { MiddlewareHandler } from "hono"
import { Obs, STALE_IF_ERROR_S } from "./edge"
import type { Env, KeyHints } from "./medusa"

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
/** Accepted values: anything else bypasses the cache (no unbounded key space from arbitrary values). */
const VALUES: Record<string, (v: string) => boolean> = {
  lang: (v) => v === "en" || v === "ar",
  sort: (v) => v === "newest" || v === "price_low" || v === "price_high",
  category: (v) => /^pcat_[0-9A-Za-z]{1,64}$/.test(v),
  variant: (v) => /^variant_[0-9A-Za-z_]{1,64}$/.test(v),
}
/** Cookies that do not make a page personal. Anything else (any fos_*, sedra_* or unknown cookie) bypasses. */
const NEUTRAL_COOKIES = /^(__cf_bm|cf_clearance|_cfuvid)$/
const LOCALES = new Set(["en", "ar"])

/**
 * `query` is the query string as received, which must already be in canonical form (pages render it into canonical
 * links, so the key and the page always agree).
 */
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
    if (!VALUES[k]?.(v)) return { cacheable: false, reason: "query" }
    seen.add(k)
  }
  // Only the canonical form is cached: parameters sorted by name, encoded the standard way, no stray "&", "=" or
  // percent-encoded names. Any other spelling of the same page is served uncached, so it cannot create extra keys.
  params.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  const canonical = new URLSearchParams(params).toString()
  if (search.replace(/^\?/, "") !== canonical) return { cacheable: false, reason: "query-form" }
  return { cacheable: true, query: canonical }
}

export type HtmlKeyParts = { scheme: string; host: string; port: string; base: string; path: string; query: string; locale: string; currency: string; build: string; version: string; pk: string }

export function htmlCanonicalKey(k: HtmlKeyParts) {
  return JSON.stringify(["sf-html-v2", k.scheme, k.host.toLowerCase(), k.port, k.base, k.path, k.query, k.locale, k.currency, k.build, k.version, k.pk])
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

type Store = { tenant(): Promise<any>; hints?: KeyHints }
type HtmlCacheDeps = {
  /** The request's Store client (shared with the page, so the tenant read is reused). */
  store: (c: any) => Store
  /** Renders the same request again (background refresh). */
  refetch: (req: Request, env: Env, ctx: any) => Response | Promise<Response>
}

/**
 * The HTML cache middleware. The tenant is read first (usually an edge hit) for Core's cache_version, which then keys
 * the page and every Store API read made while rendering it, so a catalog, price, website or settings change gives
 * new keys everywhere at once.
 */
export function htmlCache(deps: HtmlCacheDeps): MiddlewareHandler<{ Bindings: Env }> {
  return async (c, next) => {
    const env = c.env
    if (env.HTML_CACHE !== "1" || env.EDGE_CACHE === "0") return next()
    const obs = env.OBS
    const url = new URL(c.req.url)
    const verdict = classifyRequest(c.req.method, url.pathname, url.search, c.req.header("cookie") ?? null, c.req.header("authorization") ?? null)
    if (!verdict.cacheable) {
      if (obs) obs.html = { status: "bypass", reason: verdict.reason }
      return next()
    }
    const store = deps.store(c)
    const tenant = await store.tenant()
    const version = typeof tenant?.cache_version === "string" && tenant.cache_version ? tenant.cache_version : null
    if (!version) {
      if (obs) obs.html = { status: "bypass", reason: "no-version" }
      return next()
    }
    const h: KeyHints = { host: url.hostname.toLowerCase(), base: env.BASE_PATH ?? "", locale: "default", currency: "default", ...store.hints, version }
    store.hints = h
    const keyUrl = await htmlKeyUrl({ scheme: url.protocol, host: h.host, port: url.port, base: h.base, path: url.pathname, query: verdict.query, locale: h.locale, currency: h.currency, build: env.CF_VERSION_METADATA?.id ?? RENDERER_VERSION, version, pk: env.PUBLISHABLE_KEY })
    let cache: Cache | null = null
    try { cache = (globalThis as any).caches?.default ?? null } catch {}
    if (!cache) {
      if (obs) obs.html = { status: "bypass", reason: "no-cache-api" }
      return next()
    }
    const entry = env.HTML_REVALIDATE ? null : await cache.match(keyUrl).then(fromStored).catch(() => null)
    const state = entry ? ageState(entry, Date.now()) : "expired"
    const serve = (status: "hit" | "stale" | "stale-if-error") => {
      if (obs) obs.html = { status }
      return c.html(entry!.body, 200)
    }
    if (entry && state === "fresh") return serve("hit")
    if (entry && state === "stale" && obs?.canDefer) {
      // Refresh in the background with the same anonymous request; the shopper gets the stored page now.
      const bg = new Obs(c.executionCtx as any)
      obs.waitUntil(Promise.resolve(deps.refetch(new Request(c.req.url, { headers: c.req.raw.headers }), { ...env, OBS: bg, HTML_REVALIDATE: true }, c.executionCtx)).then((r) => r.body?.cancel()).catch(() => undefined))
      return serve("stale")
    }
    await next()
    const res = c.res
    if (storableResponse(res)) {
      const body = await res.clone().text()
      if (obs) obs.html = { status: "miss" }
      const put = cache.put(keyUrl, toStored(body, Date.now())).catch(() => undefined)
      if (obs) obs.waitUntil(put)
      else await put
    } else if (entry && res.status >= 500) {
      // Core failing while rendering: the last anonymous page is better than an error (up to the stale-if-error window).
      c.res = undefined as any
      c.res = serve("stale-if-error")
    } else if (obs) obs.html = { status: "bypass", reason: res.headers.has("set-cookie") ? "set-cookie" : `response-${res.status}` }
  }
}
