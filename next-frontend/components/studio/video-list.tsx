"use client"

import * as React from "react"
import Link from "next/link"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Pagination } from "@/components/videos/pagination"
import { VideoThumbnail } from "@/components/videos/video-thumbnail"
import type { Video, VideoList as Page } from "@/lib/api/contracts"
import { api } from "@/lib/api/browser"
import { formatAge, formatViews } from "@/lib/videos/format"
import { cn } from "@/lib/utils"

const SELECT =
  "h-9 rounded-[var(--radius-1)] border border-border bg-input-background px-3 text-body-md outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"

function statusOf(video: Video) {
  if (video.status === "error") return { label: "Failed", tone: "text-destructive" }
  if (video.status === "processing") return { label: "Processing", tone: "text-muted-foreground" }
  if (video.status === "draft") return { label: "Upload incomplete", tone: "text-muted-foreground" }
  if (!video.published_at) return { label: "Draft", tone: "text-muted-foreground" }
  return video.visibility === "public"
    ? { label: "Public", tone: "text-success-200" }
    : { label: "Unlisted", tone: "text-link" }
}

function VideoList() {
  const [filters, setFilters] = React.useState({
    q: "",
    visibility: "",
    sort: "latest",
    page: 1,
  })
  const [list, setList] = React.useState<Page>()
  const [error, setError] = React.useState<string>()

  React.useEffect(() => {
    let active = true
    const query = new URLSearchParams({
      sort: filters.sort,
      page: String(filters.page),
    })
    if (filters.q) query.set("q", filters.q)
    if (filters.visibility) query.set("visibility", filters.visibility)

    // Waits for a pause in the typing before searching.
    const timer = window.setTimeout(() => {
      api<Page>(`/api/videos/mine?${query}`).then(
        (next) => {
          if (!active) return
          setList(next)
          setError(undefined)
        },
        (cause: Error) => active && setError(cause.message)
      )
    }, 250)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [filters])

  const change = (changes: Partial<typeof filters>) =>
    setFilters((current) => ({ ...current, page: 1, ...changes }))

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3 border-y border-border py-3">
        <select
          aria-label="Visibility"
          className={SELECT}
          value={filters.visibility}
          onChange={(event) => change({ visibility: event.target.value })}
        >
          <option value="">All videos</option>
          <option value="public">Public</option>
          <option value="unlisted">Unlisted</option>
        </select>
        <select
          aria-label="Sort by"
          className={SELECT}
          value={filters.sort}
          onChange={(event) => change({ sort: event.target.value })}
        >
          <option value="latest">Sort by: Latest</option>
          <option value="popular">Sort by: Popular</option>
          <option value="oldest">Sort by: Oldest</option>
        </select>
        <Input
          type="search"
          aria-label="Search your videos"
          placeholder="Search your videos"
          className="ml-auto max-w-xs"
          value={filters.q}
          onChange={(event) => change({ q: event.target.value })}
        />
      </div>

      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {!list && !error && <p className="text-muted-foreground">Loading…</p>}
      {list && (
        <>
          <p className="text-muted-foreground">
            {list.total} {list.total === 1 ? "video" : "videos"}
          </p>
          <ul className="flex flex-col divide-y divide-border">
            {list.items.map((video) => {
              const status = statusOf(video)
              return (
                <li key={video.public_id} className="flex flex-wrap gap-4 py-4">
                  <VideoThumbnail video={video} className="w-48 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <h2 className="text-label-lg">
                      <Link href={`/watch/${video.public_id}`}>
                        {video.title}
                      </Link>
                    </h2>
                    <p className="line-clamp-2 text-muted-foreground">
                      {video.description}
                    </p>
                    <p className="text-caption text-muted-foreground">
                      {formatViews(video.views)} • {formatAge(video.created_at)} •{" "}
                      <span className={cn("text-label-md", status.tone)}>
                        {status.label}
                      </span>
                    </p>
                  </div>
                  <Button asChild variant="secondary">
                    <Link
                      href={`/studio/videos/${video.public_id}/edit`}
                      aria-label={`Edit ${video.title}`}
                    >
                      Edit
                    </Link>
                  </Button>
                </li>
              )
            })}
          </ul>
          <Pagination
            page={list.page}
            total={list.total}
            limit={list.limit}
            onSelect={(page) => setFilters((current) => ({ ...current, page }))}
          />
        </>
      )}
    </div>
  )
}

export { VideoList }
