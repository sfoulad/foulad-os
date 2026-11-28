/**
 * Tracks use of the legacy /foulad/* and /store/foulad/* paths so they can be removed only after
 * every client has migrated to /sedra/*. Counts are per process (reset on deploy) and are also
 * written to the log as "[sedra-legacy]" lines, which survive in Railway logs.
 */
type Entry = { count: number; first_seen: string; last_seen: string }
const usage = new Map<string, Entry>()
const lastLog = new Map<string, number>()

export function successorPath(path: string) {
  return path.replace(/^\/store\/foulad\//, "/store/sedra/").replace(/^\/foulad\//, "/sedra/")
}

export function recordLegacyUse(path: string, userAgent: string | undefined, logger?: { warn: (m: string) => void }) {
  const area = path.replace(/^\/(store\/)?foulad\/([^/]+).*$/, "/$1foulad/$2")
  const client = String(userAgent ?? "unknown").slice(0, 80)
  const key = `${area} | ${client}`
  const now = new Date().toISOString()
  const e = usage.get(key) ?? { count: 0, first_seen: now, last_seen: now }
  e.count++
  e.last_seen = now
  usage.set(key, e)
  const t = Date.now()
  if (logger && (lastLog.get(key) ?? 0) < t - 60_000) {
    lastLog.set(key, t)
    logger.warn(`[sedra-legacy] ${area} used by "${client}" (count ${e.count} since start)`)
  }
}

export function legacyUsage() {
  return [...usage.entries()].map(([k, v]) => {
    const [area, client] = k.split(" | ")
    return { area, client, ...v }
  }).sort((a, b) => b.count - a.count)
}
