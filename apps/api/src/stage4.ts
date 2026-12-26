import type { Principal } from "@agentrl/auth";
import type { ExecutionPolicy } from "@agentrl/domain";
import { contentDigest } from "@agentrl/domain";
import { and, count, desc, eq, inArray, type SQL } from "drizzle-orm";
import type { Database } from "./db/client.js";
import {
  environmentVersions,
  executionPolicies,
  pluginManifests,
  projects,
  rollouts,
  taskVersions,
  teamMembers,
  teams,
  verifierVersions,
} from "./db/schema.js";
import { ApiError } from "./errors.js";

export interface CreateTeamInput {
  id: string;
  projectId: string;
  name: string;
  createdBy: string;
}

export interface ExecutionPolicyInput {
  runtime: "docker" | "kubernetes" | "slurm";
  sandboxNetwork: "none" | "bridge";
  maxActiveRollouts: number;
  requireRewardIntegrity: boolean;
  labels: Record<string, string>;
}

export interface RolloutAdmissionInput {
  projectId: string;
  taskVersionId: string;
  verifierVersionId: string;
}

export interface RegisterPluginInput {
  id: string;
  version: string;
  projectId: string;
  kind: "environment" | "verifier" | "trainer" | "harness" | "policy";
  entrypoint: string;
  configSchema: Record<string, unknown>;
  capabilities: Record<string, boolean>;
  packageDigest?: string;
  files: Array<{
    path: string;
    digest: string;
    sizeBytes: number;
  }>;
  registeredBy: string;
}

export class Stage4Service {
  constructor(readonly db: Database) {}

  async createTeam(input: CreateTeamInput): Promise<Record<string, unknown>> {
    await this.#requireProject(input.projectId);
    const [row] = await this.db
      .insert(teams)
      .values(input)
      .onConflictDoNothing()
      .returning();
    if (!row) {
      throw new ApiError(409, "team_exists", `Team already exists: ${input.id}`);
    }
    return { ...row, createdAt: row.createdAt.toISOString() };
  }

  async listTeams(
    principal: Principal,
    projectId = "",
  ): Promise<Record<string, unknown>[]> {
    const rows = await this.db
      .select()
      .from(teams)
      .where(projectId ? eq(teams.projectId, projectId) : undefined)
      .orderBy(desc(teams.createdAt));
    const visible = await this.#visibleTeams(principal);
    return (visible === null
      ? rows
      : rows.filter((row) => visible.has(row.id))
    ).map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
  }

  async addTeamMember(
    teamId: string,
    principalId: string,
    role: "member" | "admin",
  ): Promise<Record<string, unknown>> {
    const [team] = await this.db
      .select()
      .from(teams)
      .where(eq(teams.id, teamId))
      .limit(1);
    if (!team) {
      throw new ApiError(404, "team_not_found", `Team not found: ${teamId}`);
    }
    const [membership] = await this.db
      .insert(teamMembers)
      .values({ teamId, principalId, role })
      .onConflictDoUpdate({
        target: [teamMembers.teamId, teamMembers.principalId],
        set: { role },
      })
      .returning();
    if (!membership) {
      throw new ApiError(500, "team_member_failed", "Team membership was not stored");
    }
    return {
      ...membership,
      createdAt: membership.createdAt.toISOString(),
    };
  }

  async assertCanPublishResource(
    principal: Principal,
    projectId: string,
    visibility: "project" | "private",
    ownerTeamId?: string,
  ): Promise<void> {
    if (!ownerTeamId && visibility === "project") {
      return;
    }
    if (!ownerTeamId) {
      throw new ApiError(
        400,
        "owner_team_required",
        "Private resources require ownerTeamId",
      );
    }
    const [team] = await this.db
      .select()
      .from(teams)
      .where(eq(teams.id, ownerTeamId))
      .limit(1);
    if (!team || team.projectId !== projectId) {
      throw new ApiError(400, "invalid_owner_team", "Owner team is not in project");
    }
    const visible = await this.#visibleTeams(principal);
    if (visible !== null && !visible.has(ownerTeamId)) {
      throw new ApiError(
        403,
        "team_access_denied",
        "Principal is not a member of the owner team",
      );
    }
  }

  async listEnvironments(
    principal: Principal,
    projectId = "",
  ): Promise<Record<string, unknown>[]> {
    const rows = await this.db
      .select()
      .from(environmentVersions)
      .where(projectId ? eq(environmentVersions.projectId, projectId) : undefined)
      .orderBy(desc(environmentVersions.createdAt));
    const visibleTeams = await this.#visibleTeams(principal);
    return rows
      .filter((row) =>
        canReadResource(
          principal,
          row.visibility,
          row.ownerTeamId,
          visibleTeams,
        ),
      )
      .map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
  }

