// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { http, HttpResponse } from "msw"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { server } from "@/mocks/server"
import { LogoutButton } from "../logout-button"

const { refreshMock } = vi.hoisted(() => ({ refreshMock: vi.fn() }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: refreshMock }),
}))

beforeEach(() => {
  refreshMock.mockClear()
})

describe("<LogoutButton />", () => {
  it("ends the session once and refreshes the page", async () => {
    const user = userEvent.setup()
    const onCall = vi.fn()
    server.use(
      http.post("/api/auth/logout", () => {
        onCall()
        return new HttpResponse(null, { status: 204 })
      })
    )

    render(<LogoutButton />)
    await user.dblClick(screen.getByRole("button", { name: "Sign out" }))

    await waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(1))
    expect(onCall).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it.each([
    ["the server fails", () => new HttpResponse(null, { status: 500 })],
    ["the network fails", () => HttpResponse.error()],
  ])("tells the person and allows a new attempt when %s", async (_, resolver) => {
    const user = userEvent.setup()
    server.use(http.post("/api/auth/logout", resolver))

    render(<LogoutButton />)
    await user.click(screen.getByRole("button", { name: "Sign out" }))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Não foi possível sair. Tente novamente."
    )
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled()
    expect(refreshMock).not.toHaveBeenCalled()
  })
})
