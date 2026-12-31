"use client"

import * as React from "react"

import { WatchView } from "@/components/videos/watch-view"
import type { Video } from "@/lib/api/contracts"
import { api } from "@/lib/api/browser"

/** Only the owner sees a video that is not published, so it is read as them. */
function OwnerPreview({ publicId }: { publicId: string }) {
  const [video, setVideo] = React.useState<Video | null>()

  React.useEffect(() => {
    api<Video>(`/api/videos/${publicId}`).then(setVideo, () => setVideo(null))
  }, [publicId])

  if (video === undefined) {
    return <p className="text-muted-foreground">Loading…</p>
  }
  if (video === null) {
    return <p role="alert">This video is not available.</p>
  }
  return <WatchView video={video} />
}

export { OwnerPreview }
