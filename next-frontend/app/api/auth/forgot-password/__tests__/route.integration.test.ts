import { describe, it, expect, beforeAll } from "vitest";
import { server } from "@/mocks/server";
import { http, HttpResponse } from "msw";
import { env } from "@/lib/env";

let POST: (req: Request) => Promise<Response>;

beforeAll(async () => {
  ({ POST } = await import("@/app/api/auth/forgot-password/route"));
});

function makeRequest(body: Record<string, unknown>) {
  return new Request("http://localhost/api/auth/forgot-password", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.7" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/auth/forgot-password", () => {
  it("returns 204 with no body and no cookie for a valid email", async () => {
    const res = await POST(makeRequest({ email: "alice@example.com" }));
    expect(res.status).toBe(204);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("returns 204 for an unknown email (anti-enumeration — same response)", async () => {
    server.use(
      http.post(`${env.API_URL}/auth/forgot-password`, () =>
        new HttpResponse(null, { status: 204 })
      )
    );
    const res = await POST(makeRequest({ email: "unknown@example.com" }));
    expect(res.status).toBe(204);
  });

  it("returns 400 with ApiErrorEnvelope for badrequest@example.com (reserved trigger)", async () => {
    const res = await POST(makeRequest({ email: "badrequest@example.com" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body).toMatchObject({ statusCode: 400, error: "VALIDATION_FAILED" });
  });

  it("forwards the client address so the API limits each person separately", async () => {
    let forwardedFor: string | null = null;
    server.use(
      http.post(`${env.API_URL}/auth/forgot-password`, ({ request }) => {
        forwardedFor = request.headers.get("x-forwarded-for");
        return new HttpResponse(null, { status: 204 });
      })
    );
    await POST(makeRequest({ email: "alice@example.com" }));
    expect(forwardedFor).toBe("203.0.113.7");
  });
});
