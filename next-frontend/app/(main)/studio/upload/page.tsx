import { UploadStudio } from "@/components/studio/upload-studio"
import { requireSession } from "@/lib/auth/require-session"

export default async function UploadPage() {
  await requireSession("/studio/upload")

  return (
    <div className="flex flex-col gap-4 p-4 sm:p-6">
      <h1 className="text-h1">Upload video</h1>
      <UploadStudio />
    </div>
  )
}
