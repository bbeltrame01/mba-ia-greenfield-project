import Link from "next/link"

import { VideoList } from "@/components/studio/video-list"
import { Button } from "@/components/ui/button"
import { requireSession } from "@/lib/auth/require-session"

export default async function StudioVideosPage() {
  await requireSession("/studio/videos")

  return (
    <div className="flex flex-col gap-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-h1">Channel content</h1>
          <p className="text-muted-foreground">
            Manage your videos and content
          </p>
        </div>
        <Button asChild>
          <Link href="/studio/upload">Upload video</Link>
        </Button>
      </div>
      <VideoList />
    </div>
  )
}
