import { expect, test } from "./fixtures"

/** The screens of the platform and the way between them, with the API faked. */
test.describe("screens", () => {
  test("2.1 catalogo-video-e-canal", async ({ page }) => {
    await page.goto("/")
    await page.getByRole("heading", { name: "Fixture video" }).getByRole("link").click()
    await expect(page).toHaveURL("/watch/abcdefghijk")
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Fixture video")

    await page.getByRole("link", { name: "Maria Souza", exact: true }).click()
    await expect(page).toHaveURL("/channel/maria")
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Maria Souza")

    await page.getByRole("link", { name: "About" }).click()
    await expect(page.getByText("Joined Jan 1, 2026")).toBeVisible()
  })

  test("2.2 busca-e-categoria-ficam-na-url", async ({ page }) => {
    await page.goto("/")
    await page.getByRole("link", { name: "Music" }).click()
    await expect(page).toHaveURL("/?category=music")

    await page.getByRole("searchbox", { name: "Search" }).fill("code")
    await page.getByRole("button", { name: "Submit search" }).click()
    await expect(page).toHaveURL("/?q=code")
    await expect(page.getByText("Results for “code”")).toBeVisible()
  })

  for (const path of [
    "/studio/videos",
    "/studio/upload",
    "/studio/channel",
    "/studio/videos/abcdefghijk/edit",
  ]) {
    test(`2.3 ${path} pede login e volta depois`, async ({ page }) => {
      await page.goto(path)
      await expect(page).toHaveURL(`/login?next=${encodeURIComponent(path)}`)

      await page.getByLabel("Email address").fill("user@example.com")
      await page.getByLabel("Password", { exact: true }).fill("secret123")
      await page.getByRole("button", { name: "Sign in" }).click()
      await expect(page).toHaveURL(path)
    })
  }

  test("2.5 curtidos-pede-login-e-mostra-a-lista", async ({ page }) => {
    await page.goto("/")
    await page.getByRole("link", { name: "Liked videos" }).click()
    await expect(page).toHaveURL("/login?next=%2Fliked")

    await page.getByLabel("Email address").fill("user@example.com")
    await page.getByLabel("Password", { exact: true }).fill("secret123")
    await page.getByRole("button", { name: "Sign in" }).click()
    await expect(page).toHaveURL("/liked")
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Liked videos")
    await expect(page.getByRole("link", { name: "Liked fixture video" })).toBeVisible()
  })

  test("2.6 video-mostra-curtidas-comentarios-e-inscritos", async ({ page }) => {
    await page.goto("/watch/abcdefghijk")
    await expect(page.getByRole("button", { name: "Like (3)" })).toBeEnabled()
    await expect(page.getByText("A comment of the fixtures.")).toBeVisible()
    await expect(page.getByText("2 subscribers")).toBeVisible()

    await page.getByRole("button", { name: "Subscribe" }).click()
    await expect(page).toHaveURL("/login?next=%2Fwatch%2Fabcdefghijk")
  })

  test("2.4 recuperar-senha-volta-para-o-login", async ({ page }) => {
    await page.goto("/forgot-password")
    await page.getByRole("link", { name: "Back to login" }).click()
    await expect(page).toHaveURL("/login")
  })
})
