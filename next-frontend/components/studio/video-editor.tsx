"use client"

import { useVideo } from "@/components/studio/use-video"
import { VideoDetailsForm } from "@/components/studio/video-details-form"
import { VideoSummary } from "@/components/studio/video-summary"

function VideoEditor({ publicId }: { publicId: string }) {
  const { video, setVideo, error } = useVideo(publicId)

  if (!video) {
    return error ? (
      <p role="alert" className="text-destructive">
        {error}
      </p>
    ) : (
      <p className="text-muted-foreground">Loading…</p>
    )
  }
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <VideoDetailsForm video={video} onSaved={setVideo} />
      <VideoSummary video={video} />
    </div>
  )
}

export { VideoEditor }
