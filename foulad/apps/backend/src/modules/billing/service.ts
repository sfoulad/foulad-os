import { MedusaService } from "@medusajs/framework/utils"
import { BillingAccount } from "./models/account"
import { BillingInvoice } from "./models/invoice"
import { BillingLedgerEntry } from "./models/ledger"

class BillingModuleService extends MedusaService({ BillingAccount, BillingInvoice, BillingLedgerEntry }) {}

export default BillingModuleService
