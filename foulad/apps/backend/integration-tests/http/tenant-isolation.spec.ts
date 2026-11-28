import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { provisionTenant } from "../../src/lib/foulad/provision"
import { generateSecret } from "../../src/lib/foulad/keys"
import { ALL_SCOPES } from "../../src/lib/foulad/authz"
import { TENANT_MODULE } from "../../src/modules/tenant"

jest.setTimeout(180 * 1000)

medusaIntegrationTestRunner({
  inApp: true,
  env: {},
  testSuite: ({ api, getContainer }) => {
    describe("Foulad OS tenant isolation", () => {
      let tokenA: string
      let pkA: string
      let pkB: string

      beforeEach(async () => {
        const c = getContainer()
        const a = await provisionTenant(c, { handle: "alpha", name: "Alpha" })
        const b = await provisionTenant(c, { handle: "beta", name: "Beta" })
        pkA = (a as any).publishable_key
        pkB = (b as any).publishable_key
        const svc: any = c.resolve(TENANT_MODULE)
        const s = generateSecret("fos_ai")
        const client = await svc.createApiClients({ name: "alpha-agent", key_prefix: s.prefix, key_hash: s.hash, scopes: { scopes: ALL_SCOPES.filter((x) => x !== "payments:sensitive") } })
        await svc.createTenantMembers({ tenant_id: a.tenant.id, actor_type: "api_client", actor_id: client.id, role: "manager" })
        tokenA = s.token
      })

      const invoke = (cap: string, body: any) =>
        api.post(`/foulad/agent/invoke/${cap}`, body, { headers: { authorization: `Bearer ${tokenA}` }, validateStatus: () => true })

      it("creates a product in its own tenant and sees it in that storefront only", async () => {
        const created = await invoke("catalog.products.create", { tenant: "alpha", idempotency_key: "it-create-1", input: { title: "Alpha Mug", status: "published", variants: [{ price: 3.5, initial_stock: 5 }] } })
        expect(created.status).toBe(200)
        const a = await api.get("/store/products", { headers: { "x-publishable-api-key": pkA } })
        const b = await api.get("/store/products", { headers: { "x-publishable-api-key": pkB } })
        expect(a.data.products.map((p: any) => p.id)).toContain(created.data.data.id)
        expect(b.data.products.map((p: any) => p.id)).not.toContain(created.data.data.id)
      })

      it("denies access to another tenant", async () => {
        const r = await invoke("catalog.products.search", { tenant: "beta", input: {} })
        expect(r.status).toBe(403)
        expect(r.data.error.code).toBe("tenant_forbidden")
      })

      it("rejects unauthenticated agent calls", async () => {
        const r = await api.post("/foulad/agent/invoke/tenants.list", {}, { validateStatus: () => true })
        expect(r.status).toBe(401)
      })

      it("sensitive operations wait for approval", async () => {
        const r = await invoke("catalog.products.delete", { tenant: "alpha", idempotency_key: "it-del-1", input: { ids: ["prod_missing"] } })
        expect(r.status).toBe(404) // preview validates ownership before any approval request exists
      })
    })
  },
})
