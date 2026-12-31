import { VideosIcon } from "@/components/icons/videos-icon"
import type { Video } from "@/lib/api/contracts"
import { formatDuration } from "@/lib/videos/format"
import { cn } from "@/lib/utils"

function VideoThumbnail({
  video,
  className,
}: {
  video: Video
  className?: string
}) {
  return (
    <div
      className={cn(
        "relative flex aspect-video items-center justify-center overflow-hidden rounded-[var(--radius-2)] bg-card",
        className
      )}
    >
      {video.thumbnail_url ? (
        // Signed URL of the storage that changes on every read: nothing to optimize.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={video.thumbnail_url}
          alt=""
          className="size-full object-cover"
        />
      ) : (
        <VideosIcon className="size-8 text-muted-foreground" />
      )}
      {video.duration_seconds !== null && (
        <span className="absolute right-1 bottom-1 rounded-[var(--radius-1)] bg-neutral-1000 px-1 text-caption text-neutral-100">
          {formatDuration(video.duration_seconds)}
        </span>
      )}
    </div>
  )
}

export { VideoThumbnail }
