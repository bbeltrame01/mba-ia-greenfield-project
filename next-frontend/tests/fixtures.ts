import { test as base, expect, type Page } from "@playwright/test";

type NetworkFixtures = {
  network: void;
};

// MSW runs server-side in the containerized Next.js dev server via
// instrumentation.ts (MSW_ENABLED=true). This fixture is auto-applied to
// every E2E test to document that contract. Rules:
//   - Do NOT page.route() /api/** — it short-circuits real Route Handlers.
//   - Do NOT reach the real NestJS API — upstream is faked by mocks/ handlers.
//   - Per-scenario outcomes use reserved trigger fixtures in shared handlers
//     (e.g. "conflict@example.com" → 409); no per-test server.use() here.
export const test = base.extend<NetworkFixtures>({
  network: [async ({}, use) => { await use(); }, { auto: true }],
});

// Opens a page whose JavaScript only arrives when `release` is called, as on a
// slow connection. Only static files are held; /api/** is left alone.
export async function openWithHeldScripts(page: Page, path: string) {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    await released;
    await route.continue();
  });
  // "load" would wait for the held scripts.
  await page.goto(path, { waitUntil: "commit" });
  return { release };
}

export { expect };
