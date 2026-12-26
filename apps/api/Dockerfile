FROM node:22-alpine

WORKDIR /app
ENV COREPACK_HOME=/tmp/agentrl-corepack
COPY deployments/docker/install-pnpm.sh /tmp/install-pnpm.sh
RUN sh /tmp/install-pnpm.sh

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/domain/package.json ./packages/domain/package.json
COPY packages/auth/package.json ./packages/auth/package.json
COPY packages/config/package.json ./packages/config/package.json
COPY packages/adapter-api/package.json ./packages/adapter-api/package.json
COPY packages/job-queue/package.json ./packages/job-queue/package.json
COPY apps/api/package.json ./apps/api/package.json
RUN pnpm install --frozen-lockfile --filter @agentrl/api...

COPY packages ./packages
COPY apps/api ./apps/api
RUN pnpm --filter "@agentrl/api..." build

WORKDIR /app/apps/api
EXPOSE 4000
CMD ["node", "dist/server.js"]
