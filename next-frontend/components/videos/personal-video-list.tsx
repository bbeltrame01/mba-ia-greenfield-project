"use client"

import * as React from "react"

import { Pagination } from "@/components/videos/pagination"
import { VideoGrid } from "@/components/videos/video-grid"
import { api } from "@/lib/api/browser"
import type { VideoList } from "@/lib/api/contracts"

/** Videos that depend on who is signed in, read from the BFF route `path`. */
function PersonalVideoList({ path, empty }: { path: string; empty: string }) {
  const [page, setPage] = React.useState(1)
  const [list, setList] = React.useState<VideoList>()
  const [error, setError] = React.useState<string>()

  React.useEffect(() => {
    let active = true
    api<VideoList>(`${path}?page=${page}`).then(
      (next) => {
        if (!active) return
        // The last video of the last page is gone: show the page before it.
        if (!next.items.length && page > 1) return setPage(page - 1)
        setList(next)
        setError(undefined)
      },
      (cause: Error) => active && setError(cause.message)
    )
    return () => {
      active = false
    }
  }, [path, page])

  if (error) {
    return (
      <p role="alert" className="text-destructive">
        {error}
      </p>
    )
  }
  if (!list) return <p className="text-muted-foreground">Loading…</p>
  if (!list.items.length) {
    return <p className="py-12 text-center text-muted-foreground">{empty}</p>
  }
  return (
    <>
      <VideoGrid videos={list.items} />
      <Pagination
        page={list.page}
        total={list.total}
        limit={list.limit}
        onSelect={setPage}
      />
    </>
  )
}

export { PersonalVideoList }
