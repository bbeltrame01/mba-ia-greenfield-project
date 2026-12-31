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

const reaction = await import("@/app/api/videos/[publicId]/reaction/route")
const comments = await import("@/app/api/videos/[publicId]/comments/route")
const comment = await import("@/app/api/comments/[commentId]/route")
const subscription = await import(
  "@/app/api/channels/[nickname]/subscription/route"
)
const liked = await import("@/app/api/liked-videos/route")
const { setSession } = await import("@/lib/auth/session")
const { env } = await import("@/lib/env")

const video = { params: Promise.resolve({ publicId: "abc" }) }
const channel = (nickname: string) => ({
  params: Promise.resolve({ nickname }),
})
const request = (path: string, init?: RequestInit) =>
  new Request(`http://localhost${path}`, init)
const signIn = () =>
  setSession({
    accessToken: "at",
    refreshToken: "rt",
    userId: "",
    email: "maria@example.com",
    channelSlug: "maria",
  })

/** Records what reaches the API. */
function capture(method: "get" | "put" | "post" | "delete", path: string) {
  const seen: { url: string; authorization: string | null; body: string }[] = []
  server.use(
    http[method](`${env.API_URL}${path}`, async ({ request }) => {
      seen.push({
        url: request.url,
        authorization: request.headers.get("authorization"),
        body: await request.text(),
      })
      return HttpResponse.json({})
    })
  )
  return seen
}

beforeEach(() => cookieMap.clear())

describe("BFF of likes, comments and subscriptions", () => {
  it("lets anyone read, adding the token only of who is signed in", async () => {
    const seen = capture("get", "/videos/abc/reaction")

    await reaction.GET(request("/api/videos/abc/reaction"), video)
    await signIn()
    await reaction.GET(request("/api/videos/abc/reaction"), video)

    expect(seen.map((call) => call.authorization)).toEqual([null, "Bearer at"])
  })

  it.each([
    ["reacting", () => reaction.PUT(request("/x", { method: "PUT" }), video)],
    ["commenting", () => comments.POST(request("/x", { method: "POST" }), video)],
    [
      "subscribing",
      () =>
        subscription.PUT(request("/x", { method: "PUT" }), channel("maria")),
    ],
    ["the liked videos", () => liked.GET(request("/api/liked-videos"))],
  ])("refuses %s without signing in", async (_, call) => {
    expect((await call()).status).toBe(401)
  })

  it("sends the choice, the text and the page on", async () => {
    await signIn()
    const reacted = capture("put", "/videos/abc/reaction")
    const listed = capture("get", "/videos/abc/comments")
    const likedList = capture("get", "/liked-videos")

    await reaction.PUT(
      request("/api/videos/abc/reaction", {
        method: "PUT",
        body: '{"type":"like"}',
      }),
      video
    )
    await comments.GET(request("/api/videos/abc/comments?page=2"), video)
    await liked.GET(request("/api/liked-videos?page=3"))

    expect(reacted[0].body).toBe('{"type":"like"}')
    expect(new URL(listed[0].url).search).toBe("?page=2")
    expect(new URL(likedList[0].url).search).toBe("?page=3")
  })

  it("does not let ids of the URL reach other routes of the API", async () => {
    await signIn()

    const badChannel = await subscription.PUT(
      request("/x", { method: "PUT" }),
      channel("../auth")
    )
    const badComment = await comment.DELETE(
      request("/x", { method: "DELETE" }),
      { params: Promise.resolve({ commentId: "../videos" }) }
    )

    expect(badChannel.status).toBe(404)
    expect(badComment.status).toBe(404)
  })
})
