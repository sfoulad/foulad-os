/**
 * Time-zone helpers (no dependencies). Schedules are wall-clock times in a location's IANA zone;
 * everything stored and compared is a UTC instant. DST is handled by re-resolving the offset.
 */
const fmtCache = new Map<string, Intl.DateTimeFormat>()
function fmt(tz: string) {
  let f = fmtCache.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short" })
    fmtCache.set(tz, f)
  }
  return f
}

export function isValidTimeZone(tz: string) {
  try {
    fmt(tz)
    return true
  } catch {
    return false
  }
}

/** Wall-clock parts of an instant in a zone. */
export function partsIn(date: Date, tz: string) {
  const p = Object.fromEntries(fmt(tz).formatToParts(date).map((x) => [x.type, x.value]))
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday)
  return { year: +p.year, month: +p.month, day: +p.day, hour: +p.hour, minute: +p.minute, second: +p.second, weekday }
}

function offsetMs(date: Date, tz: string) {
  const p = partsIn(date, tz)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return asUtc - Math.floor(date.getTime() / 1000) * 1000
}

/** UTC instant for a local date ("YYYY-MM-DD") and time ("HH:MM") in a zone. */
export function zonedToUtc(dateStr: string, timeStr: string, tz: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number)
  const [hh, mm] = timeStr.split(":").map(Number)
  const guess = Date.UTC(y, m - 1, d, hh, mm)
  let t = guess - offsetMs(new Date(guess), tz)
  t = guess - offsetMs(new Date(t), tz) // second pass settles DST transitions
  return new Date(t)
}

/** Local calendar date string of an instant in a zone. */
export function localDate(date: Date, tz: string) {
  const p = partsIn(date, tz)
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`
}

/** Next local calendar date. */
export function addDays(dateStr: string, n: number) {
  const [y, m, d] = dateStr.split("-").map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`
}

export function weekdayOf(dateStr: string) {
  const [y, m, d] = dateStr.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

export type Interval = [number, number] // epoch ms, half-open

export function intersect(a: Interval[], b: Interval[]): Interval[] {
  const out: Interval[] = []
  for (const x of a) for (const y of b) {
    const s = Math.max(x[0], y[0]), e = Math.min(x[1], y[1])
    if (s < e) out.push([s, e])
  }
  return merge(out)
}

export function subtract(a: Interval[], b: Interval[]): Interval[] {
  let out = merge(a)
  for (const [bs, be] of b) {
    const next: Interval[] = []
    for (const [s, e] of out) {
      if (be <= s || bs >= e) next.push([s, e])
      else {
        if (bs > s) next.push([s, bs])
        if (be < e) next.push([be, e])
      }
    }
    out = next
  }
  return out
}

export function merge(a: Interval[]): Interval[] {
  const s = [...a].sort((x, y) => x[0] - y[0])
  const out: Interval[] = []
  for (const iv of s) {
    const last = out[out.length - 1]
    if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1])
    else out.push([iv[0], iv[1]])
  }
  return out
}

export const contains = (ivs: Interval[], s: number, e: number) => ivs.some(([a, b]) => a <= s && e <= b)

export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/
