import { ModuleProvider, Modules } from "@medusajs/framework/utils"
import SandboxPaymentProvider from "../payment-sandbox/service"

/** The sandbox provider under its Sedra id (pp_sedra_sandbox). Same behaviour as the legacy registration. */
class SedraSandboxPaymentProvider extends SandboxPaymentProvider {
  static identifier = "sedra"
}

export default ModuleProvider(Modules.PAYMENT, { services: [SedraSandboxPaymentProvider] })
