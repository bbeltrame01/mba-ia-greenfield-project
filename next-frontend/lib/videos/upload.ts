import type { NewVideo, Upload } from "@/lib/api/contracts"
import { api } from "@/lib/api/browser"

export const ACCEPTED_TYPES: Record<string, string> = {
  mp4: "video/mp4",
  webm: "video/webm",
}

/** What the API needs to start an upload, or null for another kind of file. */
export function describeFile(file: File) {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? ""
  const contentType = ACCEPTED_TYPES[extension]
  if (!contentType) return null

  return {
    title: file.name.slice(0, -(extension.length + 1)).trim().slice(0, 100) || "Untitled",
    file_name: file.name,
    content_type: contentType,
    size_bytes: file.size,
  }
}

/** XMLHttpRequest because fetch does not report how much was sent. */
function put(url: string, body: Blob, onProgress: (sent: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open("PUT", url)
    request.upload.onprogress = (event) => onProgress(event.loaded)
    request.onload = () =>
      request.status < 300 ? resolve() : reject(new Error("Upload refused"))
    request.onerror = () => reject(new Error("Upload interrupted"))
    request.send(body)
  })
}

/** The bytes go straight to storage, one part at a time. */
export async function sendParts(
  file: File,
  upload: Upload,
  onProgress: (fraction: number) => void
): Promise<void> {
  const startOf = (part: number) => (part - 1) * upload.part_size_bytes
  const pending = upload.pending_parts.reduce(
    (sum, part) => sum + part.size_bytes,
    0
  )
  let done = file.size - pending

  for (const part of upload.pending_parts) {
    const start = startOf(part.part_number)
    await put(part.url, file.slice(start, start + part.size_bytes), (sent) =>
      onProgress((done + sent) / file.size)
    )
    done += part.size_bytes
    onProgress(done / file.size)
  }
}

export async function startUpload(file: File): Promise<NewVideo> {
  return api<NewVideo>("/api/videos", "POST", describeFile(file))
}

/** Sends what is missing and asks for the processing. Safe to call again. */
export async function finishUpload(
  publicId: string,
  file: File,
  upload: Upload | null,
  onProgress: (fraction: number) => void
): Promise<void> {
  const current =
    upload ?? (await api<Upload>(`/api/videos/${publicId}/upload`))
  await sendParts(file, current, onProgress)
  await api(`/api/videos/${publicId}/upload/completion`, "POST")
}
