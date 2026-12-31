import { describe, expect, it } from "vitest"

import { safeNext } from "../safe-next"

describe("safeNext", () => {
  it("keeps a path of this site", () => {
    expect(safeNext("/studio/upload?a=1")).toBe("/studio/upload?a=1")
  })

  it.each([
    null,
    "",
    "https://other.example",
    "//other.example",
    "/\\other.example",
    "javascript:alert(1)",
  ])("goes home for %j", (value) => {
    expect(safeNext(value)).toBe("/")
  })
})
