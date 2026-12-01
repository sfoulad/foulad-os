/**
 * Contrast enforced at render (WCAG 2.2 AA). Pure; unit-tested (test/contrast.test.mjs). The backend has a copy for
 * the campaign accent check (apps/backend/src/lib/foulad/themes/contrast.ts).
 */
const ch = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
const rgb = (hex: string) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255] }
const toHex = (c: number[]) => "#" + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("").toUpperCase()
export const AA = 4.5
const isHex = (h: unknown): h is string => typeof h === "string" && /^#[0-9a-fA-F]{6}$/.test(h)

export function luminance(hex: string) {
  const [r, g, b] = rgb(hex)
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)
}
export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
/** Mixes a into b by t (0 = a, 1 = b), in sRGB like CSS color-mix(in srgb, …). */
export function mix(a: string, b: string, t: number) {
  const x = rgb(a), y = rgb(b)
  return toHex(x.map((v, i) => v + (y[i] - v) * t))
}

/** The better of white and near-black text on a colour (pure black when neither reaches AA, e.g. mid grey). */
export function textOn(bg: string) {
  const best = contrast("#ffffff", bg) >= contrast("#111111", bg) ? "#ffffff" : "#111111"
  return contrast(best, bg) >= AA ? best : contrast("#000000", bg) > contrast(best, bg) ? "#000000" : best
}

/** `fg` moved toward `toward` in 5 % steps until it reaches AA on `bg` (the original when it already does). */
export function adjust(fg: string, bg: string, toward: string) {
  for (let t = 0; t <= 1.0001; t += 0.05) { const c = t === 0 ? fg : mix(fg, toward, t); if (contrast(c, bg) >= AA) return c }
  return textOn(bg)
}

/** Dark-mode background the storefront derives from the primary colour (views.tsx: color-mix(primary 22%, #0a0a0a)). */
export const darkBackground = (primary: string) => mix("#0A0A0A", primary, 0.22)
export const DARK_TEXT = "#ECE8E1"

export type ContrastTokens = { onPrimary: string; onAccent: string; accentText: string; accentTextDark: string; text: string; muted: string; fixes: string[] }

/**
 * Text colours that reach AA for the page's colours. `fixes` names each pairing that the original colours fail
 * (empty for compliant palettes, so they render exactly as before).
 */
export function contrastTokens(c: Record<string, string>): ContrastTokens {
  const fixes: string[] = []
  const bg = isHex(c.background) ? c.background : "#ffffff"
  const primary = isHex(c.primary) ? c.primary : "#111827"
  const accent = isHex(c.accent) ? c.accent : "#2563eb"
  let text = isHex(c.text) ? c.text : "#111827"
  if (contrast(text, bg) < AA) { text = textOn(bg); fixes.push("text") }
  let muted = isHex(c.muted) ? c.muted : "#6b7280"
  if (contrast(muted, bg) < AA) { muted = adjust(muted, bg, text); fixes.push("muted") }
  const onPrimary = contrast("#ffffff", primary) >= AA ? "#fff" : textOn(primary)
  if (onPrimary !== "#fff") fixes.push("on-primary")
  const onAccent = contrast("#111111", accent) >= AA ? "#111" : textOn(accent)
  if (onAccent !== "#111") fixes.push("on-accent")
  const accentText = adjust(accent, bg, text)
  if (accentText !== accent) fixes.push("accent-text")
  const dbg = darkBackground(primary)
  const accentTextDark = adjust(accent, dbg, DARK_TEXT)
  return { onPrimary, onAccent, accentText, accentTextDark, text, muted, fixes }
}
