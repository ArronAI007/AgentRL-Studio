FROM node:22-alpine

RUN corepack enable
RUN apk add --no-cache docker-cli git tar python3 \
    && npm install -g @mariozechner/pi-coding-agent
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages ./packages
COPY services/harness-worker/package.json ./services/harness-worker/package.json
COPY services/pi-worker/package.json ./services/pi-worker/package.json
RUN pnpm install --frozen-lockfile --filter @agentrl/pi-worker...

COPY services/harness-worker ./services/harness-worker
COPY services/pi-worker ./services/pi-worker
COPY examples/harnesses/pi-compatible-smoke.mjs /opt/agentrl/pi-compatible-smoke.mjs
RUN pnpm --filter "@agentrl/pi-worker..." build

WORKDIR /app/services/pi-worker
CMD ["node", "dist/main.js"]
