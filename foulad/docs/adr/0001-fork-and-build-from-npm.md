# ADR 0001: Genuine fork, Foulad code in `foulad/`, deploy from pinned npm packages
Status: accepted (2026-11-28)

**Context.** The fork must keep upstream history and stay upgradable, and it must
contain the deployed application. Building all 35+ monorepo packages for every
deploy is slow and couples Foulad to upstream build tooling.

**Decision.** `foulad/main` = upstream release tag + `foulad/` tree. The backend
pins `@medusajs/*` to that tag's exact npm version (lockfile, Docker). No upstream
files are modified; upstream workflows are disabled through repository settings.

**Consequences.** Merges of upstream tags are conflict-free. Core patches, if ever
needed, are explicit and listed in upstream-sync.md.
