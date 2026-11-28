# syntax=docker/dockerfile:1.7
# Foulad OS backend (Medusa 2.23.1). Reproducible: pinned base image, npm ci from lockfile.
FROM node:22.22-bookworm-slim AS build
# Same npm as the lockfile author for byte-identical dependency resolution.
RUN npm install -g npm@11.19.1 --no-audit --no-fund
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 MEDUSA_DISABLE_TELEMETRY=true
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx medusa build && cd .medusa/server && npm ci --omit=dev --no-audit --no-fund

FROM node:22.22-bookworm-slim AS runtime
ENV NODE_ENV=production MEDUSA_DISABLE_TELEMETRY=true PORT=9000
WORKDIR /app
# Run as the unprivileged "node" user; the image contains no secrets.
COPY --from=build --chown=node:node /app/.medusa/server ./
COPY --chown=node:node scripts/start.sh ./start.sh
USER node
EXPOSE 9000
CMD ["sh", "./start.sh"]
