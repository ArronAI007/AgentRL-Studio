import {
  controlApi,
  sessionToken,
  unauthorized,
} from "@/lib/server-api";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const token = sessionToken(request);
  if (!token) {
    return unauthorized();
  }
  const { id } = await context.params;
  const lastEventId = request.headers.get("last-event-id");
  const response = await controlApi(
    token,
    `/v1/rollouts/${encodeURIComponent(id)}/events`,
    {
      headers: lastEventId ? { "last-event-id": lastEventId } : {},
    },
  );
  if (!response.ok || !response.body) {
    return Response.json(
      {
        error: {
          code: "event_stream_unavailable",
          message: await response.text(),
        },
      },
      { status: response.status },
    );
  }

  return new Response(response.body, {
    status: 200,
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
    },
  });
}
