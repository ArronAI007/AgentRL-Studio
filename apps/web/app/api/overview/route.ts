import { loadOverview } from "@/lib/overview";
import { sessionToken, unauthorized } from "@/lib/server-api";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const token = sessionToken(request);
  if (!token) {
    return unauthorized();
  }

  const result = await loadOverview(
    token,
    new URL(request.url).searchParams.get("projectId"),
  );
  return result.ok ? Response.json(result.overview) : result.response;
}
