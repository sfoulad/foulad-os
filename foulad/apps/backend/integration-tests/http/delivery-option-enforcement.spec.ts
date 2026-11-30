import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import { provisionTenant, SANDBOX_PROVIDER_ID } from "../../src/lib/foulad/provision"
import { generateSecret } from "../../src/lib/foulad/keys"
import { ALL_SCOPES } from "../../src/lib/foulad/authz"
import { listOptions } from "../../src/lib/foulad/capabilities/delivery"
import { TENANT_MODULE } from "../../src/modules/tenant"

jest.setTimeout(240 * 1000)

/**
 * Core enforces that a cart's delivery option may still be used, on real Postgres: when it is added
 * (POST /store/carts/:id/shipping-methods), when a payment session is opened and when the cart completes (HTTP and
 * the workflow itself, as a payment webhook completes it). Before the fix only the storefront Worker checked.
 */
medusaIntegrationTestRunner({
  dbName: process.env.SEDRA_IT_DB_NAME || undefined,
  env: {},
  testSuite: ({ api, getContainer }) => {
    describe("delivery option enforcement", () => {
      let pk: string
      let token: string
      let tenantId: string
      let regionId: string
      let variantId: string
      let opts: Record<string, string>
      let otherBusinessOption: string

      const invoke = (cap: string, input: any, key: string) =>
        api.post(`/sedra/agent/invoke/${cap}`, { tenant: "dopt", idempotency_key: key, input }, { headers: { authorization: `Bearer ${token}` }, validateStatus: () => true })
      const store = { headers: { "x-publishable-api-key": "" }, validateStatus: () => true }
      const setEnabled = async (id: string, enabled: boolean) => {
        const r = await invoke("delivery.options.update", { id, enabled }, `it-enable-${id}-${enabled}-${Date.now()}`)
        expect(r.status).toBe(200)
        expect(r.data.data.option.enabled).toBe(enabled)
      }
      const newCart = async () => {
        const r = await api.post("/store/carts", { region_id: regionId, email: "shopper@sedra-it.invalid", items: [{ variant_id: variantId, quantity: 1 }], metadata: { sedra_test_checkout: true } }, store)
        expect(r.status).toBe(200)
        return r.data.cart.id as string
      }
      const addMethod = (cartId: string, optionId: string) => api.post(`/store/carts/${cartId}/shipping-methods`, { option_id: optionId }, store)
      const openSession = async (cartId: string) => {
        const pc = await api.post("/store/payment-collections", { cart_id: cartId }, store)
        expect(pc.status).toBe(200)
        return { id: pc.data.payment_collection.id as string, session: () => api.post(`/store/payment-collections/${pc.data.payment_collection.id}/payment-sessions`, { provider_id: SANDBOX_PROVIDER_ID }, store) }
      }
      const expectRefused = (r: any) => {
        expect({ status: r.status, code: r.data?.code }).toEqual({ status: 409, code: "delivery_option_unavailable" })
        expect(r.data.error.details.reason).toBe("delivery_option_unavailable")
        expect(r.data.error.user_message.en).toBe("This delivery option is no longer available. Please choose another.")
        expect(r.data.error.user_message.ar).toEqual(expect.any(String))
      }

      beforeEach(async () => {
        const c = getContainer()
        const t: any = await provisionTenant(c, { handle: "dopt", name: "Delivery Opt" })
        const other: any = await provisionTenant(c, { handle: "dotwo", name: "Other Shop" })
        tenantId = t.tenant.id
        pk = t.publishable_key
        regionId = t.region_id
        store.headers["x-publishable-api-key"] = pk
        const svc: any = c.resolve(TENANT_MODULE)
        const s = generateSecret("fos_ai")
        const client = await svc.createApiClients({ name: "dopt-agent", key_prefix: s.prefix, key_hash: s.hash, scopes: { scopes: ALL_SCOPES.filter((x) => x !== "payments:sensitive") } })
        await svc.createTenantMembers({ tenant_id: tenantId, actor_type: "api_client", actor_id: client.id, role: "manager" })
        token = s.token
        const p = await invoke("catalog.products.create", { title: "Delivery Mug", status: "published", variants: [{ price: 3.5, initial_stock: 20 }] }, "it-dopt-product")
        expect(p.status).toBe(200)
        const { data: [prod] } = await c.resolve("query").graph({ entity: "product", fields: ["variants.id"], filters: { id: p.data.data.id } })
        variantId = prod.variants[0].id
        const list = await listOptions({ container: c, tenantId, vendorId: null, actor: null })
        opts = Object.fromEntries(list.map((o: any) => [o.name === "Pickup" ? "pickup" : o.name.startsWith("Express") ? "express" : "standard", o.id]))
        otherBusinessOption = (await listOptions({ container: c, tenantId: other.tenant.id, vendorId: null, actor: null }))[0].id
      })

      it("an enabled option can be added and the cart completes", async () => {
        const cartId = await newCart()
        const r = await addMethod(cartId, opts.pickup)
        expect(r.status).toBe(200)
        const pc = await openSession(cartId)
        expect((await pc.session()).status).toBe(200)
        const done = await api.post(`/store/carts/${cartId}/complete`, {}, store)
        expect(done.status).toBe(200)
        expect(done.data.type).toBe("order")
      })

      it("adding a disabled option is refused with delivery_option_unavailable", async () => {
        await setEnabled(opts.express, false)
        const cartId = await newCart()
        expectRefused(await addMethod(cartId, opts.express))
        const { data: [cart] } = await getContainer().resolve("query").graph({ entity: "cart", fields: ["shipping_methods.id"], filters: { id: cartId } })
        expect(cart.shipping_methods ?? []).toHaveLength(0)
      })

      it("adding another business's option is refused", async () => {
        const cartId = await newCart()
        expectRefused(await addMethod(cartId, otherBusinessOption))
      })

      it("an option disabled after it was chosen: payment session and completion (HTTP and webhook path) are refused", async () => {
        const cartId = await newCart()
        expect((await addMethod(cartId, opts.pickup)).status).toBe(200)
        const pc = await openSession(cartId)
        expect((await pc.session()).status).toBe(200)

        await setEnabled(opts.pickup, false)
        expectRefused(await pc.session())
        expectRefused(await api.post(`/store/carts/${cartId}/complete`, {}, store))
        // Payment webhooks complete the cart through the workflow, without the HTTP middlewares.
        const { errors } = await completeCartWorkflow(getContainer()).run({ input: { id: cartId }, throwOnError: false })
        expect(errors.map((e: any) => e.error?.message).join(" ")).toMatch(/no longer available.*Reason: delivery_option_unavailable/)
        const { data: links } = await getContainer().resolve("query").graph({ entity: "order_cart", fields: ["order_id"], filters: { cart_id: cartId } })
        expect(links).toHaveLength(0)

        // Re-enabled: the same cart completes.
        await setEnabled(opts.pickup, true)
        const done = await api.post(`/store/carts/${cartId}/complete`, {}, store)
        expect(done.status).toBe(200)
        expect(done.data.type).toBe("order")
      })
    })
  },
})
