// Generates docs/mcp-tool-catalog.md from the live capability registry.
//   BASE_URL=... TOKEN=fos_ai_... node gen-tool-catalog.mjs > ../../docs/mcp-tool-catalog.md
const base = (process.env.BASE_URL || "http://localhost:9000").replace(/\/$/, "")
const r = await fetch(`${base}/foulad/agent/capabilities`, { headers: { authorization: `Bearer ${process.env.TOKEN}` } })
const { capabilities } = await r.json()
const tool = (n) => n.replace(/\./g, "_")
const props = (s) => Object.entries(s.properties ?? {}).map(([k, v]) => `\`${k}\`${(s.required ?? []).includes(k) ? "*" : ""}`).join(", ") || "none"
let out = `# MCP tool catalog\n\nGenerated from the live capability registry (\`GET /foulad/agent/capabilities\`). ${capabilities.length} capabilities + 2 gateway tools.\nMCP tool name = capability name with dots replaced by underscores. \`*\` = required. Tenant-scoped tools also accept \`tenant\`; writes also take \`idempotency_key\`* and \`dry_run\`.\n\n`
out += `| MCP tool | Kind | Scope | Min role | Inputs | Description |\n| --- | --- | --- | --- | --- | --- |\n`
out += `| \`select_business\` | session | – | – | \`tenant\`* | Sets the default business for the MCP session (validated against your memberships). |\n| \`current_business\` | session | – | – | none | Shows the selected business. |\n`
for (const c of capabilities.sort((a, b) => a.name.localeCompare(b.name))) {
  const kind = c.action === "sensitive" ? "**sensitive (approval)**" : c.action
  out += `| \`${tool(c.name)}\` | ${kind} | \`${c.scope}\` | ${c.tenant_scoped ? c.min_role : "platform"} | ${props(c.input_schema)} | ${c.description.replace(/\|/g, "/")} |\n`
}
out += `\n## Credential presets\n\n- **read_only**: all \`*:read\` scopes.\n- **operator**: all scopes except \`payments:sensitive\`.\n- **custom**: any subset of scopes (Admin API).\n\nRoles per business: \`viewer < operator < manager < owner\`. A call needs the scope **and** the role.\n`
process.stdout.write(out)
