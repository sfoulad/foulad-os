import { MedusaService } from "@medusajs/framework/utils"
import { GeoArea } from "./models/geo-area"
import { GeoBuilding } from "./models/geo-building"
import { AddressSchemaConfig } from "./models/address-schema"
import { LocationShare } from "./models/location-share"

class AddressModuleService extends MedusaService({ GeoArea, GeoBuilding, AddressSchemaConfig, LocationShare }) {}

export default AddressModuleService
