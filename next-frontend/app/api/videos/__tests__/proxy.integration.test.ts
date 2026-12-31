import { http, HttpResponse } from "msw"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { server } from "@/mocks/server"

const cookieMap = new Map<string, string>()

vi.mock("next/headers", () => ({
  cookies: vi.fn().mockResolvedValue({
    get: (name: string) =>
      cookieMap.has(name) ? { name, value: cookieMap.get(name)! } : undefined,
    set: (name: string, value: string) => {
      cookieMap.set(name, value)
    },
    delete: (name: string) => {
      cookieMap.delete(name)
    },
  }),
}))

const { GET: mine } = await import("@/app/api/videos/mine/route")
const { PATCH } = await import("@/app/api/videos/[publicId]/route")
const { GET: stream } = await import("@/app/api/videos/[publicId]/stream/route")
const { getSession, setSession } = await import("@/lib/auth/session")
const { env } = await import("@/lib/env")

const params = (publicId: string) => ({ params: Promise.resolve({ publicId }) })
const signIn = () =>
  setSession({
    accessToken: "at",
    refreshToken: "rt",
    userId: "",
    email: "maria@example.com",
    channelSlug: "maria",
  })

beforeEach(() => cookieMap.clear())

describe("BFF of videos", () => {
  it("refuses a person who is not signed in, without calling the API", async () => {
    const response = await mine(new Request("http://localhost/api/videos/mine"))

    expect(response.status).toBe(401)
  })

  it("sends the query, the token and the client address to the API", async () => {
    await signIn()
    let seen: Request | undefined
    server.use(
      http.get(`${env.API_URL}/videos/mine`, ({ request }) => {
        seen = request
        return HttpResponse.json({ items: [], total: 0, page: 2, limit: 12 })
      })
    )

    const response = await mine(
      new Request("http://localhost/api/videos/mine?page=2", {
        headers: { "x-forwarded-for": "203.0.113.7" },
      })
    )

    expect(response.status).toBe(200)
    expect(new URL(seen!.url).search).toBe("?page=2")
    expect(seen!.headers.get("authorization")).toBe("Bearer at")
    expect(seen!.headers.get("x-forwarded-for")).toBe("203.0.113.7")
  })

  it("renews an expired token and sends the same body again", async () => {
    await signIn()
    const bodies: string[] = []
    server.use(
      http.patch(`${env.API_URL}/videos/abc`, async ({ request }) => {
        bodies.push(await request.text())
        return bodies.length === 1
          ? new HttpResponse(null, { status: 401 })
          : HttpResponse.json({ title: "New" })
      }),
      http.post(`${env.API_URL}/auth/refresh`, () =>
        HttpResponse.json({ access_token: "at2", refresh_token: "rt2" })
      )
    )

    const response = await PATCH(
      new Request("http://localhost/api/videos/abc", {
        method: "PATCH",
        body: JSON.stringify({ title: "New" }),
      }),
      params("abc")
    )

    expect(response.status).toBe(200)
    expect(bodies).toEqual(['{"title":"New"}', '{"title":"New"}'])
  })

  describe("when the API refuses the token", () => {
    const readMine = () =>
      mine(
        new Request("http://localhost/api/videos/mine", {
          headers: { "x-forwarded-for": "203.0.113.7" },
        })
      )

    beforeEach(async () => {
      await signIn()
      server.use(
        http.get(`${env.API_URL}/videos/mine`, () =>
          new HttpResponse(null, { status: 401 })
        )
      )
    })

    it("renews it in the name of the person, not of the frontend server", async () => {
      let forwardedFor: string | null = null
      server.use(
        http.post(`${env.API_URL}/auth/refresh`, ({ request }) => {
          forwardedFor = request.headers.get("x-forwarded-for")
          return HttpResponse.json({ access_token: "at2", refresh_token: "rt2" })
        })
      )

      await readMine()

      expect(forwardedFor).toBe("203.0.113.7")
    })

    it.each([429, 503])(
      "keeps the session when the renewal is refused for now (%i)",
      async (status) => {
        server.use(
          http.post(`${env.API_URL}/auth/refresh`, () =>
            HttpResponse.json(
              { statusCode: status, error: "REFUSED", message: "Try again" },
              { status }
            )
          )
        )

        // Together, because both calls share the same renewal.
        const responses = await Promise.all([readMine(), readMine()])

        for (const response of responses) {
          expect(response.status).toBe(status)
          expect(await response.json()).toMatchObject({ message: "Try again" })
        }
        expect(await getSession()).toMatchObject({
          isLoggedIn: true,
          refreshToken: "rt",
        })
      }
    )

    it("ends the session when the refresh token is no longer good", async () => {
      server.use(
        http.post(`${env.API_URL}/auth/refresh`, () =>
          new HttpResponse(null, { status: 401 })
        )
      )

      expect((await readMine()).status).toBe(401)
      expect((await getSession()).isLoggedIn).toBeFalsy()
    })
  })

  it("hands the redirect to storage to the browser", async () => {
    server.use(
      http.get(`${env.API_URL}/videos/abc/stream`, () =>
        new HttpResponse(null, {
          status: 302,
          headers: { location: "http://storage.test/file?signature=1" },
        })
      )
    )

    const response = await stream(
      new Request("http://localhost/api/videos/abc/stream"),
      params("abc")
    )

    expect(response.status).toBe(302)
    expect(response.headers.get("location")).toBe(
      "http://storage.test/file?signature=1"
    )
  })

  it("does not let the id of the URL reach other routes of the API", async () => {
    const response = await stream(
      new Request("http://localhost/api/videos/x/stream"),
      params("../auth")
    )

    expect(response.status).toBe(404)
  })
})
