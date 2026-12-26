FROM node:22-alpine

RUN apk add --no-cache docker-cli git tar python3 \
    && npm install -g @earendil-works/pi-coding-agent@1.12.0
ENV COREPACK_HOME=/tmp/agentrl-corepack
COPY deployments/docker/install-pnpm.sh /tmp/install-pnpm.sh
RUN sh /tmp/install-pnpm.sh
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/config/package.json ./packages/config/package.json
COPY packages/domain/package.json ./packages/domain/package.json
COPY services/harness-worker/package.json ./services/harness-worker/package.json
COPY services/pi-worker/package.json ./services/pi-worker/package.json
RUN pnpm install --frozen-lockfile --filter @agentrl/pi-worker...

COPY packages ./packages
COPY services/harness-worker ./services/harness-worker
COPY services/pi-worker ./services/pi-worker
COPY examples/harnesses/pi-compatible-smoke.mjs /opt/agentrl/pi-compatible-smoke.mjs
RUN pnpm --filter "@agentrl/pi-worker..." build

WORKDIR /app/services/pi-worker
CMD ["node", "dist/main.js"]
