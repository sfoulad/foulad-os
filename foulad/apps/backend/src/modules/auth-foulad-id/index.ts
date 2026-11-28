import { ModuleProvider, Modules } from "@medusajs/framework/utils"
import FouladIdAuthProvider from "./service"

export default ModuleProvider(Modules.AUTH, { services: [FouladIdAuthProvider] })
