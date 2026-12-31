import { VideoEditor } from "@/components/studio/video-editor"
import { requireSession } from "@/lib/auth/require-session"

export default async function EditVideoPage({
  params,
}: PageProps<"/studio/videos/[publicId]/edit">) {
  const { publicId } = await params
  await requireSession(`/studio/videos/${publicId}/edit`)

  return (
    <div className="flex flex-col gap-4 p-4 sm:p-6">
      <h1 className="text-h1">Publish / Edit Video</h1>
      <VideoEditor publicId={publicId} />
    </div>
  )
}
