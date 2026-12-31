"use client"

import * as React from "react"

import { DownloadIcon } from "@/components/icons/download-icon"
import { ShareIcon } from "@/components/icons/share-icon"
import { ReactionButtons } from "@/components/social/reaction-buttons"
import { Button } from "@/components/ui/button"
import { read } from "@/lib/api/browser"
import type { ReactionSummary } from "@/lib/api/contracts"

function VideoActions({
  publicId,
  published,
}: {
  publicId: string
  /** A draft takes no likes. */
  published: boolean
}) {
  const [copied, setCopied] = React.useState(false)
  const [reactions, setReactions] = React.useState<ReactionSummary>()
  const reactionPath = `/api/videos/${publicId}/reaction`

  React.useEffect(() => {
    if (!published) return
    let active = true
    read<ReactionSummary>(reactionPath).then(
      // A click made while loading already brought a newer answer.
      (summary) => active && setReactions((current) => current ?? summary),
      // The buttons stay disabled.
      () => {}
    )
    return () => {
      active = false
    }
  }, [published, reactionPath])

  async function share() {
    const url = `${window.location.origin}/watch/${publicId}`
    await navigator.clipboard?.writeText(url).then(() => setCopied(true))
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <ReactionButtons
        path={reactionPath}
        summary={reactions}
        onChange={setReactions}
      />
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
