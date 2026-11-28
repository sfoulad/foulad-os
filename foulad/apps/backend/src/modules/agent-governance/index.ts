import { Module } from "@medusajs/framework/utils"
import AgentGovernanceModuleService from "./service"

export const AGENT_GOVERNANCE_MODULE = "foulad_agent_governance"

export default Module(AGENT_GOVERNANCE_MODULE, { service: AgentGovernanceModuleService })
