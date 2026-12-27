import { expect, openWithHeldScripts, test } from "./fixtures"

// 1 spec → 1 file with one describe (feature = target_file stem) + N test() blocks.
// Upstream is faked server-side by mocks/ MSW via instrumentation.ts; per-scenario
// outcomes use the reserved trigger emails (conflict@ → 409, badrequest@ → 400).
// No page.route() of /api/** — that would short-circuit the real Route Handlers.
test.describe("auth-signup", () => {
  // 1. Cadastrar novo usuário com e-mail e senha

  test("1.1 signup-sucesso-conta-criada", async ({ page }) => {
    await page.goto("/signup")

    const card = page.locator("[data-slot='card']")
    await expect(card).toBeVisible()
    await expect(page.getByLabel("Email address")).toBeVisible()
    await expect(page.getByLabel("Password", { exact: true })).toBeVisible()
    const submit = page.getByRole("button", { name: "Create account" })
    await expect(submit).toBeVisible()

    await page.getByLabel("Full Name").fill("Alice Doe")
    await page.getByLabel("Email address").fill("alice@example.com")
    await page.getByLabel("Password", { exact: true }).fill("Password1")
    await page.getByLabel("Confirm Password").fill("Password1")
    await page.getByRole("checkbox").check()

    const signupRequest = page.waitForRequest(
      (r) => r.url().includes("/api/auth/signup") && r.method() === "POST"
    )
    await submit.click()
    await signupRequest

    // The filter leaves out the dev server's own "Compiling..." status.
    await expect(
      page.getByRole("status").filter({ hasText: "Conta criada!" })
    ).toBeVisible()
    // No session established, no redirect to an authenticated area.
    await expect(page).toHaveURL(/\/signup$/)
    const cookies = await page.context().cookies()
    expect(cookies.some((c) => c.name.includes("session"))).toBe(false)
  })

  test("1.2 signup-erro-409-email-ja-registrado", async ({ page }) => {
    await page.goto("/signup")

    await page.getByLabel("Full Name").fill("Alice Doe")
    await page.getByLabel("Email address").fill("conflict@example.com")
    await page.getByLabel("Password", { exact: true }).fill("Password1")
    await page.getByLabel("Confirm Password").fill("Password1")
    await page.getByRole("checkbox").check()
    await page.getByRole("button", { name: "Create account" }).click()

    await expect(page.getByText(/already registered/i)).toBeVisible()
    const cta = page.getByRole("link", { name: /fazer login/i })
    await expect(cta).toHaveAttribute("href", "/login")

    // Correct to a fresh email that trips the 400 validation trigger.
    await page.getByLabel("Email address").fill("badrequest@example.com")
    await page.getByRole("button", { name: "Create account" }).click()

    const alert = page.locator("[data-slot='form-error']")
    await expect(alert).toContainText(/validation failed/i)
    await expect(
      page.getByRole("link", { name: /fazer login/i })
    ).toHaveCount(0)
  })

  test("1.3 signup-validacao-client-side-bloqueia-submit", async ({ page }) => {
    await page.goto("/signup")

    const requests: string[] = []
    page.on("request", (r) => {
      if (r.url().includes("/api/auth/signup")) requests.push(r.method())
    })

    await page.getByRole("button", { name: "Create account" }).click()
    await expect(
      page.getByText("Endereço de e-mail inválido")
    ).toBeVisible()
    await expect(
      page.getByText("Você precisa aceitar os termos")
    ).toBeVisible()
    expect(requests).toHaveLength(0)

    // Violate mirrored backend rules: malformed email + weak password, terms off.
    await page.getByLabel("Full Name").fill("Alice Doe")
    await page.getByLabel("Email address").fill("not-an-email")
    await page.getByLabel("Password", { exact: true }).fill("weak")
    await page.getByLabel("Confirm Password").fill("weak")
    await page.getByRole("button", { name: "Create account" }).click()
    await expect(
      page.getByText("Endereço de e-mail inválido")
    ).toBeVisible()
    expect(requests).toHaveLength(0)

    // Fix everything and accept terms → submit is released.
    await page.getByLabel("Email address").fill("alice@example.com")
    await page.getByLabel("Password", { exact: true }).fill("Password1")
    await page.getByLabel("Confirm Password").fill("Password1")
    await page.getByRole("checkbox").check()

    const signupRequest = page.waitForRequest(
      (r) => r.url().includes("/api/auth/signup") && r.method() === "POST"
    )
    await page.getByRole("button", { name: "Create account" }).click()
    await signupRequest
    expect(requests.length).toBeGreaterThan(0)
  })

  test("1.4 signup-antes-do-javascript-carregar", async ({ page }) => {
    const { release } = await openWithHeldScripts(page, "/signup")
    const confirmPassword = page.getByLabel("Confirm Password")
    const submit = page.getByRole("button", { name: "Create account" })

    await page.getByLabel("Full Name").fill("Alice Doe")
    await page.getByLabel("Email address").fill("alice@example.com")
    await page.getByLabel("Password", { exact: true }).fill("Password1")
    await confirmPassword.fill("Password1")
    await expect(submit).toBeDisabled()
    await expect(page.getByRole("checkbox")).toBeDisabled()
    await confirmPassword.press("Enter")

    release()
    await expect(submit).toBeEnabled()
    // The browser did not send the form by itself, with the password in the URL.
    await expect(page).toHaveURL(/\/signup$/)

    // Nothing has to be typed again.
    await page.getByRole("checkbox").check()
    await submit.click()
    await expect(
      page.getByRole("status").filter({ hasText: "Conta criada!" })
    ).toBeVisible()
  })
})
