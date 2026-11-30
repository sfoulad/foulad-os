import { hubApp } from "./account"
/**
 * Free default website addresses: https://sedra.one/<address>/… (owner decision 2026-11-29).
 *
 * The sedra.one homepage worker forwards /<address>/… here through a service binding. We resolve the
 * address to the business, strip the prefix, run the normal storefront, then put the prefix back on
 * links, form actions, redirects and cookie paths. Pages run no JavaScript (CSP script-src 'none') and
 * cookies are HttpOnly and scoped to /<address>, so stores sharing the sedra.one origin stay apart.
 */
import type { Env } from "./medusa"

type Fetcher = { fetch: (req: Request, env: Env, ctx?: any) => Response | Promise<Response> }

const cache = new Map<string, { at: number; v: any }>()
const TTL = 60_000

async function resolve(env: Env, address: string) {
  const hit = cache.get(address)
  if (hit && Date.now() - hit.at < TTL) return hit.v
  const r = await fetch(`${env.MEDUSA_URL.replace(/\/$/, "")}/sedra/sites/resolve?address=${encodeURIComponent(address)}`, { signal: AbortSignal.timeout(3_000) })
  const v = r.ok ? await r.json().catch(() => null) : null
  if (cache.size > 2000) cache.clear()
  cache.set(address, { at: Date.now(), v })
  return v as null | { publishable_key: string; address: string; redirect_to: string | null }
}

const prefixed = (base: string, v: string | null) => (v && v.startsWith("/") && !v.startsWith("//") ? base + (v === "/" ? "" : v) || "/" : v)

class Prefix {
  constructor(private base: string, private attr: string) {}
  element(el: any) {
    const v = el.getAttribute(this.attr)
    const p = prefixed(this.base, v)
    if (p !== v) el.setAttribute(this.attr, p!)
  }
}

const hub = hubApp()

export async function handleAddress(app: Fetcher, req: Request, env: Env, ctx: any): Promise<Response | null> {
  if (!env.ROOT_HOST) return null
  const url = new URL(req.url)
  if (url.hostname !== env.ROOT_HOST) return null
  const [, first = ""] = url.pathname.split("/")
  // sedra.one/account: the central Sedra customer account (every store).
  if (first === "account") return hub.fetch(req, env, ctx)
  const address = first.toLowerCase()
  if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(address)) return new Response("Not found", { status: 404 })
  let site
  try {
    site = await resolve(env, address)
  } catch {
    // Backend unreachable or slow: a temporary condition, not a missing website.
    return new Response("Temporarily unavailable. Please try again. / غير متاح مؤقتًا. يرجى المحاولة مرة أخرى.", { status: 503, headers: { "retry-after": "30", "cache-control": "no-store", "content-type": "text/plain; charset=utf-8" } })
  }
  if (!site) {
    // Draft previews of internal test businesses: resolved privately with the preview token, never cached.
    const tok = url.searchParams.get("preview") ?? /(?:^|;\s*)fos_preview=([A-Za-z0-9_-]{10,200})/.exec(req.headers.get("cookie") ?? "")?.[1]
    if (tok && /^[A-Za-z0-9_-]{10,200}$/.test(tok)) {
      const r = await fetch(`${env.MEDUSA_URL.replace(/\/$/, "")}/sedra/sites/resolve?address=${encodeURIComponent(address)}&preview=${encodeURIComponent(tok)}`)
      site = r.ok ? await r.json().catch(() => null) : null
    }
  }
  if (!site?.publishable_key) return new Response("This website is not available.", { status: 404, headers: { "cache-control": "no-store" } })
  const rest = url.pathname.slice(first.length + 1)
  if (site.redirect_to || first !== address) {
    // Old address or different capitalisation: permanent redirect to the current address.
    return Response.redirect(`${site.redirect_to ?? `${url.origin}/${site.address}`}${rest}${url.search}`, 301)
  }
  const base = `/${site.address}`
  const inner = new URL(url)
  inner.pathname = rest || "/"
  const res = await app.fetch(new Request(inner, req), { ...env, PUBLISHABLE_KEY: site.publishable_key, BASE_PATH: base }, ctx)

  const headers = new Headers(res.headers)
  const loc = headers.get("location")
  if (loc) headers.set("location", prefixed(base, loc)!)
  const cookies = (res.headers as any).getSetCookie?.() ?? []
  if (cookies.length) {
    headers.delete("set-cookie")
    for (const c of cookies) headers.append("set-cookie", c.replace(/;\s*Path=\/(?=;|$)/i, `; Path=${base}`))
  }
  const out = new Response(res.body, { status: res.status, statusText: res.statusText, headers })
  if (!(headers.get("content-type") ?? "").includes("text/html")) return out
  return new HTMLRewriter()
    .on("a[href]", new Prefix(base, "href"))
    .on("link[href]", new Prefix(base, "href"))
    .on("form[action]", new Prefix(base, "action"))
    .on("img[src]", new Prefix(base, "src"))
    .transform(out)
}
