import {
  controlApi,
  proxyError,
  sessionCookieName,
} from "@/lib/server-api";

export async function POST(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => null)) as
    | { token?: unknown }
    | null;
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  if (!token) {
    return Response.json(
      {
        error: {
          code: "token_required",
          message: "API token is required",
        },
      },
      { status: 400 },
    );
  }

  const validation = await controlApi(token, "/v1/projects");
  if (!validation.ok) {
    return proxyError(validation, await validation.text());
  }

  const forwardedProto = request.headers.get("x-forwarded-proto");
  const secure =
    forwardedProto === "https" || new URL(request.url).protocol === "https:";
  const cookie = [
    `${sessionCookieName}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    "Max-Age=43200",
    ...(secure ? ["Secure"] : []),
  ].join("; ");

  return Response.json(
    { authenticated: true },
    {
      headers: {
        "cache-control": "no-store",
        "set-cookie": cookie,
      },
    },
  );
}

export async function DELETE(): Promise<Response> {
  return Response.json(
    { authenticated: false },
    {
      headers: {
        "cache-control": "no-store",
        "set-cookie": `${sessionCookieName}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`,
      },
    },
  );
}
