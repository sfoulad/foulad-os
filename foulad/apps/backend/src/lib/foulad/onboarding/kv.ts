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

/* ---------------------------------------------------------------- serialized updates */

const local = new Map<string, Promise<unknown>>()
/** Process-local mutex, used only when the locking module cannot be resolved (unit tests, broken setups). */
async function localLock<T>(key: string, job: () => Promise<T>): Promise<T> {
  const prev = local.get(key) ?? Promise.resolve()
  let release!: () => void
  const mine = new Promise<void>((r) => (release = r))
  const chained = prev.then(() => mine)
  local.set(key, chained)
  await prev
  try { return await job() } finally { release(); if (local.get(key) === chained) local.delete(key) }
}

/**
 * Runs `job` while holding a lock on `key`: Medusa's locking module (Redis in production, so it holds across
 * processes), or a process-local mutex when the module is not available. Read-then-write updates of the counters
 * above are atomic for everyone who takes the same lock.
 */
export async function withLock<T>(c: C, key: string, job: () => Promise<T>, timeoutS = 10): Promise<T> {
  let locking: any = null
  try { locking = c.resolve(Modules.LOCKING) } catch {}
  if (!locking?.execute) return localLock(key, job)
  return locking.execute(`sedra:${key}`, job, { timeout: timeoutS })
}

/** Atomic fixed-window increment (under a lock on the counter's key). */
export const kvIncrLocked = (c: C, key: string, ttlS: number) => withLock(c, `kv:${key}`, () => kvIncr(c, key, ttlS))

/** Atomic set-if-absent: true for the first caller only, until the marker expires. */
export const kvClaimOnce = (c: C, key: string, ttlS: number) =>
  withLock(c, `kv:${key}`, async () => {
    if (await kvGet(c, key)) return false
    await kvSet(c, key, 1, ttlS)
    return true
  })
