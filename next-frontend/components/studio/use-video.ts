"use client"

import * as React from "react"

import type { Video } from "@/lib/api/contracts"
import { api } from "@/lib/api/browser"

const POLL_MS = 3000

/** One video of the person, read again while it is being processed. */
export function useVideo(publicId: string | undefined) {
  const [video, setVideo] = React.useState<Video>()
  const [error, setError] = React.useState<string>()

  React.useEffect(() => {
    if (!publicId) return
    let active = true
    let timer: number
    async function read() {
      try {
        const next = await api<Video>(`/api/videos/${publicId}`)
        if (!active) return
        setVideo(next)
        setError(undefined)
        if (next.status === "ready" || next.status === "error") return
      } catch (cause) {
        if (!active) return
        setError((cause as Error).message)
      }
      timer = window.setTimeout(read, POLL_MS)
    }
    void read()
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [publicId])

  return { video, setVideo, error }
}
