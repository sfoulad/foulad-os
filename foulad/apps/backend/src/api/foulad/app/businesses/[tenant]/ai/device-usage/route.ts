import { z } from "zod"
import { appRoute } from "../../../../_route"
import { runCap } from "../../../../_cap"
import { DeviceUsageEvent, MAX_EVENTS_PER_CALL } from "../../../../../../../lib/foulad/apple-fm/device-usage"

/**
 * POST …/ai/device-usage { events: [{ task, locale, outcome, latency_ms, model, count? }], idempotency_key? } (operator)
 * — counts on-device AI usage apart from cloud usage; no text is accepted or stored (ai.device_usage.record).
 * Rate limited per IP and endpoint (30 per minute) and per person in the pipeline (writes: 30 per minute).
 */
export const POST = appRoute(
  { limit: 30, body: z.object({ events: z.array(DeviceUsageEvent).min(1).max(MAX_EVENTS_PER_CALL), idempotency_key: z.string().min(8).max(128).optional() }).strict() },
  async (req, b, ctx) => runCap(req, ctx, "ai.device_usage.record", { events: b.events }, { write: true, key: b.idempotency_key })
)

/** GET …/ai/device-usage?period=YYYY-MM — on-device usage counts for a month (ai.device_usage.summary). */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const p = (req.query as any).period
  return runCap(req, ctx, "ai.device_usage.summary", p ? { period: String(p) } : {})
})
