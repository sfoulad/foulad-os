import Medusa from "@medusajs/js-sdk"

export const sdk = new Medusa({
  baseUrl: import.meta.env.VITE_BACKEND_URL || "/",
  auth: { type: "session" },
})

export const fetchJson = <T = any>(path: string, init?: { method?: string; body?: unknown }) =>
  sdk.client.fetch<T>(path, { method: init?.method ?? "GET", body: init?.body as any })
