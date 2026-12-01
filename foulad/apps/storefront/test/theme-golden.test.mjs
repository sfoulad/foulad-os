/**
 * Golden test: the seven legacy themes (retail, services, salon, boutique, cafe, noir, hybrid) render the home page
 * byte for byte as they did before the theme manifests and the site resolver existed (goldens recorded from
 * foulad/main 4d0bb1f288). The only allowed difference is the contrast block that enforces WCAG AA at render
 * (marker `/*aa*\/`), appended where a theme's palette fails AA; it is checked separately against
 * golden/contrast.json, so any other change fails. Offline: node --test test/theme-golden.test.mjs
 * Regenerate the contrast blocks only for an intended, reviewed change: UPDATE_GOLDEN=1 node --test …
 */
import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { renderFixtures } from "./fixtures/bundle.mjs"

const here = path.dirname(fileURLToPath(import.meta.url))
const THEMES = JSON.parse(fs.readFileSync(path.join(here, "fixtures/legacy-themes.json"), "utf8"))
const r = await renderFixtures()
const norm = (html) => html.replace(/© \d{4}/, "© YEAR")
/** Splits the appended contrast block off the page (it sits right before </style>). */
const split = (html) => {
  const m = /\n\/\*aa\*\/[^<]*(?=<\/style>)/.exec(html)
  return m ? { page: html.slice(0, m.index) + html.slice(m.index + m[0].length), aa: m[0].slice(1) } : { page: html, aa: "" }
}
const contrastFile = path.join(here, "golden", "contrast.json")
const contrast = fs.existsSync(contrastFile) ? JSON.parse(fs.readFileSync(contrastFile, "utf8")) : {}

for (const theme of THEMES) {
  for (const locale of ["en", "ar"]) {
    test(`legacy theme ${theme.id} (${locale}) renders byte-identically apart from the AA contrast block`, () => {
      const { page, aa } = split(norm(r.renderHome(theme, locale)))
      assert.equal(page, fs.readFileSync(path.join(here, "golden", `${theme.id}.${locale}.html`), "utf8"))
      if (process.env.UPDATE_GOLDEN === "1") contrast[theme.id] = aa
      assert.equal(aa, contrast[theme.id] ?? "")
    })
  }
}
test("only palettes that fail AA get a contrast block (noir passes everywhere)", () => {
  assert.equal(contrast.noir ?? "", "")
  for (const id of ["retail", "services", "salon", "boutique", "cafe", "hybrid"]) assert.match(contrast[id], /^\/\*aa\*\/:root\{--on-accent:/)
  assert.match(contrast.hybrid, /\.bar,\.btn\.accent,\.badge,\.sec\.bg-accent\{color:var\(--on-accent\)\}/)
  assert.match(contrast.salon, /--muted:#/)
})
test.after(() => { if (process.env.UPDATE_GOLDEN === "1") fs.writeFileSync(contrastFile, JSON.stringify(contrast, null, 1) + "\n") })
