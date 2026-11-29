import { ModuleProvider, Modules } from "@medusajs/framework/utils"
import { BenefitProvider, BenefitSandboxProvider, CredimaxProvider, CredimaxSandboxProvider, TapProvider, TapSandboxProvider } from "./service"

/** Registered with id "sedra": pp_tap-sandbox_sedra, pp_tap_sedra, pp_credimax-sandbox_sedra, … */
export default ModuleProvider(Modules.PAYMENT, { services: [TapSandboxProvider, TapProvider, CredimaxSandboxProvider, CredimaxProvider, BenefitSandboxProvider, BenefitProvider] as any })
