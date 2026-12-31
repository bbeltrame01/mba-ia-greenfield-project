import Link from "next/link"

import { Avatar } from "@/components/layout/avatar"
import { VideoThumbnail } from "@/components/videos/video-thumbnail"
import type { Video } from "@/lib/api/contracts"
import { formatAge, formatViews } from "@/lib/videos/format"

function VideoCard({ video }: { video: Video }) {
  const href = `/watch/${video.public_id}`

  return (
    <article className="flex flex-col gap-3">
      <Link href={href} tabIndex={-1} aria-hidden="true">
        <VideoThumbnail video={video} />
      </Link>
      <div className="flex gap-3">
        <Avatar name={video.channel.name} />
        <div className="min-w-0">
          <h3 className="line-clamp-2 text-label-lg">
            <Link href={href}>{video.title}</Link>
          </h3>
          <Link
            href={`/channel/${video.channel.nickname}`}
            className="block truncate text-body-md text-muted-foreground hover:text-foreground"
          >
            {video.channel.name}
          </Link>
          <p className="text-body-md text-muted-foreground">
            {formatViews(video.views)}
            {video.published_at && ` • ${formatAge(video.published_at)}`}
          </p>
        </div>
      </div>
    </article>
  )
}

function VideoGrid({ videos }: { videos: Video[] }) {
  return (
    <div className="grid gap-x-4 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {videos.map((video) => (
        <VideoCard key={video.public_id} video={video} />
      ))}
    </div>
  )
}

export { VideoCard, VideoGrid }
