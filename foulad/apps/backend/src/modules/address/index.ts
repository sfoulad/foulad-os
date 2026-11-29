import { Module } from "@medusajs/framework/utils"
import AddressModuleService from "./service"

/** Sedra Address Intelligence: country address schemas, geographic reference data, building pin cache, location shares. */
export const ADDRESS_MODULE = "foulad_address"

export default Module(ADDRESS_MODULE, { service: AddressModuleService })
