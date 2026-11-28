# Foulad OS backend

Medusa 2.23.1 application with Foulad modules. See `/foulad/README.md` and `/foulad/docs/`.

- Dev: `npm run dev` (needs `foulad/infra/docker-compose.dev.yml`)
- Tests: `npm run test:unit`, `npm run test:integration:http`
- Deploy: pushes to `foulad/main` that touch `foulad/apps/backend/**` deploy to Railway (Foulad-OS, Amsterdam) automatically.
