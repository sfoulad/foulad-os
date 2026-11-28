/**
 * Foulad OS media: read-only public delivery of product images from R2.
 * Uploads happen through Medusa's S3-compatible file provider (R2 S3 API) or
 * the provisioning tools; this Worker never accepts writes and never lists.
 */
export interface Env {
  MEDIA: R2Bucket
}

const ALLOWED = /^(demo|media)\/[A-Za-z0-9/_.-]{1,200}\.(svg|png|jpe?g|webp|avif)$/

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405 })
    const key = decodeURIComponent(new URL(req.url).pathname.slice(1))
    if (key === "health") return Response.json({ service: "foulad-os-media", ok: true })
    if (!ALLOWED.test(key) || key.includes("..")) return new Response("Not found", { status: 404 })
    const obj = await env.MEDIA.get(key, { onlyIf: req.headers, range: req.headers })
    if (!obj) return new Response("Not found", { status: 404 })
    const headers = new Headers()
    obj.writeHttpMetadata(headers)
    headers.set("etag", obj.httpEtag)
    headers.set("cache-control", "public, max-age=86400, stale-while-revalidate=604800")
    headers.set("access-control-allow-origin", "*")
    headers.set("x-content-type-options", "nosniff")
    // SVGs are served with a locked-down CSP so embedded scripts can never run.
    if (key.endsWith(".svg")) headers.set("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
    if (!("body" in obj)) return new Response(null, { status: 304, headers })
    return new Response(req.method === "HEAD" ? null : (obj as R2ObjectBody).body, { headers })
  },
}
