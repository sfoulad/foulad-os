import { ContainerRegistrationKeys, generateEntityId } from "@medusajs/framework/utils"
import { z } from "zod"
import { MODEL_AVAILABILITY, ROUTING_TASKS } from "./routing"

/**
 * On-device AI usage telemetry (spec D7; docs/contracts/apple-fm.md). Same pattern as the cloud usage ledger
 * (native-ai/ledger.ts: a store interface with a Postgres and an in-memory implementation), but its own table
 * (foulad_ai_device_usage) with provider "apple_on_device" and no cost, so it is counted apart from cloud usage
 * by construction: no credit, ceiling or cloud total reads it.
 *
 * Privacy: events carry closed enums and a latency number only. There is no field for a prompt, an output, a
 * product, a customer or any free text, and the latency is stored as a bucket.
 */
export const DEVICE_PROVIDER = "apple_on_device"
export const DEVICE_OUTCOMES = ["completed", "validated", "rejected_by_validation", "fallback_template", "fallback_cloud", "cancelled", "failed", "unavailable"] as const
export const LATENCY_BUCKETS = ["lt_500ms", "500ms_1s", "1s_2s", "2s_5s", "5s_10s", "gte_10s"] as const
export const MAX_EVENTS_PER_CALL = 50
export const MAX_COUNT_PER_EVENT = 20

export const DeviceUsageEvent = z.object({
  task: z.enum(ROUTING_TASKS),
  locale: z.enum(["en", "ar"]),
  outcome: z.enum(DEVICE_OUTCOMES),
  latency_ms: z.number().int().min(0).max(600_000),
  /** On-device model availability as the app saw it (SystemLanguageModel.availability). */
  model: z.enum(MODEL_AVAILABILITY),
  /** Identical events pre-aggregated by the app (default 1). */
  count: z.number().int().min(1).max(MAX_COUNT_PER_EVENT).default(1),
}).strict()
export type DeviceUsageEventT = z.infer<typeof DeviceUsageEvent>

export function latencyBucket(ms: number): (typeof LATENCY_BUCKETS)[number] {
  return ms < 500 ? "lt_500ms" : ms < 1000 ? "500ms_1s" : ms < 2000 ? "1s_2s" : ms < 5000 ? "2s_5s" : ms < 10_000 ? "5s_10s" : "gte_10s"
}

export type UsageKey = { tenant_id: string; day: string; period: string; provider: string; task: string; locale: string; outcome: string; latency_bucket: string; model_availability: string }
export type UsageRow = UsageKey & { count: number }

/** Folds events into counter rows (one per day and dimension combination). */
export function aggregate(tenantId: string, events: DeviceUsageEventT[], now: Date): UsageRow[] {
  const day = now.toISOString().slice(0, 10)
  const m = new Map<string, UsageRow>()
  for (const e of events) {
    const k: UsageKey = { tenant_id: tenantId, day, period: day.slice(0, 7), provider: DEVICE_PROVIDER, task: e.task, locale: e.locale, outcome: e.outcome, latency_bucket: latencyBucket(e.latency_ms), model_availability: e.model }
    const id = JSON.stringify(k)
    const row = m.get(id) ?? { ...k, count: 0 }
    row.count += e.count ?? 1
    m.set(id, row)
  }
  return [...m.values()]
}

export type UsageSummary = { provider: string; period: string; total: number; by_task: Record<string, number>; by_outcome: Record<string, number>; by_locale: Record<string, number>; by_latency: Record<string, number>; by_model_availability: Record<string, number> }

export function summarize(period: string, rows: UsageRow[]): UsageSummary {
  const s: UsageSummary = { provider: DEVICE_PROVIDER, period, total: 0, by_task: {}, by_outcome: {}, by_locale: {}, by_latency: {}, by_model_availability: {} }
  const add = (o: Record<string, number>, k: string, n: number) => { o[k] = (o[k] ?? 0) + n }
  for (const r of rows) {
    s.total += r.count
    add(s.by_task, r.task, r.count); add(s.by_outcome, r.outcome, r.count); add(s.by_locale, r.locale, r.count)
    add(s.by_latency, r.latency_bucket, r.count); add(s.by_model_availability, r.model_availability, r.count)
  }
  return s
}

export interface DeviceUsageStore {
  /** Adds the rows' counts (atomic per row: concurrent recorders never lose a count). */
  add(rows: UsageRow[]): Promise<void>
  rows(period: string, tenantId: string): Promise<UsageRow[]>
}

export class PgDeviceUsageStore implements DeviceUsageStore {
  constructor(private c: any) {}
  private get pg() { return this.c.resolve(ContainerRegistrationKeys.PG_CONNECTION) }
  async add(rows: UsageRow[]) {
    for (const r of rows) {
      await this.pg.raw(
        `insert into "foulad_ai_device_usage" (id, tenant_id, day, period, provider, task, locale, outcome, latency_bucket, model_availability, count, created_at, updated_at)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, now(), now())
         on conflict (tenant_id, day, provider, task, locale, outcome, latency_bucket, model_availability) where deleted_at is null
         do update set count = "foulad_ai_device_usage".count + excluded.count, updated_at = now()`,
        [generateEntityId(undefined, "aidu"), r.tenant_id, r.day, r.period, r.provider, r.task, r.locale, r.outcome, r.latency_bucket, r.model_availability, r.count]
      )
    }
  }
  async rows(period: string, tenantId: string): Promise<UsageRow[]> {
    const { rows } = await this.pg.raw(`select tenant_id, day, period, provider, task, locale, outcome, latency_bucket, model_availability, count from "foulad_ai_device_usage" where period = ? and tenant_id = ? and deleted_at is null`, [period, tenantId])
    return rows.map((r: any) => ({ ...r, count: Number(r.count) }))
  }
}

/** In-memory store for unit tests (same semantics). */
export class MemoryDeviceUsageStore implements DeviceUsageStore {
  data: UsageRow[] = []
  async add(rows: UsageRow[]) {
    for (const r of rows) {
      const { count, ...k } = r
      const hit = this.data.find((x) => (Object.keys(k) as Array<keyof UsageKey>).every((f) => x[f] === k[f]))
      if (hit) hit.count += count
      else this.data.push({ ...r })
    }
  }
  async rows(period: string, tenantId: string) { return this.data.filter((r) => r.period === period && r.tenant_id === tenantId).map((r) => ({ ...r })) }
}

/** Container key a test can register a store under (same approach as the cloud ledger). */
export const DEVICE_USAGE_STORE_KEY = "sedraDeviceUsageStore"
export function deviceUsageStoreOf(c: any): DeviceUsageStore {
  let s: DeviceUsageStore | null = null
  try { s = c.resolve(DEVICE_USAGE_STORE_KEY) ?? null } catch { /* not registered */ }
  return s ?? new PgDeviceUsageStore(c)
}
