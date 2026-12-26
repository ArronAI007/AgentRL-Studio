FROM node:22-alpine

RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages ./packages
COPY apps/control-worker/package.json ./apps/control-worker/package.json
RUN pnpm install --frozen-lockfile --filter @agentrl/control-worker...

COPY apps/control-worker ./apps/control-worker
RUN pnpm --filter "@agentrl/control-worker..." build

WORKDIR /app/apps/control-worker
CMD ["node", "dist/main.js"]
