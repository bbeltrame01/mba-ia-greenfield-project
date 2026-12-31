"use client"

import * as React from "react"

import { DownloadIcon } from "@/components/icons/download-icon"
import { ShareIcon } from "@/components/icons/share-icon"
import { ThumbDownIcon } from "@/components/icons/thumb-down-icon"
import { ThumbUpIcon } from "@/components/icons/thumb-up-icon"
import { Button } from "@/components/ui/button"

function VideoActions({ publicId }: { publicId: string }) {
  const [copied, setCopied] = React.useState(false)

  async function share() {
    const url = `${window.location.origin}/watch/${publicId}`
    await navigator.clipboard?.writeText(url).then(() => setCopied(true))
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex">
        <Button
          variant="secondary"
          className="min-w-0 rounded-r-none"
          disabled
          title="Coming soon"
          aria-label="Like"
        >
          <ThumbUpIcon />
        </Button>
        <Button
          variant="secondary"
          className="min-w-0 rounded-l-none"
          disabled
          title="Coming soon"
          aria-label="Dislike"
        >
          <ThumbDownIcon />
        </Button>
      </div>
      <Button variant="secondary" onClick={share}>
        <ShareIcon />
        {copied ? "Link copied" : "Share"}
      </Button>
      <Button asChild variant="secondary">
        <a href={`/api/videos/${publicId}/download`} download>
          <DownloadIcon />
          Download
        </a>
      </Button>
    </div>
  )
}

export { VideoActions }
