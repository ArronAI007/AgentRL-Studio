import { afterEach, describe, expect, it, vi } from "vitest";
import {
  controlApi,
  proxyError,
  sessionCookieName,
  sessionToken,
  unauthorized,
} from "../lib/server-api";

describe("web server API session", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("forwards only the caller's token", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ tasks: [] }));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("AGENTRL_API_TOKEN", "admin-token-must-not-be-used");

    await controlApi("viewer-token", "/v1/tasks");

    expect(fetchMock).toHaveBeenCalledWith(
      "http://api:4000/v1/tasks",
      expect.objectContaining({
        headers: { authorization: "Bearer viewer-token" },
      }),
    );
  });

  it("reads an explicit bearer token before the session cookie", () => {
    const request = new Request("http://localhost/api/overview", {
      headers: {
        authorization: "Bearer operator-token",
        cookie: `${sessionCookieName}=viewer-token`,
      },
    });

    expect(sessionToken(request)).toBe("operator-token");
  });

  it("decodes a session cookie and returns a structured 401 without one", () => {
    const request = new Request("http://localhost/api/overview", {
      headers: {
        cookie: `${sessionCookieName}=${encodeURIComponent("token/value")}`,
      },
    });

    expect(sessionToken(request)).toBe("token/value");
    expect(sessionToken(new Request("http://localhost/api/overview"))).toBeNull();
    expect(unauthorized().status).toBe(401);
  });

  it("preserves structured Control API errors without double encoding", async () => {
    const error = {
      error: {
        code: "invalid_experiment",
        message: "Experiment belongs to another project",
      },
    };
    const response = proxyError(
      new Response(null, { status: 400 }),
      JSON.stringify(error),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(error);
  });

  it("wraps non-JSON upstream failures as text", async () => {
    const response = proxyError(
      new Response(null, { status: 502 }),
      "upstream unavailable",
    );

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: {
        code: "control_api_error",
        message: "upstream unavailable",
      },
    });
  });
});
