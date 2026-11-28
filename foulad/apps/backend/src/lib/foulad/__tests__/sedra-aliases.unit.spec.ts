import fs from "fs"
import path from "path"

const API = path.join(__dirname, "../../../api")
const routes = (dir: string): string[] =>
  fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? routes(path.join(dir, e.name)) : e.name === "route.ts" ? [path.join(dir, e.name)] : [])) : []

describe("Sedra path aliases", () => {
  it.each([["foulad", "sedra"], ["store/foulad", "store/sedra"]])("every %s route has a %s alias", (src, dst) => {
    const missing = routes(path.join(API, src)).map((f) => path.relative(path.join(API, src), f)).filter((rel) => !fs.existsSync(path.join(API, dst, rel)))
    expect(missing).toEqual([])
  })
})
