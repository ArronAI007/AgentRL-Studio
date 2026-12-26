import { parseServerConfig } from "@agentrl/config";
import { PgBossQueue } from "@agentrl/job-queue";
import {
  LocalArtifactStore,
  S3ArtifactStore,
  type ArtifactStore,
} from "./artifacts.js";
import { buildApp } from "./app.js";
import { createDatabase } from "./db/client.js";
import { ControlPlaneService } from "./service.js";
import { Stage2Service } from "./stage2.js";
import { Stage3Service } from "./stage3.js";
import { Stage4Service } from "./stage4.js";

const config = parseServerConfig();
const { db, pool } = createDatabase(config.AGENTRL_DATABASE_URL);
const queue = new PgBossQueue(config.AGENTRL_DATABASE_URL);
await queue.start();
let artifacts: ArtifactStore;
if (config.AGENTRL_ARTIFACT_STORE === "s3") {
  const s3 = new S3ArtifactStore({
    endpoint: config.AGENTRL_S3_ENDPOINT!,
    region: config.AGENTRL_S3_REGION,
    bucket: config.AGENTRL_S3_BUCKET!,
    accessKeyId: config.AGENTRL_S3_ACCESS_KEY_ID!,
    secretAccessKey: config.AGENTRL_S3_SECRET_ACCESS_KEY!,
  });
  await s3.ensureBucket();
  artifacts = s3;
} else {
  artifacts = new LocalArtifactStore(config.AGENTRL_ARTIFACT_ROOT);
}

const stage2 = new Stage2Service(db, pool, artifacts);
const app = await buildApp({
  service: new ControlPlaneService(db, pool),
  stage2,
  stage3: new Stage3Service(db, stage2),
  stage4: new Stage4Service(db),
  queue,
  artifacts,
  apiToken: config.AGENTRL_API_TOKEN,
  ...(config.AGENTRL_READ_TOKEN
    ? { readToken: config.AGENTRL_READ_TOKEN }
    : {}),
  ...(config.AGENTRL_OPERATOR_TOKEN
    ? { operatorToken: config.AGENTRL_OPERATOR_TOKEN }
    : {}),
  internalToken: config.AGENTRL_INTERNAL_TOKEN,
  maxArtifactBytes: config.AGENTRL_MAX_ARTIFACT_BYTES,
  ...(config.AGENTRL_CORS_ORIGIN
    ? { corsOrigin: config.AGENTRL_CORS_ORIGIN }
    : {}),
});

let stopping = false;
async function shutdown(): Promise<void> {
  if (stopping) {
    return;
  }
  stopping = true;
  await app.close();
  await queue.stop();
  await pool.end();
}

process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());

await app.listen({
  host: config.AGENTRL_API_HOST,
  port: config.AGENTRL_API_PORT,
});
