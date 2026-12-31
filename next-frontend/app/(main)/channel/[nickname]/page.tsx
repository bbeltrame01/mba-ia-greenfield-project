import Link from "next/link"
import { notFound } from "next/navigation"

import { Avatar } from "@/components/layout/avatar"
import { SubscribeButton } from "@/components/social/subscribe-button"
import { Button } from "@/components/ui/button"
import { Chip } from "@/components/videos/chip"
import { Pagination } from "@/components/videos/pagination"
import { VideoGrid } from "@/components/videos/video-grid"
import type { Channel, VideoList } from "@/lib/api/contracts"
import { getPublic } from "@/lib/api/server"
import { getSession } from "@/lib/auth/session"
import { formatDate } from "@/lib/videos/format"

const SORTS = { latest: "Latest", popular: "Popular", oldest: "Oldest" }

export default async function ChannelPage({
  params,
  searchParams,
}: PageProps<"/channel/[nickname]">) {
  const { nickname } = await params
  if (!/^[a-z0-9_-]{1,50}$/.test(nickname)) notFound()
  const channel = await getPublic<Channel>(`/channels/${nickname}`)
  if (!channel) notFound()

  const query = await searchParams
  const about = query.tab === "about"
  const sort =
    query.sort === "popular" || query.sort === "oldest" ? query.sort : "latest"
  const page = Math.max(1, Math.trunc(Number(query.page)) || 1)
  const list = await getPublic<VideoList>(
    `/videos?channel=${nickname}&sort=${sort}&page=${page}`
  )

  const session = await getSession()
  const own = session.isLoggedIn && session.channelSlug === nickname
  const base = `/channel/${nickname}`

  return (
    <div className="flex flex-col gap-6 p-4">
      <div aria-hidden="true" className="h-32 rounded-[var(--radius-3)] bg-card sm:h-48" />

      <header className="flex flex-wrap items-center gap-4">
        <Avatar name={channel.name} className="size-20 text-display" />
        <div className="min-w-0 flex-1">
          <h1 className="text-display">{channel.name}</h1>
          <p className="text-muted-foreground">
            @{channel.nickname} • {list?.total ?? 0}{" "}
            {list?.total === 1 ? "video" : "videos"}
          </p>
          {channel.description && (
            <p className="line-clamp-2 text-muted-foreground">
              {channel.description}
            </p>
          )}
        </div>
        <SubscribeButton key={nickname} nickname={nickname} />
        {own && (
          <Button asChild variant="secondary">
            <Link href="/studio/channel">Edit Channel</Link>
          </Button>
        )}
      </header>

      <nav aria-label="Channel sections" className="flex gap-6 border-b border-border">
        {[
          { label: "Videos", href: base, active: !about },
          { label: "About", href: `${base}?tab=about`, active: about },
        ].map((tab) => (
          <Link
            key={tab.label}
            href={tab.href}
            aria-current={tab.active ? "page" : undefined}
            className="border-b-2 border-transparent py-2 text-label-lg text-muted-foreground aria-[current=page]:border-foreground aria-[current=page]:text-foreground"
          >
            {tab.label}
          </Link>
        ))}
      </nav>

      {about ? (
        <section className="max-w-3xl">
          <p className="whitespace-pre-line">
            {channel.description || "This channel has no description yet."}
          </p>
          <p className="mt-4 text-muted-foreground">
            Joined {formatDate(channel.created_at)}
          </p>
        </section>
      ) : (
        <>
          <div className="flex gap-3">
            {Object.entries(SORTS).map(([value, label]) => (
              <Chip
                key={value}
                href={`${base}?sort=${value}`}
                active={sort === value}
              >
                {label}
              </Chip>
            ))}
          </div>
          {list?.items.length ? (
            <>
              <VideoGrid videos={list.items} />
              <Pagination
                page={list.page}
                total={list.total}
                limit={list.limit}
                hrefFor={(target) => `${base}?sort=${sort}&page=${target}`}
              />
            </>
          ) : (
            <p className="text-muted-foreground">No videos yet.</p>
          )}
        </>
      )}
    </div>
  )
}
