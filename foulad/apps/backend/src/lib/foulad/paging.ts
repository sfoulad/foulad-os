import { FouladError } from "./errors"

/** Shared list conventions for admin APIs: limit 1-100 (default 50), opaque cursors, explicit sort fields. */
export function limitOf(q: any, def = 50) {
  return Math.min(Math.max(Number(q?.limit ?? def) || def, 1), 100)
}

/** Offset cursor (stable for sorted lists that do not change during paging). */
export function offsetFrom(q: any) {
  if (!q?.cursor) return 0
  const n = Number(Buffer.from(String(q.cursor), "base64url").toString())
  if (!Number.isInteger(n) || n < 0) throw new FouladError("invalid_input", "Invalid cursor")
  return n
}
export const nextOffsetCursor = (offset: number, got: number, total: number) =>
  offset + got < total ? Buffer.from(String(offset + got)).toString("base64url") : null

/** Time cursor for newest-first feeds (audit, notifications). */
export function beforeFrom(q: any): Date | null {
  if (!q?.cursor) return null
  const d = new Date(Buffer.from(String(q.cursor), "base64url").toString())
  if (isNaN(d.getTime())) throw new FouladError("invalid_input", "Invalid cursor")
  return d
}
export const nextTimeCursor = (rows: any[], limit: number) =>
  rows.length > limit && rows[limit - 1] ? Buffer.from(new Date(rows[limit - 1].created_at).toISOString()).toString("base64url") : null

/** sort=field or sort=-field, restricted to an allow-list. Returns a MedusaService order object. */
export function sortOf(q: any, allowed: string[], def: string) {
  const raw = String(q?.sort ?? def)
  const desc = raw.startsWith("-")
  const field = desc ? raw.slice(1) : raw
  if (!allowed.includes(field)) throw new FouladError("invalid_input", `sort must be one of ${allowed.map((f) => `${f}, -${f}`).join(", ")}`)
  return { [field]: desc ? "DESC" : "ASC" } as Record<string, "ASC" | "DESC">
}

/** from/to query params (ISO 8601). Defaults to the last `days` days. */
export function periodOf(q: any, days = 30) {
  const to = q?.to ? new Date(String(q.to)) : new Date()
  const from = q?.from ? new Date(String(q.from)) : new Date(to.getTime() - days * 864e5)
  if (isNaN(from.getTime()) || isNaN(to.getTime()) || from >= to) throw new FouladError("invalid_input", "from/to must be ISO dates with from < to")
  if (to.getTime() - from.getTime() > 366 * 864e5) throw new FouladError("invalid_input", "Period can be at most 366 days")
  return { from, to }
}
