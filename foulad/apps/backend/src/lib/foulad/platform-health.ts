import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { AGENT_GOVERNANCE_MODULE } from "../../modules/agent-governance"

type Probe = { name: string; status: "ok" | "degraded" | "down" | "not_configured"; latency_ms?: number; detail?: string }

/** Public Sedra surfaces probed over HTTPS. Override with SEDRA_PROBE_URLS="name=url,name=url". */
function probeTargets(): Array<[string, string]> {
  const env = process.env.SEDRA_PROBE_URLS
  if (env) return env.split(",").map((p) => p.split("=") as [string, string]).filter(([n, u]) => n && u)
  return [
    ["mcp", "https://mcp.sedra.one/health"],
    ["website", "https://sedra.one/health"],
    ["developer_portal", "https://developers.sedra.one/"],
    ["storefront_midad", "https://midad.sedra.one/"],
    ["storefront_market", "https://market.sedra.one/"],
  ]
}

async function http(name: string, url: string): Promise<Probe> {
  const t = Date.now()
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(4000), headers: { "user-agent": "sedra-health/1" }, redirect: "manual" })
    const latency_ms = Date.now() - t
    return { name, status: r.status < 500 ? (latency_ms > 2500 ? "degraded" : "ok") : "down", latency_ms, detail: `HTTP ${r.status}` }
  } catch (e: any) {
    return { name, status: "down", latency_ms: Date.now() - t, detail: String(e?.name === "TimeoutError" ? "timeout" : e?.message ?? e).slice(0, 120) }
  }
}

async function database(container: any): Promise<Probe> {
  const t = Date.now()
  try {
    await container.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw("select 1")
    return { name: "postgres", status: "ok", latency_ms: Date.now() - t }
  } catch (e: any) {
    return { name: "postgres", status: "down", latency_ms: Date.now() - t, detail: String(e?.message ?? e).slice(0, 120) }
  }
}

async function redis(): Promise<Probe> {
  if (!process.env.REDIS_URL) return { name: "redis", status: "not_configured", detail: "in-memory event bus and cache" }
  const t = Date.now()
  let client: any
  try {
    const Redis = require("ioredis")
    client = new Redis(process.env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 0, connectTimeout: 3000, enableOfflineQueue: false })
    await client.connect()
    const pong = await client.ping()
    return { name: "redis", status: pong === "PONG" ? "ok" : "degraded", latency_ms: Date.now() - t }
  } catch (e: any) {
    return { name: "redis", status: "down", latency_ms: Date.now() - t, detail: String(e?.message ?? e).slice(0, 120) }
  } finally {
    try { client?.disconnect() } catch {}
  }
}

async function jobs(container: any): Promise<Probe> {
  try {
    const rows = await container.resolve(AGENT_GOVERNANCE_MODULE).listJobRuns({}, { take: 50 })
    const failed = rows.filter((j: any) => j.status === "failed").map((j: any) => j.name)
    return { name: "background_jobs", status: failed.length ? "degraded" : "ok", detail: failed.length ? `failed: ${failed.join(", ")}` : `${rows.length} jobs` }
  } catch (e: any) {
    return { name: "background_jobs", status: "down", detail: String(e?.message ?? e).slice(0, 120) }
  }
}

let cache: { at: number; value: any } | null = null

/** Per-service health for super admins. Cached for 30 s so the app can refresh freely. */
export async function platformHealth(container: any) {
  if (cache && Date.now() - cache.at < 30_000) return { ...cache.value, cached: true }
  const probes = await Promise.all([database(container), redis(), jobs(container), ...probeTargets().map(([n, u]) => http(n, u))])
  const value = {
    checked_at: new Date().toISOString(),
    overall: probes.some((p) => p.status === "down") ? "down" : probes.some((p) => p.status === "degraded") ? "degraded" : "ok",
    backend: {
      version: (process.env.FOULAD_BUILD_SHA ?? process.env.RAILWAY_GIT_COMMIT_SHA ?? "dev").slice(0, 7),
      uptime_s: Math.round(process.uptime()), memory_mb: Math.round(process.memoryUsage().rss / 1048576),
      worker_mode: process.env.MEDUSA_WORKER_MODE ?? "shared", region: process.env.RAILWAY_REPLICA_REGION ?? null,
    },
    services: probes,
  }
  cache = { at: Date.now(), value }
  return { ...value, cached: false }
}
