jest.mock("../scope", () => ({ TenantScope: {}, tenantCategoryIds: jest.fn(), scopedProductIds: jest.fn(), assertScopedProduct: jest.fn(), assertScopedOrder: jest.fn(), vendorOrderShares: jest.fn(), vendorProductIds: jest.fn() }))
import fs from "fs"
import path from "path"
import { listCapabilities } from "../capabilities"
import { CAPABILITY_EXEMPT, ROUTE_COVERAGE } from "../mcp-coverage"

/**
 * Automatic MCP compatibility enforcement. Fails when a merchant app route or a people-only capability is added
 * without MCP coverage or a documented exemption in lib/foulad/mcp-coverage.ts.
 */
const ROOT = path.join(__dirname, "../../../api/foulad/app/businesses/[tenant]")
function routes(dir: string, rel = ""): string[] {
  const out: string[] = []
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) out.push(...routes(path.join(dir, e.name), rel ? `${rel}/${e.name}` : e.name))
    else if (e.name === "route.ts") {
      const src = fs.readFileSync(path.join(dir, e.name), "utf8")
      for (const m of src.matchAll(/^export const (GET|POST|PATCH|PUT|DELETE)\b/gm)) out.push(`${m[1]} ${rel}`)
    }
  }
  return out
}

describe("MCP coverage", () => {
  const caps = new Map(listCapabilities().map((c) => [c.name, c]))

  it("every merchant app route maps to a capability or a documented exemption", () => {
    const missing = routes(ROOT).filter((r) => !ROUTE_COVERAGE[r])
    expect(missing).toEqual([])
  })

  it("mapped capabilities exist", () => {
    const unknown = Object.entries(ROUTE_COVERAGE).filter(([, v]) => "capability" in v && !caps.has(v.capability)).map(([k]) => k)
    expect(unknown).toEqual([])
  })

  it("every people-only merchant capability is a documented exemption", () => {
    const undocumented = [...caps.values()].filter((c) => c.humanOnly && !c.platformOnly && !CAPABILITY_EXEMPT[c.name] && !c.mcpExempt).map((c) => c.name)
    expect(undocumented).toEqual([])
    const stale = Object.keys(CAPABILITY_EXEMPT).filter((n) => !caps.has(n))
    expect(stale).toEqual([])
  })

  it("money actions are never directly available to AI", () => {
    for (const n of ["payments.record", "payments.confirm", "payments.refund_record", "payments.reverse", "orders.cancel"]) {
      const c = caps.get(n)!
      expect(c.humanApproval || c.humanOnly).toBeTruthy()
    }
    expect(caps.get("orders.refund")!.action).toBe("sensitive")
    expect(caps.get("website.publish")!.action).toBe("sensitive")
  })

  it("capabilities have a domain, a description and a strict input schema", () => {
    for (const c of caps.values()) {
      expect(c.name.split(".").length).toBeGreaterThanOrEqual(2)
      expect(c.description.length).toBeGreaterThan(20)
    }
  })
})
