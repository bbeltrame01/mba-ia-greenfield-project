"use client"

import * as React from "react"

import { UploadIcon } from "@/components/icons/upload-icon"
import { useVideo } from "@/components/studio/use-video"
import { VideoDetailsForm } from "@/components/studio/video-details-form"
import { VideoSummary } from "@/components/studio/video-summary"
import { Button } from "@/components/ui/button"
import { useHydrated } from "@/hooks/use-hydrated"
import type { Upload } from "@/lib/api/contracts"
import { describeFile, finishUpload, startUpload } from "@/lib/videos/upload"

function UploadStudio() {
  const hydrated = useHydrated()
  const [file, setFile] = React.useState<File>()
  const [publicId, setPublicId] = React.useState<string>()
  const [progress, setProgress] = React.useState(0)
  const [sent, setSent] = React.useState(false)
  const [error, setError] = React.useState<string>()
  const busy = React.useRef(false)
  const { video, setVideo } = useVideo(publicId)
  const percent = Math.floor(progress * 100)

  // Leaving now would lose the upload.
  React.useEffect(() => {
    if (!file || sent) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [file, sent])

  async function send(chosen: File, id?: string, upload: Upload | null = null) {
    busy.current = true
    setError(undefined)
    try {
      await finishUpload(id!, chosen, upload, setProgress)
      setSent(true)
      // The video was read before the upload ended: read it again.
      setPublicId(undefined)
      window.setTimeout(() => setPublicId(id), 0)
    } catch (cause) {
      setError((cause as Error).message)
    } finally {
      busy.current = false
    }
  }

  async function choose(chosen: File | undefined) {
    if (!chosen || busy.current) return
    if (!describeFile(chosen)) {
      setError("Escolha um arquivo MP4 ou WebM.")
      return
    }
    busy.current = true
    setError(undefined)
    try {
      const created = await startUpload(chosen)
      setFile(chosen)
      setPublicId(created.video.public_id)
      setVideo(created.video)
      await send(chosen, created.video.public_id, created.upload)
    } catch (cause) {
      busy.current = false
      setError((cause as Error).message)
    }
  }

  if (!file) {
    return (
      <div
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault()
          void choose(event.dataTransfer.files[0])
        }}
        className="flex flex-col items-center gap-4 rounded-[var(--radius-3)] border border-dashed border-border bg-card px-4 py-20 text-center"
      >
        <UploadIcon className="size-16 text-muted-foreground" />
        <p className="text-h2">Drag and drop video files to upload</p>
        <p className="text-muted-foreground">
          Your videos will be private until you publish them.
        </p>
        <Button asChild>
          <label aria-disabled={!hydrated}>
            Select files
            <input
              type="file"
              accept=".mp4,.webm,video/mp4,video/webm"
              className="sr-only"
              disabled={!hydrated}
              onChange={(event) => void choose(event.target.files?.[0])}
            />
          </label>
        </Button>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
      </div>
    )
  }

  const state = sent
    ? video?.status === "ready"
      ? "Checks complete. No issues found."
      : video?.status === "error"
        ? "Processing failed."
        : "Processing…"
    : `Uploading… ${percent}%`

  return (
    <div className="flex flex-col gap-6">
      <section
        aria-label="Upload progress"
        className="flex flex-col gap-2 rounded-[var(--radius-2)] bg-card p-4"
      >
        <p className="truncate text-label-lg">{file.name}</p>
        <p role="status" className="text-caption text-muted-foreground">
          {state}
        </p>
        <progress
          aria-label="Upload"
          value={sent ? 1 : progress}
          max={1}
          className="h-1 w-full accent-blue-500"
        />
        {error && (
          <div className="flex items-center gap-3">
            <p role="alert" className="text-destructive">
              {error}
            </p>
            <Button variant="secondary" onClick={() => void send(file, publicId)}>
              Retry
            </Button>
          </div>
        )}
      </section>

      {video && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          {/* Keyed so that what was typed survives the reads of the status. */}
          <VideoDetailsForm
            key={video.public_id}
            video={video}
            onSaved={setVideo}
          />
          <VideoSummary video={video} />
        </div>
      )}
    </div>
  )
}

export { UploadStudio }
