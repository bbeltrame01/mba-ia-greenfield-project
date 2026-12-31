import { PersonalVideoList } from "@/components/videos/personal-video-list"
import { requireSession } from "@/lib/auth/require-session"

export default async function SubscriptionsPage() {
  await requireSession("/subscriptions")

  return (
    <div className="flex flex-col gap-6 p-4">
      <h1 className="text-h1">Subscriptions</h1>
      <PersonalVideoList
        path="/api/subscriptions/videos"
        empty="No videos from the channels you follow yet."
      />
    </div>
  )
}
