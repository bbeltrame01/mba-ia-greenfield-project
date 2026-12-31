"use client"

import * as React from "react"

function VideoPlayer({
  publicId,
  poster,
}: {
  publicId: string
  poster: string | null
}) {
  const counted = React.useRef(false)

  function countView() {
    if (counted.current) return
    counted.current = true
    // A view that could not be counted must not disturb who is watching.
    void fetch(`/api/videos/${publicId}/views`, { method: "POST" }).catch(
      () => {}
    )
  }

  return (
    <video
      controls
      playsInline
      preload="metadata"
      src={`/api/videos/${publicId}/stream`}
      poster={poster ?? undefined}
      onPlay={countView}
      className="aspect-video w-full rounded-[var(--radius-2)] bg-neutral-1000"
    />
  )
}

export { VideoPlayer }
