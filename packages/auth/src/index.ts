export type Role = "viewer" | "operator" | "admin";

export type Permission =
  | "project:read"
  | "task:write"
  | "rollout:read"
  | "rollout:write"
  | "experiment:write"
  | "team:manage"
  | "policy:manage"
  | "plugin:manage"
  | "worker:internal"
  | "admin:write";

const rolePermissions: Record<Role, ReadonlySet<Permission>> = {
  viewer: new Set(["project:read", "rollout:read"]),
  operator: new Set([
    "project:read",
    "task:write",
    "rollout:read",
    "rollout:write",
    "experiment:write",
  ]),
  admin: new Set([
    "project:read",
    "task:write",
    "rollout:read",
    "rollout:write",
    "experiment:write",
    "team:manage",
    "policy:manage",
    "plugin:manage",
    "worker:internal",
    "admin:write",
  ]),
};

export interface Principal {
  id: string;
  roles: Role[];
}

export function can(principal: Principal, permission: Permission): boolean {
  return principal.roles.some((role) => rolePermissions[role].has(permission));
}
