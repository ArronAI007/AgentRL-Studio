export interface ApiRequestOptions {
  method?: "GET" | "POST" | "PUT";
  body?: BodyInit | null;
  headers?: HeadersInit;
}

export const sessionCookieName = "agentrl_session";

export async function controlApi(
  token: string,
  pathname: string,
  options: ApiRequestOptions = {},
): Promise<Response> {
  const baseUrl = process.env.AGENTRL_API_URL ?? "http://api:4000";

  return fetch(`${baseUrl.replace(/\/$/, "")}${pathname}`, {
    ...options,
    cache: "no-store",
    headers: {
      authorization: `Bearer ${token}`,
      ...options.headers,
    },
  });
}

export function sessionToken(request: Request): string | null {
  const authorization = request.headers.get("authorization");
  if (authorization?.startsWith("Bearer ")) {
    const token = authorization.slice("Bearer ".length).trim();
    if (token) {
      return token;
    }
  }

  const cookies = request.headers.get("cookie");
  if (!cookies) {
    return null;
  }
  for (const part of cookies.split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name !== sessionCookieName) {
      continue;
    }
    try {
      return decodeURIComponent(value.join("=")) || null;
    } catch {
      return null;
    }
  }
  return null;
}

export function unauthorized(): Response {
  return Response.json(
    {
      error: {
        code: "unauthorized",
        message: "Sign in with a valid AgentRL API token",
      },
    },
    { status: 401 },
  );
}

export function proxyError(response: Response, body: string): Response {
  try {
    return Response.json(JSON.parse(body), { status: response.status });
  } catch {
    // Preserve non-JSON failures as a readable message.
  }
  return Response.json(
    { error: { code: "control_api_error", message: body } },
    { status: response.status },
  );
}
