/** SFX-37: no scroll reveals or per-section entrances; content outside the hero never starts invisible. */
import test from "node:test"
import assert from "node:assert/strict"
import { storefront } from "../helpers/harness.mjs"

test("sections with an animation style render without scroll-driven or opacity-0 entrances", async () => {
  const sf = await storefront()
  sf.backend.site = { mode: "published", config: { branding: {}, home: { sections: [
    { type: "hero", title: { en: "Hello" }, style: { animation: "fade" } },
    { type: "text", title: { en: "About" }, body: { en: "Text" }, style: { animation: "rise" } },
    { type: "features", items: [{ title: { en: "A" } }], style: { animation: "stagger" } },
  ] } } }
  const { html } = await sf.get("/")
  const css = /<style>([\s\S]*?)<\/style>/.exec(html)[1]
  assert.doesNotMatch(css, /animation-timeline/, "no scroll-driven animation")
  assert.doesNotMatch(css, /anim-stagger|sd-rise|sd-zoom|sd-slide/, "no per-section entrances")
  // The only keyframe that starts at opacity 0 is the hero's single load moment.
  const animated = [...css.matchAll(/([^{}]+)\{[^{}]*animation:sd-fade/g)].map((m) => m[1].trim())
  assert.deepEqual(animated, ["body:not(.motion-none) .hero.anim"])
  assert.doesNotMatch(css, /:hover\{[^}]*transform/, "no hover lift or zoom")
})
