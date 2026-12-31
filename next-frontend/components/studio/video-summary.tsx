import Link from "next/link"

import { VideoThumbnail } from "@/components/videos/video-thumbnail"
import type { Video } from "@/lib/api/contracts"

/** Preview beside the form. */
function VideoSummary({ video }: { video: Video }) {
  const height = (video.metadata as { height?: number } | null)?.height

  return (
    <aside className="flex h-fit flex-col gap-4 overflow-hidden rounded-[var(--radius-2)] bg-card pb-4">
      <VideoThumbnail video={video} className="rounded-none bg-neutral-1000" />
      <dl className="flex flex-col gap-3 px-4">
        <div>
          <dt className="text-caption text-muted-foreground">Video link</dt>
          <dd>
            <Link href={`/watch/${video.public_id}`} className="text-link">
              /watch/{video.public_id}
            </Link>
          </dd>
        </div>
        <div>
          <dt className="text-caption text-muted-foreground">Filename</dt>
          <dd className="break-all">{video.original_filename}</dd>
        </div>
        {height && (
          <div>
            <dt className="text-caption text-muted-foreground">Video Quality</dt>
            <dd>{height}p</dd>
          </div>
        )}
      </dl>
    </aside>
  )
}

export { VideoSummary }
