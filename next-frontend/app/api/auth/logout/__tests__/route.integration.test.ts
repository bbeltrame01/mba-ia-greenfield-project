import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { server } from "@/mocks/server";
import { http, HttpResponse } from "msw";
import { env } from "@/lib/env";

const cookieMap = new Map<string, string>();

vi.mock("next/headers", () => ({
  cookies: vi.fn().mockResolvedValue({
    get: (name: string) =>
      cookieMap.has(name) ? { name, value: cookieMap.get(name)! } : undefined,
    set: (name: string, value: string) => { cookieMap.set(name, value); },
    delete: (name: string) => { cookieMap.delete(name); },
  }),
}));

let POST: (req: Request) => Promise<Response>;

beforeAll(async () => {
  ({ POST } = await import("@/app/api/auth/logout/route"));
});

const { setSession, getSession } = await import("@/lib/auth/session");

beforeEach(async () => {
  cookieMap.clear();
  await setSession({
    accessToken: "active-at",
    refreshToken: "active-rt",
    userId: "u1",
    email: "alice@example.com",
    channelSlug: "alice",
  });
});

function makeRequest() {
  return new Request("http://localhost/api/auth/logout", {
    method: "POST",
    headers: { "x-forwarded-for": "203.0.113.7" },
  });
}

describe("POST /api/auth/logout", () => {
  it("returns 204 and destroys the session on success", async () => {
    const res = await POST(makeRequest());
    expect(res.status).toBe(204);

    const session = await getSession();
    expect(session.isLoggedIn).toBeFalsy();
  });

  it("returns 204 and still destroys session even when upstream returns 401", async () => {
    server.use(
      http.post(`${env.API_URL}/auth/logout`, () =>
        new HttpResponse(null, { status: 401 })
      )
    );
    const res = await POST(makeRequest());
    expect(res.status).toBe(204);

    const session = await getSession();
    expect(session.isLoggedIn).toBeFalsy();
  });

  it("revokes the session upstream even when the access token has expired", async () => {
    const refreshedWith: unknown[] = [];
    const revokedWith: (string | null)[] = [];
    server.use(
      http.post(`${env.API_URL}/auth/logout`, ({ request }) => {
        const authorization = request.headers.get("authorization");
        revokedWith.push(authorization);
        const expired = authorization !== "Bearer renewed-at";
        return new HttpResponse(null, { status: expired ? 401 : 204 });
      }),
      http.post(`${env.API_URL}/auth/refresh`, async ({ request }) => {
        refreshedWith.push(await request.json());
        return HttpResponse.json({ access_token: "renewed-at", refresh_token: "renewed-rt" });
      })
    );
    const res = await POST(makeRequest());
    expect(res.status).toBe(204);
    expect(refreshedWith).toEqual([{ refresh_token: "active-rt" }]);
    expect(revokedWith).toEqual(["Bearer active-at", "Bearer renewed-at"]);
    expect((await getSession()).isLoggedIn).toBeFalsy();
  });

  it("returns 204 and destroys the session when the API is unreachable", async () => {
    server.use(http.post(`${env.API_URL}/auth/logout`, () => HttpResponse.error()));
    const res = await POST(makeRequest());
    expect(res.status).toBe(204);
    expect((await getSession()).isLoggedIn).toBeFalsy();
  });

  it("forwards the client address so the API limits each person separately", async () => {
    let forwardedFor: string | null = null;
    server.use(
      http.post(`${env.API_URL}/auth/logout`, ({ request }) => {
        forwardedFor = request.headers.get("x-forwarded-for");
        return new HttpResponse(null, { status: 204 });
      })
    );
    await POST(makeRequest());
    expect(forwardedFor).toBe("203.0.113.7");
  });
});
