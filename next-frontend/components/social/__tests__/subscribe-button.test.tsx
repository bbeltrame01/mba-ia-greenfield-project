// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { http, HttpResponse } from "msw"
import { describe, expect, it, vi } from "vitest"

import { SessionProvider } from "@/components/auth/session-provider"
import { server } from "@/mocks/server"
import { SubscribeButton } from "../subscribe-button"

vi.mock("next/navigation", () => ({
  usePathname: () => "/channel/joao",
  useRouter: () => ({ push: vi.fn() }),
}))

const PATH = "/api/channels/joao/subscription"

const renderSignedIn = () =>
  render(
    <SessionProvider
      initialSession={{
        userId: "",
        email: "",
        channelSlug: "maria",
        isLoggedIn: true,
      }}
    >
      <SubscribeButton nickname="joao" />
    </SessionProvider>
  )

describe("<SubscribeButton />", () => {
  it("subscribes and unsubscribes, with the number of subscribers", async () => {
    const user = userEvent.setup()
    server.use(
      http.get(PATH, () =>
        HttpResponse.json({ subscribers: 0, subscribed: false, own: false })
      ),
      http.put(PATH, () =>
        HttpResponse.json({ subscribers: 1, subscribed: true, own: false })
      ),
      http.delete(PATH, () =>
        HttpResponse.json({ subscribers: 0, subscribed: false, own: false })
      )
    )
    renderSignedIn()

    await user.click(
      await screen.findByRole("button", { name: "Subscribe" })
    )
    expect(await screen.findByText("1 subscriber")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Subscribed" }))

    expect(await screen.findByText("0 subscribers")).toBeInTheDocument()
  })

  it("offers no button on the own channel", async () => {
    server.use(
      http.get(PATH, () =>
        HttpResponse.json({ subscribers: 4, subscribed: false, own: true })
      )
    )
    renderSignedIn()

    expect(await screen.findByText("4 subscribers")).toBeInTheDocument()
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
  })
})
