import { ModuleProvider, Modules } from "@medusajs/framework/utils"
import FouladSandboxPaymentProvider from "./service"

export default ModuleProvider(Modules.PAYMENT, { services: [FouladSandboxPaymentProvider] })
