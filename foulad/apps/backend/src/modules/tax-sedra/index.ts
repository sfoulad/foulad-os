import { ModuleProvider, Modules } from "@medusajs/framework/utils"
import SedraVatTaxProvider from "./service"

/** Sedra VAT provider: tp_sedra_vat (registered in medusa-config.ts, used by the Bahrain tax region). */
export default ModuleProvider(Modules.TAX, { services: [SedraVatTaxProvider] })
