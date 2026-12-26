FROM node:22-alpine AS dependencies
WORKDIR /app
ENV COREPACK_HOME=/tmp/agentrl-corepack
COPY deployments/docker/install-pnpm.sh /tmp/install-pnpm.sh
RUN sh /tmp/install-pnpm.sh
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/web/package.json ./apps/web/package.json
RUN pnpm install --frozen-lockfile --filter @agentrl/web...

FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=dependencies /app ./
COPY --from=dependencies /tmp/agentrl-corepack /tmp/agentrl-corepack
ENV COREPACK_HOME=/tmp/agentrl-corepack
COPY apps/web ./apps/web
RUN corepack pnpm --filter @agentrl/web build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/apps/web/.next/standalone ./
COPY --from=builder /app/apps/web/.next/static ./apps/web/.next/static
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
