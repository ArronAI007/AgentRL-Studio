FROM node:22-alpine

WORKDIR /app
ENV COREPACK_HOME=/tmp/agentrl-corepack
COPY deployments/docker/install-pnpm.sh /tmp/install-pnpm.sh
RUN sh /tmp/install-pnpm.sh
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/domain/package.json ./packages/domain/package.json
COPY packages/adapter-api/package.json ./packages/adapter-api/package.json
COPY packages/job-queue/package.json ./packages/job-queue/package.json
COPY apps/control-worker/package.json ./apps/control-worker/package.json
RUN pnpm install --frozen-lockfile --filter @agentrl/control-worker...

COPY packages ./packages
COPY apps/control-worker ./apps/control-worker
RUN pnpm --filter "@agentrl/control-worker..." build

WORKDIR /app/apps/control-worker
CMD ["node", "dist/main.js"]
