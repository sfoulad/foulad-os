/**
 * MCP connectivity test with the official MCP SDK client, against the QA fixtures (qa-fixtures.mjs): the operator is a
 * manager of qa-shop and a viewer of noqat, isolation_readonly a viewer of arab-backup, finance a manager of qa-shop
 * and arab-backup with payments:sensitive.
 *   MCP_URL=http://localhost:8790/mcp SECRETS=../backend/.seed-secrets.json \
 *   [SEDRA_API_URL=http://localhost:9000 DEV_AUTH_SECRET=...] node --test test/mcp-e2e.test.mjs
 * Isolation: the product the operator creates is named after this run (RUN_ID) and deleted at the end (the deletion
 * is an approval request; with SEDRA_API_URL and DEV_AUTH_SECRET a test admin approves it, so no draft with stock is
 * left in qa-shop for other suites to trip over).
 */
import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import crypto from "node:crypto"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"
import { RUN_ID, runTag, sleep, api, devSignIn } from "../../../tools/e2e/lib/fixtures.mjs"

const MCP_URL = process.env.MCP_URL || "http://localhost:8790/mcp"
const S = JSON.parse(fs.readFileSync(process.env.SECRETS || "../backend/.seed-secrets.json", "utf8"))

async function connect(token) {
  const client = new Client({ name: "foulad-mcp-e2e", version: "1.0.0" })
  const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), { requestInit: { headers: { authorization: `Bearer ${token}` } } })
  await client.connect(transport)
  return client
}
const parse = (r) => r.structuredContent ?? JSON.parse(r.content[0].text.replace(/^SECURITY NOTICE[^\n]*\n\n/, ""))
const created = [] // product ids this run created through MCP

// Remove this run's products: the operator requests the deletion (an approval request) and, when the backend URL and the
// developer sign-in secret are given, the test admin approves it. Otherwise the product stays a draft (never on sale).
test.after(async () => {
  if (!created.length) return
  const c = await connect(S.api_clients.operator.token)
  // The operator credential is shared by concurrent runs, so its write rate limit may be reached: wait and retry.
  let del
  for (let i = 0; i < 6; i++) {
    del = parse(await c.callTool({ name: "catalog_products_delete", arguments: { tenant: "qa-shop", ids: created, idempotency_key: runTag("mcp-cleanup"), reason: "automated test cleanup" } }))
    if (del?.error?.code !== "rate_limited") break
    await sleep(Math.min(65_000, (del.error.details?.retry_after_ms ?? 10_000) + 500))
  }
  await c.close()
  const base = process.env.SEDRA_API_URL, secret = process.env.DEV_AUTH_SECRET
  const approval = del?.approval_id ?? del?.data?.approval_id
  if (!base || !secret || !approval) { console.log(`# cleanup: ${created.length} draft product(s) left; deletion ${approval ? `pending approval ${approval}` : JSON.stringify(del?.error ?? del).slice(0, 160)}`); return }
  const client = api(base)
  const token = await devSignIn(client, secret, process.env.SUPERADMIN_EMAIL || "superadmin@foulad-os.test", "mcp-e2e cleanup")
  const d = await client.http("POST", `/sedra/app/approvals/${approval}/decide`, { token, body: { decision: "approve" } })
  console.log(`# cleanup: product deletion ${d.json?.status ?? d.status}`)
})

test("rejects missing credential", async () => {
  const res = await fetch(MCP_URL, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "x", version: "1" } } }) })
  assert.equal(res.status, 401)
  assert.match(res.headers.get("www-authenticate") ?? "", /Bearer/i)
})

test("OAuth discovery metadata is published", async () => {
  const origin = new URL(MCP_URL).origin
  const as = await (await fetch(`${origin}/.well-known/oauth-authorization-server`)).json()
  assert.ok(as.authorization_endpoint && as.token_endpoint && as.registration_endpoint)
  assert.ok(as.code_challenge_methods_supported.includes("S256"))
})

