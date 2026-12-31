// @vitest-environment jsdom
import * as React from "react"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { http, HttpResponse } from "msw"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SessionProvider } from "@/components/auth/session-provider"
import type { ReactionSummary } from "@/lib/api/contracts"
import { server } from "@/mocks/server"
import { ReactionButtons } from "../reaction-buttons"

const { pushMock } = vi.hoisted(() => ({ pushMock: vi.fn() }))

vi.mock("next/navigation", () => ({
  usePathname: () => "/watch/abc",
  useRouter: () => ({ push: pushMock }),
}))

beforeEach(() => pushMock.mockClear())

function Harness({ isLoggedIn }: { isLoggedIn: boolean }) {
  const [summary, setSummary] = React.useState<ReactionSummary>({
    likes: 1,
    dislikes: 0,
    my_reaction: null,
  })
  return (
    <SessionProvider
      initialSession={{ userId: "", email: "", channelSlug: "", isLoggedIn }}
    >
      <ReactionButtons path="/api/r" summary={summary} onChange={setSummary} />
    </SessionProvider>
  )
}

describe("<ReactionButtons />", () => {
  it("likes, and a second click takes it back", async () => {
    const user = userEvent.setup()
    const calls: string[] = []
    server.use(
      http.put("/api/r", async ({ request }) => {
        calls.push(`PUT ${await request.text()}`)
        return HttpResponse.json({ likes: 2, dislikes: 0, my_reaction: "like" })
      }),
      http.delete("/api/r", () => {
        calls.push("DELETE")
        return HttpResponse.json({ likes: 1, dislikes: 0, my_reaction: null })
      })
    )
    render(<Harness isLoggedIn />)

    await user.click(screen.getByRole("button", { name: "Like (1)" }))
    const liked = await screen.findByRole("button", { name: "Like (2)" })
    expect(liked).toHaveAttribute("aria-pressed", "true")
    await user.click(liked)

    expect(
      await screen.findByRole("button", { name: "Like (1)" })
    ).toHaveAttribute("aria-pressed", "false")
    expect(calls).toEqual(['PUT {"type":"like"}', "DELETE"])
  })

  it("sends who is not signed in to sign in, without calling", async () => {
    const user = userEvent.setup()
    render(<Harness isLoggedIn={false} />)

    await user.click(screen.getByRole("button", { name: "Dislike (0)" }))

    expect(pushMock).toHaveBeenCalledWith("/login?next=%2Fwatch%2Fabc")
  })
})
