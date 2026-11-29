import { Modules } from "@medusajs/framework/utils"

/** Short-lived counters and markers in the shared cache (Redis), with an in-process fallback for local runs. */
type C = any
const memory = new Map<string, { v: string; exp: number }>()
export async function kvGet(c: C, key: string) {
  try { const v = await c.resolve(Modules.CACHE).get(key); if (v !== null && v !== undefined) return v } catch {}
  const m = memory.get(key)
  return m && m.exp > Date.now() ? JSON.parse(m.v) : null
}
export async function kvSet(c: C, key: string, value: any, ttlS: number) {
  try { await c.resolve(Modules.CACHE).set(key, value, ttlS); return } catch {}
  memory.set(key, { v: JSON.stringify(value), exp: Date.now() + ttlS * 1000 })
}
export async function kvDel(c: C, key: string) {
  try { await c.resolve(Modules.CACHE).invalidate(key) } catch {}
  memory.delete(key)
}
/** Fixed-window counter: returns the new count. */
export async function kvIncr(c: C, key: string, ttlS: number) {
  const cur = (await kvGet(c, key)) as { n: number; exp: number } | null
  const exp = cur?.exp && cur.exp > Date.now() ? cur.exp : Date.now() + ttlS * 1000
  const n = (cur?.exp && cur.exp > Date.now() ? cur.n : 0) + 1
  await kvSet(c, key, { n, exp }, Math.max(1, Math.ceil((exp - Date.now()) / 1000)))
  return n
}
export async function kvCount(c: C, key: string) {
  const cur = (await kvGet(c, key)) as { n: number; exp: number } | null
  return cur && cur.exp > Date.now() ? cur.n : 0
}
