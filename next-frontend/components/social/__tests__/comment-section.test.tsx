// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { http, HttpResponse } from "msw"
import { afterEach, describe, expect, it, vi } from "vitest"

import { SessionProvider } from "@/components/auth/session-provider"
import type { Comment } from "@/lib/api/contracts"
import { server } from "@/mocks/server"
import { CommentSection } from "../comment-section"

vi.mock("next/navigation", () => ({
  usePathname: () => "/watch/abc",
  useRouter: () => ({ push: vi.fn() }),
}))

const PATH = "/api/videos/abc/comments"

const comment = (changes: Partial<Comment>): Comment => ({
  id: "c1",
  parent_id: null,
  body: "First",
  author: { nickname: "joao", name: "Joao" },
  own: false,
  reply_count: 0,
  likes: 0,
  dislikes: 0,
  my_reaction: null,
  created_at: "2026-02-02T00:00:00.000Z",
  ...changes,
})

const list = (items: Comment[], count = items.length) =>
  http.get(PATH, () =>
    HttpResponse.json({
      items,
      total: items.length,
      comment_count: count,
      page: 1,
      limit: 12,
    })
  )

const renderAs = (isLoggedIn: boolean) =>
  render(
    <SessionProvider
      initialSession={{ userId: "", email: "", channelSlug: "", isLoggedIn }}
    >
      <CommentSection publicId="abc" />
    </SessionProvider>
  )

afterEach(() => vi.restoreAllMocks())

describe("<CommentSection />", () => {
  it("shows the comments to anyone and asks to sign in to write", async () => {
    server.use(list([comment({})]))
    renderAs(false)

    expect(await screen.findByText("First")).toBeInTheDocument()
    expect(screen.getByRole("heading")).toHaveTextContent("1 Comment")
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/login?next=%2Fwatch%2Fabc"
    )
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "Delete" })
    ).not.toBeInTheDocument()
  })

  it("adds a comment and a reply", async () => {
    const user = userEvent.setup()
    const sent: unknown[] = []
    server.use(
      list([comment({})]),
      http.post(PATH, async ({ request }) => {
        const body = (await request.json()) as {
          body: string
          parent_id?: string
        }
        sent.push(body)
        return HttpResponse.json(
          comment({
            id: `new${sent.length}`,
            body: body.body,
            parent_id: body.parent_id ?? null,
            own: true,
          }),
          { status: 201 }
        )
      })
    )
    renderAs(true)
    await screen.findByText("First")

    await user.type(screen.getByLabelText("Add a comment"), "  Mine  ")
    await user.click(screen.getByRole("button", { name: "Comment" }))
    expect(await screen.findByText("Mine")).toBeInTheDocument()

    const first = screen.getByText("First").closest("li")!
    await user.click(within(first).getByRole("button", { name: "Reply" }))
    await user.type(screen.getByLabelText("Add a reply"), "Answer")
    await user.click(
      within(screen.getByLabelText("Add a reply").closest("form")!).getByRole(
        "button",
        { name: "Reply" }
      )
    )

    expect(await screen.findByText("Answer")).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Hide 1 reply" })
    ).toBeInTheDocument()
    expect(screen.getByRole("heading")).toHaveTextContent("3 Comments")
    expect(sent).toEqual([
      { body: "Mine" },
      { body: "Answer", parent_id: "c1" },
    ])
  })

  it("deletes a comment of the person, with its replies", async () => {
    const user = userEvent.setup()
    vi.spyOn(window, "confirm").mockReturnValue(true)
    server.use(
      list([comment({ own: true, reply_count: 2 })], 3),
      http.delete("/api/comments/c1", () => new HttpResponse(null, { status: 204 }))
    )
    renderAs(true)

    await user.click(await screen.findByRole("button", { name: "Delete" }))

    await waitFor(() =>
      expect(screen.queryByText("First")).not.toBeInTheDocument()
    )
    expect(screen.getByRole("heading")).toHaveTextContent("0 Comments")
  })
})
