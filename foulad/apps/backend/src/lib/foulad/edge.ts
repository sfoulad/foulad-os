import { FouladError } from "./errors"

/**
 * Cloudflare edge provisioning for merchant websites (Cloudflare for SaaS on the platform zone).
 * Configured only when CLOUDFLARE_SAAS_ZONE_ID and CLOUDFLARE_SAAS_API_TOKEN are set; the token needs, on that
 * zone only: SSL and Certificates (edit), Workers Routes (edit), DNS (edit). Each hostname gets its own route
 * to the sites worker, so nothing else on the zone is affected. The free allowance is 100 custom hostnames;
 * SEDRA_CUSTOM_HOSTNAME_LIMIT (default 100) keeps Sedra inside it.
 */
const API = "https://api.cloudflare.com/client/v4"
export const edgeConfigured = () => !!(process.env.CLOUDFLARE_SAAS_ZONE_ID && process.env.CLOUDFLARE_SAAS_API_TOKEN)
export const SITES_WORKER = process.env.SEDRA_SITES_WORKER || "sedra-sites"
export const CUSTOM_HOSTNAME_LIMIT = Number(process.env.SEDRA_CUSTOM_HOSTNAME_LIMIT || 100)

async function cf(method: string, path: string, body?: unknown) {
  const r = await fetch(`${API}/zones/${process.env.CLOUDFLARE_SAAS_ZONE_ID}${path}`, {
    method, headers: { authorization: `Bearer ${process.env.CLOUDFLARE_SAAS_API_TOKEN}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10_000),
  })
  const j: any = await r.json().catch(() => ({}))
  if (!j.success) {
    const msg = (j.errors ?? []).map((e: any) => `${e.code}: ${e.message}`).join("; ") || `HTTP ${r.status}`
    throw new FouladError("conflict", `Edge provisioning failed (${msg})`, { reason: "edge_error", codes: (j.errors ?? []).map((e: any) => e.code) })
  }
  return j.result
}

async function ensureRoute(hostname: string) {
  const routes: any[] = await cf("GET", "/workers/routes")
  if (routes.some((r) => r.pattern === `${hostname}/*`)) return
  await cf("POST", "/workers/routes", { pattern: `${hostname}/*`, script: SITES_WORKER })
}
async function dropRoute(hostname: string) {
  const routes: any[] = await cf("GET", "/workers/routes")
  for (const r of routes.filter((x) => x.pattern === `${hostname}/*`)) await cf("DELETE", `/workers/routes/${r.id}`)
}

/** Custom domain: create (or read) the custom hostname and its route. Returns provider id and statuses. */
export async function provisionCustomHostname(hostname: string, existingRef: string | null, inUse: number) {
  let ch: any
  if (existingRef) ch = await cf("GET", `/custom_hostnames/${existingRef}`)
  else {
    if (inUse >= CUSTOM_HOSTNAME_LIMIT) throw new FouladError("conflict", "Sedra has reached its custom domain capacity", { reason: "custom_domain_capacity" })
    const found: any[] = await cf("GET", `/custom_hostnames?hostname=${encodeURIComponent(hostname)}`)
    ch = found[0] ?? (await cf("POST", "/custom_hostnames", { hostname, ssl: { method: "http", type: "dv", settings: { min_tls_version: "1.2" } } }))
  }
  await ensureRoute(hostname)
  return { provider_ref: ch.id as string, hostname_status: ch.status as string, ssl_status: (ch.ssl?.status as string) ?? null }
}

/** Sedra subdomain (name.sedra.one): proxied placeholder record plus its route. */
export async function provisionSubdomain(hostname: string) {
  const recs: any[] = await cf("GET", `/dns_records?name=${encodeURIComponent(hostname)}`)
  if (!recs.length) await cf("POST", "/dns_records", { type: "AAAA", name: hostname, content: "100::", proxied: true, comment: "Sedra merchant website" })
  else if (!recs.every((r) => r.comment === "Sedra merchant website")) throw new FouladError("conflict", "This name is already used on the platform", { reason: "dns_record_exists" })
  await ensureRoute(hostname)
  return { provider_ref: `dns:${hostname}`, hostname_status: "active", ssl_status: "active" }
}

export async function deprovision(hostname: string, ref: string | null) {
  await dropRoute(hostname)
  if (ref?.startsWith("dns:")) {
    const recs: any[] = await cf("GET", `/dns_records?name=${encodeURIComponent(hostname)}`)
    for (const r of recs.filter((x) => x.comment === "Sedra merchant website")) await cf("DELETE", `/dns_records/${r.id}`)
  } else if (ref) await cf("DELETE", `/custom_hostnames/${ref}`)
}
