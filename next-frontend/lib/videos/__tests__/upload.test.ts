import { describe, expect, it } from "vitest"

import { describeFile } from "../upload"

describe("describeFile", () => {
  it("takes the title from the file name", () => {
    const file = new File(["abc"], "My trip.MP4")

    expect(describeFile(file)).toEqual({
      title: "My trip",
      file_name: "My trip.MP4",
      content_type: "video/mp4",
      size_bytes: 3,
    })
  })

  it("refuses other kinds of file", () => {
    expect(describeFile(new File(["a"], "notes.txt"))).toBeNull()
  })
})
