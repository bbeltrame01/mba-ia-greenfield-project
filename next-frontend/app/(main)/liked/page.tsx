import { PersonalVideoList } from "@/components/videos/personal-video-list"
import { requireSession } from "@/lib/auth/require-session"

export default async function LikedVideosPage() {
  await requireSession("/liked")

  return (
    <div className="flex flex-col gap-6 p-4">
      <h1 className="text-h1">Liked videos</h1>
      <PersonalVideoList
        path="/api/liked-videos"
        empty="You have not liked any video yet."
      />
    </div>
  )
}
