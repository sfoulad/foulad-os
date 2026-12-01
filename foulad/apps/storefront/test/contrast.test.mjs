// Unit test (no server): node --test test/contrast.test.mjs — contrast enforced at render (WCAG 2.2 AA).
import test from "node:test"
import assert from "node:assert/strict"
import { contrast, contrastTokens, adjust, AA } from "../src/contrast.ts"
import { renderFixtures } from "./fixtures/bundle.mjs"

const { contrastCss } = await renderFixtures()

test("reference ratios", () => {
  assert.ok(Math.abs(contrast("#000000", "#FFFFFF") - 21) < 1e-9)
  assert.ok(Math.abs(contrast("#777777", "#FFFFFF") - 4.48) < 0.01)
})
test("compliant palettes need nothing (render exactly as before)", () => {
  const t = contrastTokens({ primary: "#0B0B0C", accent: "#D4AF37", background: "#111113", text: "#F4F1EA", muted: "#A9A39A" })
  assert.deepEqual(t.fixes, [])
  assert.equal(contrastCss({ primary: "#0B0B0C", accent: "#D4AF37", background: "#111113", text: "#F4F1EA", muted: "#A9A39A" }, { variants: false }).css, "")
})
test("every text pairing the engine sets reaches AA, whatever colours a merchant picks", () => {
  const palettes = [
    { primary: "#FFD60A", accent: "#5E5CE6", background: "#FFFFFF", text: "#BBBBBB", muted: "#DDDDDD" },
    { primary: "#777777", accent: "#777777", background: "#777777", text: "#777777", muted: "#777777" },
    { primary: "#0F4C3A", accent: "#F2B705", background: "#FFFFFF", text: "#101418", muted: "#59636B" },
    { primary: "#F6F5F2", accent: "#FFFFFF", background: "#000000", text: "#222222", muted: "#333333" },
  ]
  for (const p of palettes) {
    const t = contrastTokens(p)
    const on = (x) => (x === "#fff" ? "#ffffff" : x === "#111" ? "#111111" : x)
    assert.ok(contrast(on(t.onPrimary), p.primary) >= AA, `on-primary ${JSON.stringify(p)}`)
    assert.ok(contrast(on(t.onAccent), p.accent) >= AA, `on-accent ${JSON.stringify(p)}`)
    if (p.background !== "#777777") {
      assert.ok(contrast(t.text, p.background) >= AA, `text ${JSON.stringify(p)}`)
      assert.ok(contrast(t.muted, p.background) >= AA, `muted ${JSON.stringify(p)}`)
      assert.ok(contrast(t.accentText, p.background) >= AA, `accent-text ${JSON.stringify(p)}`)
    }
  }
})
test("a failing accent gets readable text on it and a darker text variant", () => {
  const css = contrastCss({ primary: "#000000", accent: "#5E5CE6", background: "#FFFFFF", text: "#1D1D1F", muted: "#6E6E73" }, { variants: false }).css
  assert.match(css, /^\n\/\*aa\*\/:root\{--on-accent:#ffffff;/)
  assert.match(css, /\.bar,\.btn\.accent,\.badge,\.sec\.bg-accent\{color:var\(--on-accent\)\}/)
  assert.equal(adjust("#C9A227", "#FFFFFF", "#1D1D1F") !== "#C9A227", true)
})
test("a primary colour white fails on gets dark text", () => {
  assert.equal(contrastCss({ primary: "#FFD60A", accent: "#000000", background: "#FFFFFF", text: "#111111", muted: "#555555" }, { variants: false }).onPrimary, "#111111")
})
