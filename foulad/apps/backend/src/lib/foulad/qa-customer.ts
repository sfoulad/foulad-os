import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { FouladError } from "./errors"
import { TenantScope } from "./scope"
import { isTestBusiness } from "./test-business"
import { isTestEmail } from "./test-accounts"
import { isProductionRuntime } from "./runtime-env"
import { TENANT_MODULE } from "../../modules/tenant"
import { QA_CUSTOMER_FLAG } from "./qa-auth"


/**
 * QA shoppers buy only from test businesses. Refuses checkout (cart completion and payment sessions) at a non-test
 * business when the cart's customer is a QA identity (flagged at a QA sign-in), or, on production, when the cart's
 * or customer's email is a reserved test address. Carts of test businesses are never affected.
 */
export async function assertQaCheckoutAllowed(c: any, cartId: string) {
  const query = c.resolve(ContainerRegistrationKeys.QUERY)
  const { data: [cart] } = await query.graph({ entity: "cart", fields: ["id", "email", "customer_id", "sales_channel_id"], filters: { id: cartId } })
  if (!cart) return
  const customer = cart.customer_id ? await c.resolve(Modules.CUSTOMER).retrieveCustomer(cart.customer_id).catch(() => null) : null
  const flagged = customer?.metadata?.[QA_CUSTOMER_FLAG] === true
  const testAddress = isProductionRuntime() && (isTestEmail(cart.email) || isTestEmail(customer?.email))
  if (!flagged && !testAddress) return
  const tenantId = await TenantScope.tenantOfSalesChannel(c, cart.sales_channel_id)
  const [tenant] = tenantId ? await c.resolve(TENANT_MODULE).listTenants({ id: tenantId }, { take: 1 }) : []
  if (tenant && isTestBusiness(tenant)) return
  throw new FouladError("forbidden", "Test accounts can only check out at test businesses", { reason: "qa_identity_test_businesses_only" })
}
