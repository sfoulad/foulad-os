import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { AGENT_GOVERNANCE_MODULE } from "../../../modules/agent-governance"

/** GET /foulad/health — deep health check (DB + job heartbeat). /health stays Medusa's liveness probe. */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const started = Date.now()
  const out: any = { service: "foulad-os", version: (process.env.FOULAD_BUILD_SHA ?? process.env.RAILWAY_GIT_COMMIT_SHA ?? "dev").slice(0, 7), deployment: process.env.RAILWAY_DEPLOYMENT_ID?.slice(0, 8) ?? null, worker_mode: process.env.MEDUSA_WORKER_MODE ?? "shared" }
  try {
    const pg = (req.scope as any).resolve(ContainerRegistrationKeys.PG_CONNECTION)
    await pg.raw("select 1")
    out.database = "ok"
  } catch {
    out.database = "error"
  }
  try {
    const jobs = await (req.scope as any).resolve(AGENT_GOVERNANCE_MODULE).listJobRuns({}, { take: 20 })
    out.jobs = jobs.map((j: any) => ({ name: j.name, status: j.status, last_finished_at: j.last_finished_at }))
  } catch {
    out.jobs = "unavailable"
  }
  out.redis = process.env.REDIS_URL ? "configured" : "in-memory"
  out.memory_mb = Math.round(process.memoryUsage().rss / 1048576)
  out.uptime_s = Math.round(process.uptime())
  out.latency_ms = Date.now() - started
  res.status(out.database === "ok" ? 200 : 503).json(out)
}
