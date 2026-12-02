/**
 * The Sedra default theme: design layer, Website Studio hooks (data-sedra-id / data-sedra-path), industry presets,
 * artwork, accessibility tokens, brand rule, and byte-identical goldens (English and Arabic).
 *   node --test test/sedra-theme.test.mjs
 * Regenerate goldens only for an intended, reviewed change: UPDATE_GOLDEN=1 node --test test/sedra-theme.test.mjs
 * Sample products and names come from test/fixtures/sedra-preview.mjs: preview-only fictional content.
 */
import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { renderFixtures } from "./fixtures/bundle.mjs"
import { sedraSite } from "./evidence/sedra-store.mjs"
import { load } from "./helpers/harness.mjs"

const here = path.dirname(fileURLToPath(import.meta.url))
const r = await renderFixtures()
const contrast = await load("contrast.ts")
const norm = (html) => html.replace(/© [^ <]+ /, "© YEAR ")
const THEME = { id: "sedra", layout: "grid", defaults: { colors: {}, radius: "12px", font_latin: "Inter", font_arabic: "IBM Plex Sans Arabic" } }
const PRESETS = ["retail", "cafe", "beauty", "services", "fashion"]

async function html(preset, locale, edit) {
  const s = await sedraSite(preset, { reservations: true })
  const site = JSON.parse(JSON.stringify(s.site))
  edit?.(site)
  const t = { ...THEME, defaults: { ...THEME.defaults, colors: site.config.branding.colors } }
  return { s, site, out: r.renderHome(t, locale, site) }
}

for (const locale of ["en", "ar"]) {
  test(`Sedra theme home (${locale}) renders byte-identically`, async () => {
    const file = path.join(here, "golden", `sedra.${locale}.html`)
    const { out } = await html("retail", locale)
    const got = norm(out)
    if (process.env.UPDATE_GOLDEN === "1") fs.writeFileSync(file, got)
    assert.equal(got, fs.readFileSync(file, "utf8"))
  })
}

