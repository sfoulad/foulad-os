#!/usr/bin/env node
/**
 * Copies product images listed in a catalog preview mapping into Sedra's media bucket so the merchant's
 * catalog never depends on the old shop. Sequential with a pause (negligible load on the shop), idempotent
 * (existing objects are skipped by key), read-only towards the shop.
 *
 *   MAPPING=.../mapping.json PREFIX=media/<business>/products BUCKET=foulad-os-media MEDIA_BASE=https://media.sedra.one \
 *   [RESOLVE_IP=..] [EXCLUDE=9269,9218] OUT=.../images-map.json node woo-images-to-r2.mjs   (run from apps/media)
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import https from "node:https"
import crypto from "node:crypto"
import { execFileSync } from "node:child_process"

const M = JSON.parse(fs.readFileSync(process.env.MAPPING, "utf8"))
const PREFIX = process.env.PREFIX
const BUCKET = process.env.BUCKET || "foulad-os-media"
const MEDIA = (process.env.MEDIA_BASE || "https://media.sedra.one").replace(/\/$/, "")
const OUT = process.env.OUT
const EXCLUDE = new Set((process.env.EXCLUDE || "").split(",").filter(Boolean).map(Number))
const RESOLVE_IP = process.env.RESOLVE_IP || ""
if (!PREFIX || !/^media\/[a-z0-9-]+\/products$/.test(PREFIX)) { console.error("PREFIX must look like media/<business>/products"); process.exit(2) }
const map = OUT && fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : {}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "woo-img-"))

function download(url) {
  const u = new URL(url)
  return new Promise((resolve, reject) => {
    https.get({ host: RESOLVE_IP || u.hostname, servername: u.hostname, path: u.pathname + u.search, headers: { host: u.host, "user-agent": "SedraCatalogMigration/1.0 (read-only)" }, timeout: 30_000 }, (res) => {
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`${url} -> ${res.statusCode}`)) }
      const chunks = []
      res.on("data", (c) => chunks.push(c))
      res.on("end", () => resolve({ body: Buffer.concat(chunks), type: String(res.headers["content-type"] || "") }))
    }).on("error", reject)
  })
}
const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif" }

let copied = 0, skipped = 0
for (const p of M.products) {
  if (EXCLUDE.has(p.source_id)) continue
  for (const [i, img] of p.images.entries()) {
    if (map[img.url]) { skipped++; continue }
    const { body, type } = await download(img.url)
    const ext = EXT[type.split(";")[0]]
    if (!ext) { console.warn(`skip ${img.url}: unsupported type ${type}`); continue }
    const hash = crypto.createHash("sha256").update(body).digest("hex").slice(0, 10)
    const key = `${PREFIX}/${p.source_id}-${i}-${hash}.${ext}`
    const file = path.join(tmp, path.basename(key))
    fs.writeFileSync(file, body)
    execFileSync("npx", ["wrangler", "r2", "object", "put", `${BUCKET}/${key}`, "--file", file, "--content-type", type.split(";")[0], "--cache-control", "public, max-age=31536000, immutable", "--remote"], { stdio: ["ignore", "ignore", "inherit"] })
    map[img.url] = `${MEDIA}/${key}`
    copied++
    if (OUT) fs.writeFileSync(OUT, JSON.stringify(map, null, 2) + "\n")
    await new Promise((r) => setTimeout(r, 400))
  }
}
fs.rmSync(tmp, { recursive: true, force: true })
console.log(`images copied ${copied}, already present ${skipped}`)
