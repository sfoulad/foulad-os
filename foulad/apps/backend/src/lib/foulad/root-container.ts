/**
 * The application container, for code that Medusa runs inside a module (payment providers) and that needs other
 * Sedra modules (merchant payment accounts, tenants). Set by the API middleware on every request.
 */
let root: any = null
export const setRootContainer = (c: any) => {
  if (c && !root) root = c
}
export function rootContainer() {
  if (!root) throw new Error("Sedra application container is not ready")
  return root
}
