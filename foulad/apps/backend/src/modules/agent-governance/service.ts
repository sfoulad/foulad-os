import { MedusaService } from "@medusajs/framework/utils"
import { AuditLog } from "./models/audit-log"
import { ApprovalRequest } from "./models/approval-request"
import { IdempotencyRecord } from "./models/idempotency-record"
import { JobRun } from "./models/job-run"

class AgentGovernanceModuleService extends MedusaService({
  AuditLog,
  ApprovalRequest,
  IdempotencyRecord,
  JobRun,
}) {}

export default AgentGovernanceModuleService
