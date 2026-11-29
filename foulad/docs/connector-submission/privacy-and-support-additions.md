# Proposed additions to sedra.one (publish after owner approval)

## Privacy policy: replace the "AI assistants" section

**AI assistants (Sedra MCP connector)**

A business owner can connect an AI assistant, such as Claude, to one business through the Sedra MCP connector at
mcp.sedra.one. The owner signs in with their Sedra account, chooses the business, and chooses what the assistant may do.

- *What the assistant can access:* only the chosen business, and only the permissions granted, for example reports,
  products, orders, bookings and the website. Customer email addresses and phone numbers are masked. Team settings,
  credentials, payment gateway settings and business verification documents are never available to assistants.
- *What Sedra receives:* the requests the assistant makes (tool names and their inputs). Sedra does not receive your
  conversation, chat history or memory from the AI provider.
- *What Sedra stores:* each request in the business's activity history, with personal details masked (retained with
  the business's records). The connection itself (assistant name, permissions, dates) is also stored. Access and
  refresh tokens are stored only in encrypted form. Access tokens expire after one hour, and refresh tokens after
  30 days unless renewed.
- *Human approval:* recording or refunding payments, publishing the website, bulk price changes, deletions and
  cancellations are only proposals until a person approves them in the Sedra app. Sedra never moves money on an
  assistant's behalf.
- *Control:* the owner can change permissions or disconnect the assistant at any time in the Sedra app. Disconnecting
  stops access immediately.
- *Third parties:* the AI provider's own privacy policy applies to what you type into the assistant and to the
  responses it receives from Sedra.

## Support page: add

**AI assistants.** To connect Claude or another assistant, see https://developers.sedra.one/ai/claude/. For a problem
with a connected assistant, email *(support address to confirm)* with your business name and the time of the request.
Disconnect an assistant at any time in the Sedra app under AI & Integrations.

## Attribution

Not applicable to MCP. (The open-data attribution for block locations belongs to the address feature, when deployed.)
