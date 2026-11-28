import { MedusaService } from "@medusajs/framework/utils"
import { AppIdentity } from "./models/app-identity"
import { AppSession } from "./models/app-session"
import { Invitation } from "./models/invitation"
import { VendorApplication } from "./models/vendor-application"
import { PushDevice } from "./models/push-device"

class AppAccessModuleService extends MedusaService({ AppIdentity, AppSession, Invitation, VendorApplication, PushDevice }) {}
export default AppAccessModuleService
