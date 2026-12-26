export interface ApiRequestOptions {
  method?: "GET" | "POST" | "PUT";
  body?: BodyInit | null;
  headers?: HeadersInit;
}

export async function controlApi(
  pathname: string,
  options: ApiRequestOptions = {},
): Promise<Response> {
  const baseUrl = process.env.AGENTRL_API_URL ?? "http://api:4000";
  const token = process.env.AGENTRL_API_TOKEN;
  if (!token) {
    throw new Error("AGENTRL_API_TOKEN is required by the web server");
  }

  return fetch(`${baseUrl.replace(/\/$/, "")}${pathname}`, {
    ...options,
    cache: "no-store",
    headers: {
      authorization: `Bearer ${token}`,
      ...options.headers,
    },
  });
}

export function proxyError(response: Response, body: string): Response {
  return Response.json(
    { error: { code: "control_api_error", message: body } },
    { status: response.status },
  );
}

