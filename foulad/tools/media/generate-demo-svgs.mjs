// Generates original, license-free SVG artwork for the demo catalog into ./out/demo/<tenant>/<handle>.svg
import fs from "node:fs"
import path from "node:path"
const { DEMO_TENANTS, DEMO_MARKETPLACE } = await import("../../apps/backend/src/scripts/demo-data.ts")
const ALL = [...DEMO_TENANTS, { ...DEMO_MARKETPLACE, products: DEMO_MARKETPLACE.vendors.flatMap((v) => v.products.map((p, i) => ({ ...p, cat: ["gift", "ink", "plans", "pens"][i % 4], color: i ? "#E8B04B" : "#7A1F3D" }))) }]
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
const ICONS = {
  power: '<path d="M210 120 L170 210 H215 L190 290 L260 185 H215 L240 120 Z" fill="#fff" opacity=".92"/>',
  audio: '<circle cx="200" cy="200" r="70" fill="none" stroke="#fff" stroke-width="16" opacity=".92"/><circle cx="200" cy="200" r="22" fill="#fff" opacity=".92"/>',
  home: '<path d="M200 120 L285 190 V285 H115 V190 Z" fill="none" stroke="#fff" stroke-width="16" stroke-linejoin="round" opacity=".92"/><rect x="180" y="225" width="40" height="60" fill="#fff" opacity=".92"/>',
  ink: '<path d="M200 115 C240 175 265 205 265 240 A65 65 0 0 1 135 240 C135 205 160 175 200 115 Z" fill="#fff" opacity=".92"/>',
  pens: '<path d="M130 280 L250 120 L280 145 L160 300 L120 310 Z" fill="#fff" opacity=".92"/>',
  paper: '<rect x="135" y="115" width="130" height="170" rx="8" fill="#fff" opacity=".92"/><path d="M155 160 H245 M155 190 H245 M155 220 H225" stroke-width="8" opacity=".5"/>',
  gift: '<rect x="125" y="170" width="150" height="110" rx="8" fill="#fff" opacity=".92"/><rect x="115" y="140" width="170" height="40" rx="6" fill="#fff"/><rect x="192" y="140" width="16" height="140" opacity=".35"/>',
  plans: '<path d="M140 245 A50 50 0 0 1 150 150 A65 65 0 0 1 270 165 A45 45 0 0 1 265 245 Z" fill="#fff" opacity=".92"/>',
}
for (const t of ALL) {
  const dir = path.join("out", "demo", t.handle)
  fs.mkdirSync(dir, { recursive: true })
  for (const p of t.products) {
    const bg = p.color
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="800" height="800" role="img" aria-label="${esc(p.title)}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bg}"/><stop offset="1" stop-color="${t.theme.colors.primary}"/></linearGradient></defs>
<rect width="400" height="400" fill="url(#g)"/><g stroke="${bg}">${ICONS[p.cat] ?? ""}</g>
<text x="200" y="355" text-anchor="middle" font-family="system-ui,sans-serif" font-size="20" font-weight="600" fill="#fff" opacity=".9">${esc(p.title.slice(0, 32))}</text></svg>`
    fs.writeFileSync(path.join(dir, `${p.handle}.svg`), svg)
  }
}
console.log("generated", ALL.reduce((n, t) => n + t.products.length, 0), "images")
