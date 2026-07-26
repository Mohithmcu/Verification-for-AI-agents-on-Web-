# ── Build stage ────────────────────────────────────────────────────────────────
FROM node:20-alpine AS builder
WORKDIR /app

# Copy root workspace files
COPY package.json package-lock.json tsconfig.base.json ./

# Copy only the registry package (and its deps)
COPY packages/registry/package.json ./packages/registry/
RUN npm install --workspace=packages/registry --ignore-scripts

COPY packages/registry ./packages/registry
RUN npm run build --workspace=packages/registry

# ── Runtime stage ──────────────────────────────────────────────────────────────
FROM node:20-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production

# Only copy what's needed to run
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/registry/dist ./packages/registry/dist
COPY --from=builder /app/packages/registry/public ./packages/registry/public
COPY --from=builder /app/packages/registry/package.json ./packages/registry/package.json
COPY --from=builder /app/package.json ./package.json

# Data directory for SQLite
RUN mkdir -p /app/data && chown node:node /app/data
VOLUME ["/app/data"]

EXPOSE 4002
USER node

CMD ["node", "packages/registry/dist/server.js"]
