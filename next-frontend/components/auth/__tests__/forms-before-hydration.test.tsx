// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { http, HttpResponse } from "msw"
import type { ReactElement } from "react"
import { renderToString } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { server } from "@/mocks/server"
import { ForgotPasswordForm } from "../forgot-password-form"
import { LoginForm } from "../login-form"
import { SignupForm } from "../signup-form"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
}))

type FormCase = {
  name: string
  ui: ReactElement
  typed: Record<string, string>
  submit: string
  endpoint: string
  payload: Record<string, string>
}

const cases: FormCase[] = [
  {
    name: "LoginForm",
    ui: <LoginForm />,
    typed: { "Email address": "alice@example.com", Password: "Password1" },
    submit: "Sign in",
    endpoint: "/api/auth/login",
    payload: { email: "alice@example.com", password: "Password1" },
  },
  {
    name: "SignupForm",
    ui: <SignupForm />,
    typed: {
      "Full Name": "Alice Doe",
      "Email address": "alice@example.com",
      Password: "Password1",
      "Confirm Password": "Password1",
    },
    submit: "Create account",
    endpoint: "/api/auth/signup",
    payload: { email: "alice@example.com", password: "Password1" },
  },
  {
    name: "ForgotPasswordForm",
    ui: <ForgotPasswordForm />,
    typed: { "Email address": "alice@example.com" },
    submit: "Send reset link",
    endpoint: "/api/auth/forgot-password",
    payload: { email: "alice@example.com" },
  },
]

// The page as the browser shows it while the JavaScript is still loading.
function renderServerHtml(ui: ReactElement): HTMLElement {
  const container = document.createElement("div")
  container.innerHTML = renderToString(ui)
  document.body.replaceChildren(container)
  return container
}

function typeWithoutReact(typed: Record<string, string>) {
  for (const [label, value] of Object.entries(typed)) {
    screen.getByLabelText<HTMLInputElement>(label).value = value
  }
}

beforeEach(() => {
  document.body.replaceChildren()
})

describe.each(cases)("<$name /> before hydration", (form) => {
  it("cannot be submitted by the browser, and never as a GET", () => {
    const container = renderServerHtml(form.ui)

    expect(screen.getByRole("button", { name: form.submit })).toBeDisabled()
    expect(container.querySelector("form")).toHaveProperty("method", "post")
  })

  it("keeps what was already typed and submits it", async () => {
    const user = userEvent.setup()
    const received: unknown[] = []
    server.use(
      http.post(form.endpoint, async ({ request }) => {
        received.push(await request.json())
        return HttpResponse.json({}, { status: 200 })
      })
    )

    const container = renderServerHtml(form.ui)
    typeWithoutReact(form.typed)
    render(form.ui, { container, hydrate: true })

    for (const [label, value] of Object.entries(form.typed)) {
      expect(screen.getByLabelText(label)).toHaveValue(value)
    }
    const terms = screen.queryByRole("checkbox")
    if (terms) await user.click(terms)
    await user.click(screen.getByRole("button", { name: form.submit }))

    await waitFor(() => expect(received).toEqual([form.payload]))
  })
})

describe("<SignupForm /> before hydration", () => {
  it("does not take a click on the terms that would be lost", () => {
    renderServerHtml(<SignupForm />)

    expect(screen.getByRole("checkbox")).toBeDisabled()
  })

  it("rates a password typed before hydration", async () => {
    const container = renderServerHtml(<SignupForm />)
    typeWithoutReact({ Password: "Password1" })
    render(<SignupForm />, { container, hydrate: true })

    await waitFor(() =>
      expect(
        container.querySelector("[data-slot='password-strength-meter']")
      ).toHaveTextContent(/\S/)
    )
  })
})