  async listVerifiers(
    principal: Principal,
    projectId = "",
  ): Promise<Record<string, unknown>[]> {
    const rows = await this.db
      .select()
      .from(verifierVersions)
      .where(projectId ? eq(verifierVersions.projectId, projectId) : undefined)
      .orderBy(desc(verifierVersions.createdAt));
    const visibleTeams = await this.#visibleTeams(principal);
    return rows
      .filter((row) =>
        canReadResource(
          principal,
          row.visibility,
          row.ownerTeamId,
          visibleTeams,
        ),
      )
      .map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
  }

  async assertResourceRefsReadable(
    principal: Principal,
    refs: { environmentId: string; verifierId: string },
  ): Promise<void> {
    await this.#assertEnvironmentAccess(principal, refs.environmentId);
    await this.#assertVerifierAccess(principal, refs.verifierId);
  }

  async assertTasksAccessible(
    principal: Principal,
    taskVersionIds: string[],
  ): Promise<void> {
    for (const taskVersionId of new Set(taskVersionIds)) {
      await this.#assertTaskAccess(principal, taskVersionId);
    }
  }

  async assertRolloutReadable(
    principal: Principal,
    rolloutId: string,
  ): Promise<void> {
    const [rollout] = await this.db
      .select({
        taskVersionId: rollouts.taskVersionId,
        verifierVersionId: rollouts.verifierVersionId,
      })
      .from(rollouts)
      .where(eq(rollouts.id, rolloutId))
      .limit(1);
    if (!rollout) {
      throw new ApiError(404, "rollout_not_found", `Rollout not found: ${rolloutId}`);
    }
    await this.#assertTaskAccess(principal, rollout.taskVersionId);
    await this.#assertVerifierAccess(principal, rollout.verifierVersionId);
  }

  async filterReadableRollouts<T extends { id: string }>(
    principal: Principal,
    candidates: T[],
  ): Promise<T[]> {
    const visible: T[] = [];
    for (const candidate of candidates) {
      try {
        await this.assertRolloutReadable(principal, candidate.id);
        visible.push(candidate);
      } catch (error) {
        if (!(error instanceof ApiError) || error.statusCode !== 403) {
          throw error;
        }
      }
    }
    return visible;
  }

  async checkRolloutAdmission(
    principal: Principal,
    input: RolloutAdmissionInput,
  ): Promise<ExecutionPolicy> {
    await this.#assertTaskAccess(principal, input.taskVersionId);
    await this.#assertVerifierAccess(principal, input.verifierVersionId);
    const policy = await getProjectExecutionPolicy(this.db, input.projectId);
    await assertProjectRolloutCapacity(
      this.db,
      input.projectId,
      1,
      policy.maxActiveRollouts,
    );
    return policy;
  }

  async getExecutionPolicy(projectId: string): Promise<ExecutionPolicy> {
    await this.#requireProject(projectId);
    return getProjectExecutionPolicy(this.db, projectId);
  }

  async upsertExecutionPolicy(
    projectId: string,
    input: ExecutionPolicyInput,
    updatedBy: string,
  ): Promise<ExecutionPolicy> {
    await this.#requireProject(projectId);
    await this.db
      .insert(executionPolicies)
      .values({
        projectId,
        ...input,
        updatedBy,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: executionPolicies.projectId,
        set: {
          ...input,
          updatedBy,
          updatedAt: new Date(),
        },
      });
    return getProjectExecutionPolicy(this.db, projectId);
  }

  async registerPlugin(
    input: RegisterPluginInput,
  ): Promise<Record<string, unknown>> {
    await this.#requireProject(input.projectId);
    const manifest = {
      id: input.id,
      version: input.version,
      projectId: input.projectId,
      kind: input.kind,
      entrypoint: input.entrypoint,
      configSchema: input.configSchema,
      capabilities: input.capabilities,
      ...(input.packageDigest ? { packageDigest: input.packageDigest } : {}),
      files: input.files,
    };
    const digest = contentDigest(manifest);
    const [row] = await this.db
      .insert(pluginManifests)
      .values({
        id: input.id,
        version: input.version,
        projectId: input.projectId,
        kind: input.kind,
        entrypoint: input.entrypoint,
        digest,
        manifest,
        status: "declared",
        registeredBy: input.registeredBy,
      })
      .onConflictDoNothing()
      .returning();
    if (!row) {
      throw new ApiError(
        409,
        "plugin_exists",
        `Plugin already registered: ${input.id}@${input.version}`,
      );
    }
    return { ...row, createdAt: row.createdAt.toISOString() };
  }

