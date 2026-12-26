import {
  BUILT_IN_ADAPTERS,
  type AdapterDescriptor,
} from "@agentrl/adapter-api";
import { desc, eq } from "drizzle-orm";
import type { Database } from "./db/client.js";
import { environmentVersions } from "./db/schema.js";

export class Stage3Service {
  constructor(readonly db: Database) {}

  listAdapters(): AdapterDescriptor[] {
    return BUILT_IN_ADAPTERS.map((adapter) => ({
      ...adapter,
      capabilities: { ...adapter.capabilities },
    }));
  }

  async listEnvironments(projectId = ""): Promise<Record<string, unknown>[]> {
    const rows = await this.db
      .select()
      .from(environmentVersions)
      .where(
        projectId ? eq(environmentVersions.projectId, projectId) : undefined,
      )
      .orderBy(desc(environmentVersions.createdAt));
    return rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    }));
  }
}
