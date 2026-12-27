import {
  controlApi,
  proxyError,
  sessionToken,
  unauthorized,
} from "@/lib/server-api";

export async function POST(request: Request): Promise<Response> {
  const token = sessionToken(request);
  if (!token) {
    return unauthorized();
  }
  const payload = await request.json();
  const response = await controlApi(token, "/v1/rollouts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    return proxyError(response, await response.text());
  }
  return Response.json(await response.json(), { status: 201 });
}