  async listPlugins(
    projectId = "",
    kind = "",
  ): Promise<Record<string, unknown>[]> {
    const conditions: SQL[] = [];
    if (projectId) {
      conditions.push(eq(pluginManifests.projectId, projectId));
    }
    if (kind) {
      conditions.push(eq(pluginManifests.kind, kind));
    }
    const rows = await this.db
      .select()
      .from(pluginManifests)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(pluginManifests.createdAt));
    return rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async #assertTaskAccess(
    principal: Principal,
    taskVersionId: string,
  ): Promise<void> {
    const [task] = await this.db
      .select({
        environmentId: taskVersions.environmentId,
        verifierId: taskVersions.verifierVersionId,
      })
      .from(taskVersions)
      .where(eq(taskVersions.id, taskVersionId))
      .limit(1);
    if (!task) {
      throw new ApiError(404, "task_not_found", `Task not found: ${taskVersionId}`);
    }
    await this.#assertEnvironmentAccess(principal, task.environmentId);
    await this.#assertVerifierAccess(principal, task.verifierId);
  }

  async #assertEnvironmentAccess(
    principal: Principal,
    environmentId: string,
  ): Promise<void> {
    const [row] = await this.db
      .select({
        visibility: environmentVersions.visibility,
        ownerTeamId: environmentVersions.ownerTeamId,
      })
      .from(environmentVersions)
      .where(eq(environmentVersions.id, environmentId))
      .limit(1);
    if (!row) {
      throw new ApiError(
        400,
        "invalid_environment",
        `Environment not found: ${environmentId}`,
      );
    }
    await this.#assertResourceReadable(
      principal,
      row.visibility,
      row.ownerTeamId,
      "environment",
    );
  }

  async #assertVerifierAccess(
    principal: Principal,
    verifierId: string,
  ): Promise<void> {
    const [row] = await this.db
      .select({
        visibility: verifierVersions.visibility,
        ownerTeamId: verifierVersions.ownerTeamId,
      })
      .from(verifierVersions)
      .where(eq(verifierVersions.id, verifierId))
      .limit(1);
    if (!row) {
      throw new ApiError(
        400,
        "invalid_verifier",
        `Verifier not found: ${verifierId}`,
      );
    }
    await this.#assertResourceReadable(
      principal,
      row.visibility,
      row.ownerTeamId,
      "verifier",
    );
  }

  async #assertResourceReadable(
    principal: Principal,
    visibility: string,
    ownerTeamId: string | null,
    label: string,
  ): Promise<void> {
    const visibleTeams = await this.#visibleTeams(principal);
    if (
      !canReadResource(
        principal,
        visibility,
        ownerTeamId,
        visibleTeams,
      )
    ) {
      throw new ApiError(403, `${label}_access_denied`, `Private ${label} is not available to this principal`);
    }
  }

  async #visibleTeams(principal: Principal): Promise<Set<string> | null> {
    if (principal.roles.includes("admin")) {
      return null;
    }
    const rows = await this.db
      .select({ teamId: teamMembers.teamId })
      .from(teamMembers)
      .where(eq(teamMembers.principalId, principal.id));
    return new Set(rows.map((row) => row.teamId));
  }

  async #requireProject(projectId: string): Promise<void> {
    const [project] = await this.db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);
    if (!project) {
      throw new ApiError(404, "project_not_found", `Project not found: ${projectId}`);
    }
  }
}

export function canReadResource(
  principal: Principal,
  visibility: string,
  ownerTeamId: string | null,
  visibleTeams: Set<string> | null,
): boolean {
  return (
    visibility === "project" ||
    principal.roles.includes("admin") ||
    (ownerTeamId !== null && visibleTeams?.has(ownerTeamId) === true)
  );
}

export async function getProjectExecutionPolicy(
  db: Database,
  projectId: string,
): Promise<ExecutionPolicy> {
  const [row] = await db
    .select()
    .from(executionPolicies)
    .where(eq(executionPolicies.projectId, projectId))
    .limit(1);
  return row
    ? {
        projectId: row.projectId,
        runtime: row.runtime as ExecutionPolicy["runtime"],
        sandboxNetwork:
          row.sandboxNetwork as ExecutionPolicy["sandboxNetwork"],
        maxActiveRollouts: row.maxActiveRollouts,
        requireRewardIntegrity: row.requireRewardIntegrity,
        labels: row.labels,
        updatedBy: row.updatedBy,
        updatedAt: row.updatedAt.toISOString(),
      }
    : {
        projectId,
        runtime: "docker",
        sandboxNetwork: "bridge",
        maxActiveRollouts: 8,
        requireRewardIntegrity: true,
        labels: {},
        updatedBy: "system",
        updatedAt: new Date(0).toISOString(),
      };
}

export async function assertProjectRolloutCapacity(
  db: Database,
  projectId: string,
  pending: number,
  maximum: number,
): Promise<void> {
  const [active] = await db
    .select({ total: count() })
    .from(rollouts)
    .where(
      and(
        eq(rollouts.projectId, projectId),
        inArray(rollouts.status, ["queued", "running", "verifying"]),
      ),
    );
  if ((active?.total ?? 0) + pending > maximum) {
    throw new ApiError(
      429,
      "execution_quota_exceeded",
      `Project rollout quota exceeded: active=${active?.total ?? 0}, pending=${pending}, maximum=${maximum}`,
    );
  }
}
