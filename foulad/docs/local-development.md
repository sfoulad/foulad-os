# Local development

Prerequisites: Node ≥ 22.22, npm 11.19.1, Docker.

```bash
docker compose -f foulad/infra/docker-compose.dev.yml up -d   # Postgres 16 :55432, Redis :56379
cd foulad/apps/backend
cp .env.template .env   # local values: see docs/environment.md (a dev .env is created by the setup)
npm ci
npx medusa db:migrate
npm run seed:demo       # writes .seed-secrets.json (gitignored)
npm run dev             # http://localhost:9000, admin at /app
```

Workers (separate terminals):
```bash
cd foulad/apps/mcp-gateway && npm ci && npm run dev                      # :8790
cd foulad/apps/storefront && npm ci && npx wrangler dev --port 8787 --var MEDUSA_URL:http://localhost:9000 --var PUBLISHABLE_KEY:<pk>
```

Tests:
```bash
cd foulad/apps/backend && npm run test:unit && npm run test:integration:http
cd foulad/tools/e2e && node acceptance.mjs
cd foulad/apps/mcp-gateway && node --test test/*.test.mjs
cd foulad/apps/storefront && node --test test/*.test.mjs
```
