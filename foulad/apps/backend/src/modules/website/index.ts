import { Module } from "@medusajs/framework/utils"
import WebsiteModuleService from "./service"

export const WEBSITE_MODULE = "foulad_website"

export default Module(WEBSITE_MODULE, { service: WebsiteModuleService })
