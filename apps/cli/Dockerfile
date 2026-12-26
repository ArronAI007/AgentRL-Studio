FROM node:22-alpine

WORKDIR /app
ENV COREPACK_HOME=/tmp/agentrl-corepack
COPY deployments/docker/install-pnpm.sh /tmp/install-pnpm.sh
RUN sh /tmp/install-pnpm.sh

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/domain/package.json ./packages/domain/package.json
COPY packages/sdk-ts/package.json ./packages/sdk-ts/package.json
COPY apps/cli/package.json ./apps/cli/package.json
RUN pnpm install --frozen-lockfile --filter @agentrl/cli...

COPY packages ./packages
COPY apps/cli ./apps/cli
RUN pnpm --filter "@agentrl/cli..." build

ENTRYPOINT ["node", "/app/apps/cli/dist/index.js"]
