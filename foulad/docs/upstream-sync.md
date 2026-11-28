# Upstream synchronization strategy

## Repository model

- `sfoulad/foulad-os` is a **GitHub fork** of `medusajs/medusa` (full history,
  MIT licence and Enterprise licence notice preserved). GitHub forks of public
  repositories are public; nothing confidential is committed. Secrets live in
  Railway and Cloudflare, and secret scanning with push protection is on.
- Branches: `develop` mirrors upstream `develop`. **`foulad/main` (default branch)**
  = an upstream **release tag** + the `foulad/` tree + `.github/workflows/foulad-*.yml`.
- Remotes: `origin` = fork, `upstream` = `https://github.com/medusajs/medusa.git`.

## Why build from npm, not from the monorepo source

The deployed app pins `@medusajs/*` packages to the **exact version of the release
tag** `foulad/main` is based on (currently `v2.23.1`). Builds stay reproducible
(lockfile, ~6 min image build instead of building 35 packages), and the fork's
source and the deployed bytes describe the same release. If a core fix is ever
needed before upstream ships it, apply it as a minimal commit on `foulad/main`
under `packages/` and switch that one package to a workspace build; record it
below.

## Upgrade procedure (each Medusa release)

```bash
git fetch upstream --tags
git checkout -b chore/medusa-2.x.y foulad/main
git merge v2.x.y            # upstream tag; conflicts only possible in files listed below
cd foulad/apps/backend && npm install @medusajs/{medusa,framework,cli,admin-sdk,js-sdk,test-utils,icons}@2.x.y --save-exact
npx medusa db:migrate && npm run test:unit && npm run test:integration:http
node ../../tools/e2e/acceptance.mjs   # against a local seeded stack
```
Open a PR into `foulad/main`; after CI, deploy (see [deployment.md](deployment.md)).
Also run `gh workflow list --all` and disable any **new** upstream workflows on the
fork (they become active when first registered).

## Upstream files modified

**None.** All Foulad changes are additions:
`foulad/**`, `.github/workflows/foulad-ci.yml`, `.github/workflows/foulad-security.yml`.
Upstream GitHub workflows are disabled through the GitHub API (repository setting,
not a file change). Keep this list current if that ever changes.
