import { TENANT_MODULE } from "../../modules/tenant"

/**
 * Read-only status of business domains: DNS (via Cloudflare DNS-over-HTTPS) and HTTPS reachability with a
 * valid certificate. Provisioning and ownership verification are handled by the website/domain module.
 */
type Status = { host: string; tenant_id: string; handle: string; dns: "resolves" | "no_records" | "error"; records: string[]; https: "ok" | "error"; http_status?: number; detail?: string; checked_at: string }
let cache: { at: number; rows: Status[] } | null = null

async function dns(host: string) {
  const out: string[] = []
  for (const type of ["CNAME", "A", "AAAA"]) {
    const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(4000) })
    const j: any = await r.json()
    for (const a of j.Answer ?? []) out.push(`${type} ${a.data}`)
  }
  return out
}

export async function domainStatuses(container: any, refresh = false): Promise<Status[]> {
  if (!refresh && cache && Date.now() - cache.at < 10 * 60_000) return cache.rows
  const tenants = await container.resolve(TENANT_MODULE).listTenants({}, { take: 1000, select: ["id", "handle", "domains"] })
  const hosts = tenants.flatMap((t: any) => (t.domains?.hosts ?? []).map((h: string) => ({ host: String(h).toLowerCase(), t })))
  const rows = await Promise.all(hosts.slice(0, 200).map(async ({ host, t }: any): Promise<Status> => {
    const base: any = { host, tenant_id: t.id, handle: t.handle, checked_at: new Date().toISOString() }
    let records: string[] = []
    try { records = await dns(host); base.dns = records.length ? "resolves" : "no_records" } catch { base.dns = "error" }
    base.records = records
    try {
      const r = await fetch(`https://${host}/`, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(5000) })
      base.https = "ok"; base.http_status = r.status
    } catch (e: any) { base.https = "error"; base.detail = String(e?.cause?.code ?? e?.message ?? e).slice(0, 120) }
    return base
  }))
  cache = { at: Date.now(), rows }
  return rows
}
