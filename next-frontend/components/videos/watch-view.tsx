import Link from "next/link"

import { Avatar } from "@/components/layout/avatar"
import { CommentSection } from "@/components/social/comment-section"
import { SubscribeButton } from "@/components/social/subscribe-button"
import { VideoActions } from "@/components/videos/video-actions"
import { VideoPlayer } from "@/components/videos/video-player"
import type { Video } from "@/lib/api/contracts"
import {
  CATEGORY_LABELS,
  formatDate,
  formatViews,
} from "@/lib/videos/format"

function WatchView({ video }: { video: Video }) {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {video.status === "ready" ? (
        <VideoPlayer publicId={video.public_id} poster={video.thumbnail_url} />
      ) : (
        <p className="flex aspect-video items-center justify-center rounded-[var(--radius-2)] bg-card text-muted-foreground">
          {video.status === "error"
            ? "This video could not be processed."
            : "This video is still being processed."}
        </p>
      )}

      <h1 className="text-h2">{video.title}</h1>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Avatar name={video.channel.name} />
          <Link
            href={`/channel/${video.channel.nickname}`}
            className="text-label-lg"
          >
            {video.channel.name}
          </Link>
          <SubscribeButton
            key={video.channel.nickname}
            nickname={video.channel.nickname}
          />
        </div>
        <VideoActions
          key={video.public_id}
          publicId={video.public_id}
          published={!!video.published_at}
        />
      </div>

      <section
        aria-label="Description"
        className="rounded-[var(--radius-3)] bg-card p-4"
      >
        <p className="text-label-md">
          {formatViews(video.views)}
          {video.published_at
            ? ` • ${formatDate(video.published_at)}`
            : " • Not published"}
          {video.category && ` • ${CATEGORY_LABELS[video.category]}`}
        </p>
        {video.description && (
          <details className="group mt-2">
            <summary className="cursor-pointer list-none">
              <p className="line-clamp-3 whitespace-pre-line group-open:line-clamp-none">
                {video.description}
              </p>
              <span className="text-label-md group-open:hidden">Show more</span>
              <span className="hidden text-label-md group-open:inline">
                Show less
              </span>
            </summary>
          </details>
        )}
      </section>

      {video.published_at ? (
        <CommentSection key={video.public_id} publicId={video.public_id} />
      ) : (
        <p className="text-muted-foreground">
          Likes and comments open once the video is published.
        </p>
      )}
    </div>
  )
}

export { WatchView }
