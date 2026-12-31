import { describe, expect, it } from "vitest"

import {
  formatAge,
  formatDuration,
  formatViews,
  isCategory,
} from "../format"

describe("video formatting", () => {
  it.each([
    [0, "0 views"],
    [1, "1 view"],
    [1_200_000, "1.2M views"],
  ])("formats %i views", (views, expected) => {
    expect(formatViews(views)).toBe(expected)
  })

  it.each([
    [8.4, "0:08"],
    [860, "14:20"],
    [4530, "1:15:30"],
  ])("formats %i seconds", (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected)
  })

  it.each([
    ["2026-03-10T11:59:30Z", "just now"],
    ["2026-03-09T12:00:00Z", "1 day ago"],
    ["2026-01-01T12:00:00Z", "2 months ago"],
  ])("tells the age of %s", (date, expected) => {
    expect(formatAge(date, Date.parse("2026-03-10T12:00:00Z"))).toBe(expected)
  })

  it("accepts only known categories", () => {
    expect(isCategory("music")).toBe(true)
    expect(isCategory("toString")).toBe(false)
  })
})