test("operator: discover, select business, manage product, query inventory, report", async () => {
  const c = await connect(S.api_clients.operator.token)
  const info = c.getServerVersion()
  assert.equal(info.name, "sedra")
  const { tools } = await c.listTools()
  const names = tools.map((t) => t.name)
  for (const n of ["tenants_list", "select_business", "catalog_products_create", "inventory_levels_list", "reports_sales_summary"]) assert.ok(names.includes(n), n)
  // The operator preset never includes payments:sensitive, so refunds are not offered to it at all.
  assert.ok(!names.includes("orders_refund"), "orders_refund must be hidden without payments:sensitive")
  assert.ok(tools.find((t) => t.name === "catalog_products_search").annotations.readOnlyHint)

  // QA fixtures: operator is manager of qa-shop and viewer of noqat.
  const biz = parse(await c.callTool({ name: "tenants_list", arguments: {} }))
  assert.deepEqual(biz.data.map((b) => b.handle).sort(), ["noqat", "qa-shop"])

  const sel = parse(await c.callTool({ name: "select_business", arguments: { tenant: "qa-shop" } }))
  assert.equal(sel.data.selected, "qa-shop")

  const key = `mcp-${RUN_ID}-${crypto.randomBytes(4).toString("hex")}`
  const product = parse(await c.callTool({ name: "catalog_products_create", arguments: { title: `MCP Desk Lamp ${key}`, title_ar: "مصباح مكتب", status: "draft", variants: [{ title: "Default", price: 8.5, initial_stock: 4 }], idempotency_key: key } }))
  assert.equal(product.ok, true, JSON.stringify(product))
  created.push(product.data.id)

  const inv = await c.callTool({ name: "inventory_levels_list", arguments: { product_id: product.data.id } })
  assert.match(inv.content[0].text, /^SECURITY NOTICE/)
  assert.equal(parse(inv).data[0].stocked_quantity, 4)

  const rep = parse(await c.callTool({ name: "reports_sales_summary", arguments: {} }))
  assert.equal(rep.ok, true)
  await c.close()
})

test("unauthorized MCP operations are rejected", async () => {
  // QA fixtures: isolation_readonly is a read-only viewer of arab-backup only.
  const c = await connect(S.api_clients.isolation_readonly.token)
  const cross = await c.callTool({ name: "catalog_products_search", arguments: { tenant: "qa-shop" } })
  assert.equal(cross.isError, true)
  assert.equal(parse(cross).error.code, "tenant_forbidden")
  const write = await c.callTool({ name: "catalog_products_create", arguments: { tenant: "arab-backup", title: "x", variants: [{ price: 1 }], idempotency_key: runTag("mcp-ro-write") } })
  assert.equal(parse(write).error.code, "forbidden")
  const sel = parse(await c.callTool({ name: "select_business", arguments: { tenant: "qa-shop" } }))
  assert.equal(sel.ok, false)
  await c.close()
})

test("sensitive MCP operations only create approval requests; refunds stay approval-gated", async () => {
  // QA fixtures: finance is a manager of qa-shop and arab-backup with read scopes plus payments:sensitive.
  const c = await connect(S.api_clients.finance.token)
  const r = parse(await c.callTool({ name: "orders_list", arguments: { tenant: "qa-shop" } }))
  assert.equal(r.ok, true, JSON.stringify(r))
  const fake = parse(await c.callTool({ name: "catalog_products_delete", arguments: { tenant: "qa-shop", ids: ["prod_does_not_exist"], idempotency_key: runTag("del") } }))
  assert.equal(fake.ok, false) // finance lacks catalog:write
  const { tools } = await c.listTools()
  const refund = tools.find((t) => t.name === "orders_refund")
  assert.ok(refund, "orders_refund is offered to a credential with payments:sensitive")
  assert.ok(refund.annotations.destructiveHint)
  const caps = JSON.parse((await c.readResource({ uri: "sedra://capabilities" })).contents[0].text)
  assert.equal(caps.find((x) => x.name === "orders.refund").requires_approval, true)
  // Nothing is refunded by the assistant: an unknown order is refused, and a real one would only become an approval.
  const res = parse(await c.callTool({ name: "orders_refund", arguments: { tenant: "qa-shop", order_id: "order_does_not_exist", idempotency_key: runTag("refund") } }))
  assert.notEqual(res.status, "success", JSON.stringify(res))
  assert.ok(res.ok === false || res.status === "pending_approval", JSON.stringify(res))
  await c.close()
})
