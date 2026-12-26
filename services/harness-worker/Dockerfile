FROM node:22-alpine

RUN corepack enable
WORKDIR /app
COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY packages ./packages
COPY services/harness-worker/package.json ./services/harness-worker/package.json
RUN pnpm install --filter @agentrl/harness-worker...

COPY services/harness-worker ./services/harness-worker
RUN pnpm --filter @agentrl/harness-worker build

WORKDIR /app/services/harness-worker
CMD ["node", "dist/cli.js"]

