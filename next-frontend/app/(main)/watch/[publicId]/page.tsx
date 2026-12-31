import { notFound } from "next/navigation"
import Link from "next/link"

import { Chip } from "@/components/videos/chip"
import { OwnerPreview } from "@/components/videos/owner-preview"
import { VideoThumbnail } from "@/components/videos/video-thumbnail"
import { WatchView } from "@/components/videos/watch-view"
import type { Video, VideoList } from "@/lib/api/contracts"
import { getPublic } from "@/lib/api/server"
import { getSession } from "@/lib/auth/session"
import { formatAge, formatViews } from "@/lib/videos/format"

export default async function WatchPage({
  params,
  searchParams,
}: PageProps<"/watch/[publicId]">) {
  const { publicId } = await params
  if (!/^[A-Za-z0-9_-]{1,20}$/.test(publicId)) notFound()

  const video = await getPublic<Video>(`/videos/${publicId}`)
  if (!video && !(await getSession()).isLoggedIn) notFound()

  const fromChannel = (await searchParams).from === "channel" && !!video
  const list = await getPublic<VideoList>(
    fromChannel
      ? `/videos?channel=${video.channel.nickname}`
      : "/videos"
  )
  const suggestions = list?.items.filter((item) => item.public_id !== publicId)

  return (
    <div className="grid gap-6 p-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
      {video ? (
        <WatchView video={video} />
      ) : (
        <OwnerPreview publicId={publicId} />
      )}

      <aside aria-label="Suggestions" className="flex flex-col gap-3">
        {video && (
          <div className="flex flex-wrap gap-2">
            <Chip href={`/watch/${publicId}`} active={!fromChannel}>
              All
            </Chip>
            <Chip
              href={`/watch/${publicId}?from=channel`}
              active={fromChannel}
            >
              From {video.channel.name}
            </Chip>
          </div>
        )}
        {suggestions?.map((item) => (
          <Link
            key={item.public_id}
            href={`/watch/${item.public_id}`}
            className="flex gap-3"
          >
            <VideoThumbnail video={item} className="w-40 shrink-0" />
            <span className="min-w-0">
              <span className="line-clamp-2 text-label-md">{item.title}</span>
              <span className="block truncate text-caption text-muted-foreground">
                {item.channel.name}
              </span>
              <span className="block text-caption text-muted-foreground">
                {formatViews(item.views)}
                {item.published_at && ` • ${formatAge(item.published_at)}`}
              </span>
            </span>
          </Link>
        ))}
      </aside>
    </div>
  )
}