test("the design layer is applied to the Sedra theme only", async () => {
  const { out } = await html("retail", "en")
  assert.match(out, /<body class="[^"]*\bds-sedra\b[^"]*\bart-retail\b/)
  assert.match(out, /--r-xl:/)
  const legacy = JSON.parse(fs.readFileSync(path.join(here, "fixtures/legacy-themes.json"), "utf8"))[0]
  const other = r.renderHome(legacy, "en")
  assert.doesNotMatch(other, /ds-sedra|data-sedra-/)
})

test("every editable region has a stable, unique data-sedra-id and a schema path that resolves", async () => {
  for (const preset of PRESETS) {
    const { site, out } = await html(preset, "en")
    const attrs = [...out.matchAll(/data-sedra-id="([^"]+)" data-sedra-path="([^"]+)"/g)].map((m) => ({ id: m[1], path: m[2] }))
    assert.ok(attrs.length >= 6, `${preset}: has hooks`)
    assert.equal(new Set(attrs.map((a) => a.id)).size, attrs.length, `${preset}: ids are unique`)
    // Sections with no data to show (an empty service list) render nothing, so they have no region to address.
    for (const sec of site.config.home.sections.filter((x) => x.type !== "service_list")) {
      assert.ok(attrs.some((a) => a.id === sec.id && a.path === `/home/sections/@${sec.id}`), `${preset}: section ${sec.id} (${sec.type}) is addressable`)
    }
    // Every path resolves in the configuration (a segment @id selects the array item with that id).
    for (const a of attrs) {
      let cur = site.config
      // The value itself may be unset (an optional field such as the logo); the place it lives in must exist.
      for (const seg of a.path.split("/").slice(1, a.path.split("/").length - (["header.logo"].includes(a.id) ? 1 : 0))) {
        cur = Array.isArray(cur) ? (seg.startsWith("@") ? cur.find((x) => x.id === seg.slice(1)) : cur[Number(seg)]) : cur?.[seg]
        if (cur === undefined) break
      }
      assert.notEqual(cur, undefined, `${preset}: ${a.id} -> ${a.path} resolves`)
    }
  }
})

test("a hidden section stays in the configuration and is not rendered; ids survive reordering", async () => {
  const base = await html("retail", "en")
  const feat = base.site.config.home.sections.find((s) => s.type === "features")
  const hidden = await html("retail", "en", (site) => { site.config.home.sections.find((s) => s.type === "features").hidden = true })
  assert.ok(base.out.includes(`data-sedra-id="${feat.id}"`))
  assert.ok(!hidden.out.includes(`data-sedra-id="${feat.id}"`))
  const reordered = await html("retail", "en", (site) => { site.config.home.sections.reverse() })
  assert.ok(reordered.out.includes(`data-sedra-path="/home/sections/@${feat.id}"`), "the path follows the id, not the position")
})

test("each industry preset shows its own artwork and accent, and starts from real sections only", async () => {
  const seen = new Set()
  for (const preset of PRESETS) {
    const { s, out } = await html(preset, "en")
    assert.match(out, new RegExp(`<svg class="art-svg art-${preset}"`), `${preset}: hero artwork`)
    seen.add(s.preset.accent)
    const types = s.site.config.home.sections.map((x) => x.type)
    assert.equal(types[0], "hero")
    assert.ok(types.includes("contact"))
    // No invented content: no testimonials, no gallery, no fabricated reviews or counters.
    for (const t of ["testimonials", "gallery", "faq"]) assert.ok(!types.includes(t), `${preset}: no ${t}`)
  }
  assert.equal(seen.size, PRESETS.length, "five distinct accents")
  const nonSedra = (await html("cafe", "en", (site) => { site.config.home.sections[0].layout = "center" })).out
  assert.doesNotMatch(nonSedra.split("</header>")[1].split("</section>")[0], /art-svg/, "layout center opts out of the artwork")
})

test("accessibility: preset accents read on the page and surface colours, and the artwork is decorative", async () => {
  for (const preset of PRESETS) {
    const { s, out } = await html(preset, "en")
    const c = s.site.config.branding.colors
    for (const [name, bg] of [["background", c.background], ["surface", c.surface]]) {
      const ratio = contrast.contrast(contrast.parseColor(c.accent), contrast.parseColor(bg))
      assert.ok(ratio >= 4.5, `${preset}: accent on ${name} is ${ratio.toFixed(2)}`)
    }
    assert.ok(contrast.contrast(contrast.parseColor(c.muted), contrast.parseColor(c.surface)) >= 4.5, `${preset}: muted on surface`)
    assert.match(out, /<div class="art" aria-hidden="true">/)
    assert.match(out, /<svg class="art-svg[^>]*aria-hidden="true"/)
  }
})

test("motion: animation exists only under prefers-reduced-motion: no-preference and the artwork carries no script", async () => {
  const { out } = await html("retail", "en")
  const css = out.match(/<style>([\s\S]*?)<\/style>/)[1]
  const sedra = css.slice(css.indexOf(".ds-sedra{--r-sm"))
  for (const line of sedra.split("\n").filter((l) => /animation:/.test(l))) {
    assert.ok(line.startsWith("@media (prefers-reduced-motion:no-preference)") || line.startsWith("@keyframes") || /animation:none/.test(line) || /\.menu-panel\{[^}]*animation:ds-sheet/.test(line), `animation only in the no-preference block: ${line.slice(0, 80)}`)
  }
  assert.match(sedra, /@media \(prefers-reduced-motion:reduce\)\{\.ds-sedra \.menu-panel\{animation:none\}\}/)
  assert.doesNotMatch(out, /<script(?![^>]*ld\+json)/)
})

test("brand rule: Arabic pages say «سيدرا», never Latin Sedra in Arabic copy; Arabic numbers use ASCII separators", async () => {
  const { out } = await html("retail", "ar")
  assert.match(out, /سيدرا/)
  assert.doesNotMatch(out, /٫|٬/, "no Arabic decimal or thousands separator glyphs")
  const core = (await sedraSite("retail")).core
  for (const p of Object.values(core.SEDRA_PRESETS)) {
    const strings = JSON.stringify([p.name.ar, p.hero.subtitle.ar, p.hero.cta.ar, p.featured.title.ar, p.categories.title.ar])
    assert.doesNotMatch(strings, /[A-Za-z]/, `${p.id}: Arabic preset copy has no Latin text`)
    assert.doesNotMatch(strings.normalize("NFKD").replace(/[ً-ٟـ]/g, ""), /سدر[ةه]/)
  }
})

test("theme switching preserves content: the same configuration renders the same text under another theme", async () => {
  const { site } = await html("cafe", "en")
  const legacy = JSON.parse(fs.readFileSync(path.join(here, "fixtures/legacy-themes.json"), "utf8"))[0]
  const switched = { ...site, theme: { id: legacy.id, version: 1, layout: legacy.layout, manifest: site.theme.manifest }, config: { ...site.config, branding: { ...site.config.branding, colors: legacy.defaults.colors } } }
  const out = r.renderHome({ ...legacy, defaults: { ...legacy.defaults } }, "en", switched)
  assert.match(out, /Our menu/)
  assert.match(out, /Qahwa House/)
  assert.doesNotMatch(out, /ds-sedra|data-sedra-/)
})
