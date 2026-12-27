import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { loadOverview } from "@/lib/overview";
import {
  controlApi,
  sessionCookieName,
} from "@/lib/server-api";
import type { Overview } from "@/lib/types";

export async function studioSession(): Promise<string> {
  const cookie = (await cookies()).get(sessionCookieName)?.value;
  if (!cookie) {
    redirect("/");
  }
  try {
    return decodeURIComponent(cookie);
  } catch {
    redirect("/");
  }
}

export async function studioOverview(
  requestedProjectId?: string,
): Promise<Overview> {
  const token = await studioSession();
  const result = await loadOverview(token, requestedProjectId ?? null);
  if (!result.ok) {
    if (result.response.status === 401) {
      redirect("/");
    }
    if (result.response.status === 404) {
      notFound();
    }
    throw new Error(`Control API request failed: ${result.response.status}`);
  }
  return result.overview;
}

export async function studioApi<T>(
  token: string,
  pathname: string,
): Promise<T> {
  const response = await controlApi(token, pathname);
  if (response.status === 401) {
    redirect("/");
  }
  if (response.status === 404) {
    notFound();
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as
      | { error?: { message?: string } }
      | null;
    throw new Error(
      body?.error?.message ?? `Control API request failed: ${response.status}`,
    );
  }
  return (await response.json()) as T;
}

export async function studioArtifactText(
  token: string,
  digest: string | undefined,
): Promise<{ content: string; truncated: boolean } | null> {
  if (!digest) {
    return null;
  }
  const response = await controlApi(
    token,
    `/v1/artifacts/${encodeURIComponent(digest)}`,
  );
  if (response.status === 401) {
    redirect("/");
  }
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`Artifact request failed: ${response.status}`);
  }
  const raw = await response.text();
  let content = raw;
  try {
    content = JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    // Non-JSON artifacts remain readable as text.
  }
  const limit = 30_000;
  return {
    content: content.slice(0, limit),
    truncated: content.length > limit,
  };
}

export function queryValue(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}
