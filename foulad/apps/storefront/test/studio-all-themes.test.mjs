/**
 * Website Studio hooks on every theme: a non-Sedra theme renders data-sedra-id / data-sedra-path in a preview (the
 * Studio web view), and its published page is byte for byte unchanged (no hooks).
 *   node --test test/studio-all-themes.test.mjs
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
const siteIn = (theme, mode) => ({ mode, version: 3, theme: { id: theme.id, version: 1, layout: theme.layout }, config: r.siteFor(theme) })
const attrs = (out) => [...out.matchAll(/data-sedra-id="([^"]+)" data-sedra-path="([^"]+)"/g)].map((m) => ({ id: m[1], path: m[2] }))

for (const theme of THEMES) {
  test(`${theme.id}: a preview renders the Studio hooks on the header logo, hero, sections and footer`, () => {
    const out = r.renderHome(theme, "en", siteIn(theme, "preview"))
    const a = attrs(out)
    const has = (id, p) => assert.ok(a.some((x) => x.id === id && x.path === p), `${theme.id}: ${id} -> ${p}`)
    has("header", "/navigation/header")
    has("header.logo", "/branding/logo_url")
    has("footer", "/footer")
    has("announcement", "/announcement")
    has("sec_h", "/home/sections/@sec_h")
    has("sec_h:title", "/home/sections/@sec_h/title")
    for (const sec of r.homeSections().filter((s) => ["features", "split", "image_banner", "text", "testimonials"].includes(s.type))) has(sec.id, `/home/sections/@${sec.id}`)
    assert.equal(new Set(a.map((x) => x.id)).size, a.length, "ids are unique")
  })

  test(`${theme.id}: the published page carries no Studio hooks`, () => {
    const out = r.renderHome(theme, "en", siteIn(theme, "published"))
    assert.doesNotMatch(out, /data-sedra-/)
    assert.equal(out, r.renderHome(theme, "en"), "the same page as the default published render (the golden)")
  })

  test(`${theme.id}: a preview differs from the published page by the hooks, the preview bar and noindex only`, () => {
    const strip = (html) => html.replace(/ data-sedra-id="[^"]*" data-sedra-path="[^"]*"/g, "").replace(/<div class="bar preview">.*?<\/div>/, "").replace(/<meta name="robots" content="noindex"\s*\/?>/, "")
    const pub = r.renderHome(theme, "en", siteIn(theme, "published"))
    const prev = r.renderHome(theme, "en", siteIn(theme, "preview"))
    assert.equal(strip(prev), strip(pub))
  })
}

test("the hero image region is addressable on a non-Sedra theme (overlay and split)", () => {
  const theme = THEMES[0]
  for (const layout of ["overlay", "split"]) {
    const site = siteIn(theme, "preview")
    site.config.home.sections[0] = { ...site.config.home.sections[0], image_url: "https://media.example.com/hero.jpg", layout, style: {} }
    assert.match(r.renderHome(theme, "en", site), /<img[^>]*data-sedra-id="sec_h:image" data-sedra-path="\/home\/sections\/@sec_h\/image_url"/, layout)
  }
})
