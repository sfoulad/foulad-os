/**
 * Fixed-window limiter. Process-local, which is exact while Medusa runs as a
 * single shared-mode instance; the Cloudflare MCP gateway applies a second,
 * edge-level limit. Replace with Redis INCR when scaling horizontally.
 */
const windows = new Map<string, { start: number; count: number }>()

export function rateLimit(key: string, limit: number, windowMs = 60_000) {
  const now = Date.now()
  const w = windows.get(key)
  if (!w || now - w.start >= windowMs) {
    windows.set(key, { start: now, count: 1 })
    return { allowed: true, remaining: limit - 1 }
  }
  w.count++
  if (windows.size > 10_000) {
    for (const [k, v] of windows) if (now - v.start >= windowMs) windows.delete(k)
  }
  return { allowed: w.count <= limit, remaining: Math.max(0, limit - w.count), retryAfterMs: windowMs - (now - w.start) }
}
