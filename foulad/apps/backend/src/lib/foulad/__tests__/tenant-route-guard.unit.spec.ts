import * as fs from "fs"
import * as path from "path"

/**
 * Tenant isolation standard (docs/tenant-isolation.md): every business-scoped app route resolves the business through a
 * central guard that checks the caller's CURRENT membership and permission. A new route without one fails this test.
 */
const API = path.resolve(__dirname, "../../../api/foulad/app")
const routes = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    return e.isDirectory() ? routes(p) : e.name === "route.ts" ? [p] : []
  })

// Central guards: tenantFor/resolveTenant+permission, the capability pipeline (invoke/runCap/invokeForApp, which checks
// membership, role, permission and scope), and helpers that call tenantFor or require a membership themselves.
const GUARD = /\b(tenantFor|runCap|invokeForApp|invoke|assert[A-Za-z]*In|storefrontKey|providersFor)\(|resolveTenant\([\s\S]*?(hasPermission|hasRole|tenantFor)\(/

describe("tenant isolation standard", () => {
  it("every /businesses/:tenant route goes through a central business guard", () => {
    const files = routes(path.join(API, "businesses/[tenant]"))
    expect(files.length).toBeGreaterThan(100)
    const missing = files.filter((f) => !GUARD.test(fs.readFileSync(f, "utf8"))).map((f) => path.relative(API, f))
    expect(missing).toEqual([])
  })

  it("marketplace object routes check that the object belongs to the business in the URL", () => {
    const files = routes(path.join(API, "businesses/[tenant]/marketplace")).filter((f) => /\[id\]/.test(f))
    expect(files.length).toBeGreaterThan(0)
    const missing = files.filter((f) => !/assert(Participation|Listing)In\(/.test(fs.readFileSync(f, "utf8"))).map((f) => path.relative(API, f))
    expect(missing).toEqual([])
  })

  it("every inbox route applies the membership visibility rule", () => {
    const files = routes(path.join(API, "notifications"))
    expect(files.length).toBeGreaterThan(0)
    const missing = files.filter((f) => !/inboxVisibility(Sql|Filter)\(/.test(fs.readFileSync(f, "utf8"))).map((f) => path.relative(API, f))
    expect(missing).toEqual([])
  })

  it("notification delivery validates recipients centrally and never fans out to platform administrators", () => {
    const push = fs.readFileSync(path.resolve(__dirname, "../push.ts"), "utf8")
    expect(push).toMatch(/authorizedRecipients\(/)
    const rf = push.slice(push.indexOf("export async function recipientsFor"))
    expect(rf.slice(0, rf.indexOf("\n}\n"))).not.toMatch(/PlatformAdmin/)
  })
})
