import { MedusaService } from "@medusajs/framework/utils"
import { BookingLocation } from "./models/location"
import { BookingService } from "./models/service"
import { BookingStaff } from "./models/staff"
import { BookingResource } from "./models/resource"
import { BookingRule } from "./models/rule"
import { BookingException } from "./models/exception"
import { Booking } from "./models/booking"
import { BookingAllocation } from "./models/allocation"
import { BookingEvent } from "./models/event"

class BookingModuleService extends MedusaService({
  BookingLocation, BookingService, BookingStaff, BookingResource, BookingRule, BookingException, Booking, BookingAllocation, BookingEvent,
}) {}

export default BookingModuleService
