// Importing registers every capability in the registry (side-effect imports).
import "./platform"
import "./catalog"
import "./inventory"
import "./orders"
import "./commerce-ops"
import "./marketplace"
import "./bookings"
export { listCapabilities, describeCapability, getCapability } from "../registry"
