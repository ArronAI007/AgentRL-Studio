import { z } from "zod";

const nonEmpty = z.string().trim().min(1);

export const serverConfigSchema = z.object({
  AGENTRL_ENV: z.enum(["development", "test", "production"]).default("development"),
  AGENTRL_API_HOST: z.string().default("0.0.0.0"),
  AGENTRL_API_PORT: z.coerce.number().int().positive().default(4000),
  AGENTRL_DATABASE_URL: nonEmpty,
  AGENTRL_ARTIFACT_ROOT: nonEmpty.default(".data/artifacts"),
  AGENTRL_MAX_ARTIFACT_BYTES: z.coerce
    .number()
    .int()
    .min(1_048_576)
    .max(1_073_741_824)
    .default(67_108_864),
  AGENTRL_ARTIFACT_STORE: z.enum(["local", "s3"]).default("local"),
  AGENTRL_S3_ENDPOINT: z.string().url().optional(),
  AGENTRL_S3_REGION: z.string().trim().min(1).default("us-east-1"),
  AGENTRL_S3_BUCKET: nonEmpty.optional(),
  AGENTRL_S3_ACCESS_KEY_ID: nonEmpty.optional(),
  AGENTRL_S3_SECRET_ACCESS_KEY: nonEmpty.optional(),
  AGENTRL_API_TOKEN: nonEmpty,
  AGENTRL_READ_TOKEN: nonEmpty.optional(),
  AGENTRL_OPERATOR_TOKEN: nonEmpty.optional(),
  AGENTRL_INTERNAL_TOKEN: nonEmpty,
  AGENTRL_CORS_ORIGIN: z.string().url().optional(),
}).superRefine((config, context) => {
  if (config.AGENTRL_ARTIFACT_STORE === "s3") {
    for (const key of [
      "AGENTRL_S3_ENDPOINT",
      "AGENTRL_S3_BUCKET",
      "AGENTRL_S3_ACCESS_KEY_ID",
      "AGENTRL_S3_SECRET_ACCESS_KEY",
    ] as const) {
      if (!config[key]) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `${key} is required when AGENTRL_ARTIFACT_STORE=s3`,
        });
      }
    }
  }
  if (config.AGENTRL_READ_TOKEN === config.AGENTRL_API_TOKEN) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["AGENTRL_READ_TOKEN"],
      message: "AGENTRL_READ_TOKEN must differ from AGENTRL_API_TOKEN",
    });
  }
  if (config.AGENTRL_OPERATOR_TOKEN === config.AGENTRL_API_TOKEN) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["AGENTRL_OPERATOR_TOKEN"],
      message: "AGENTRL_OPERATOR_TOKEN must differ from AGENTRL_API_TOKEN",
    });
  }
  if (
    config.AGENTRL_OPERATOR_TOKEN &&
    config.AGENTRL_OPERATOR_TOKEN === config.AGENTRL_READ_TOKEN
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["AGENTRL_OPERATOR_TOKEN"],
      message: "AGENTRL_OPERATOR_TOKEN must differ from AGENTRL_READ_TOKEN",
    });
  }
});

export const workerConfigSchema = z.object({
  AGENTRL_API_URL: z.string().url(),
  AGENTRL_INTERNAL_TOKEN: nonEmpty,
  AGENTRL_WORKER_ID: z.string().trim().min(1).optional(),
  AGENTRL_WORKER_POLL_MS: z.coerce.number().int().min(250).default(1000),
  AGENTRL_EXECUTION_RUNTIME: z
    .enum(["docker", "kubernetes", "slurm"])
    .default("docker"),
});

export type ServerConfig = z.infer<typeof serverConfigSchema>;
export type WorkerConfig = z.infer<typeof workerConfigSchema>;

export function parseServerConfig(
  env: NodeJS.ProcessEnv = process.env,
): ServerConfig {
  return serverConfigSchema.parse(env);
}

export function parseWorkerConfig(
  env: NodeJS.ProcessEnv = process.env,
): WorkerConfig {
  return workerConfigSchema.parse(env);
}
