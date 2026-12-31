"use client"

import * as React from "react"

import { FieldError } from "@/components/auth/field-error"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { VideoThumbnail } from "@/components/videos/video-thumbnail"
import type { Video, VideoCategory, VideoVisibility } from "@/lib/api/contracts"
import { api } from "@/lib/api/browser"
import { CATEGORY_LABELS, isCategory } from "@/lib/videos/format"

const VISIBILITIES = [
  { value: "public", label: "Public", hint: "Everyone can see your video" },
  {
    value: "unlisted",
    label: "Unlisted",
    hint: "Anyone with the video link can watch your video",
  },
] as const

const THUMBNAIL_TYPES = ["image/jpeg", "image/png", "image/webp"]
const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024

/** Details of one video: saved as a draft or published. */
function VideoDetailsForm({
  video,
  onSaved,
}: {
  video: Video
  onSaved: (video: Video) => void
}) {
  const [title, setTitle] = React.useState(video.title)
  const [description, setDescription] = React.useState(video.description ?? "")
  const [category, setCategory] = React.useState<VideoCategory | "">(
    video.category ?? ""
  )
  const [visibility, setVisibility] = React.useState<VideoVisibility>(
    video.visibility
  )
  const [pending, setPending] = React.useState(false)
  const [message, setMessage] = React.useState<{ text: string; error: boolean }>()
  const route = `/api/videos/${video.public_id}`
  const published = video.published_at !== null
  const titleError = title.trim() ? undefined : "O título é obrigatório."

  async function run(action: () => Promise<Video>, success: string) {
    setPending(true)
    setMessage(undefined)
    try {
      onSaved(await action())
      setMessage({ text: success, error: false })
    } catch (error) {
      setMessage({ text: (error as Error).message, error: true })
    } finally {
      setPending(false)
    }
  }

  const saveFields = () =>
    api<Video>(route, "PATCH", {
      title: title.trim(),
      description: description.trim() || null,
      category: category || null,
      visibility,
    })

  async function saveDraft() {
    if (titleError) return
    await run(async () => {
      const saved = await saveFields()
      return published
        ? api<Video>(`${route}/publication`, "DELETE")
        : saved
    }, "Draft saved.")
  }

  async function publish(event: React.FormEvent) {
    event.preventDefault()
    if (titleError) return
    await run(
      async () => {
        await saveFields()
        return api<Video>(`${route}/publication`, "POST")
      },
      published ? "Changes saved." : "Video published."
    )
  }

  async function changeThumbnail(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    if (!THUMBNAIL_TYPES.includes(file.type) || file.size > MAX_THUMBNAIL_BYTES) {
      setMessage({ text: "Use uma imagem JPG, PNG ou WebP de até 2 MB.", error: true })
      return
    }
    await run(async () => {
      const body = { content_type: file.type, size_bytes: file.size }
      const { url } = await api<{ url: string }>(`${route}/thumbnail`, "POST", body)
      const sent = await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      })
      if (!sent.ok) throw new Error("Não foi possível enviar a imagem.")
      return api<Video>(`${route}/thumbnail/completion`, "POST", body)
    }, "Thumbnail updated.")
  }

  return (
    <form onSubmit={publish} className="flex flex-col gap-6" noValidate>
      <h2 className="text-h2">Details</h2>

      <div className="flex flex-col gap-1">
        <Label htmlFor="title">Title (required)</Label>
        <Input
          id="title"
          value={title}
          maxLength={100}
          aria-invalid={!!titleError}
          aria-describedby={titleError ? "title-error" : undefined}
          onChange={(event) => setTitle(event.target.value)}
        />
        <FieldError id="title-error" message={titleError} />
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor="description">Description</Label>
        <Textarea
          id="description"
          value={description}
          maxLength={5000}
          placeholder="Tell viewers about your video"
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-h3">Thumbnail</legend>
        <p className="text-caption text-muted-foreground">
          Select or upload a picture that shows what&apos;s in your video.
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <VideoThumbnail video={video} className="w-56" />
          <Button asChild variant="secondary">
            <label>
              Change Thumbnail
              <input
                type="file"
                accept={THUMBNAIL_TYPES.join(",")}
                className="sr-only"
                disabled={pending}
                onChange={changeThumbnail}
              />
            </label>
          </Button>
        </div>
      </fieldset>

      <div className="flex flex-col gap-1">
        <Label htmlFor="category">Category</Label>
        <p className="text-caption text-muted-foreground">
          Add your video to a category so viewers can find it more easily.
        </p>
        <select
          id="category"
          value={category}
          onChange={(event) =>
            setCategory(isCategory(event.target.value) ? event.target.value : "")
          }
          className="h-9 max-w-xs rounded-[var(--radius-1)] border border-border bg-input-background px-3 text-body-lg outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <option value="">None</option>
          {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-h3">Visibility</legend>
        <p className="text-caption text-muted-foreground">
          Choose who can see your video.
        </p>
        {VISIBILITIES.map(({ value, label, hint }) => (
          <label key={value} className="flex items-start gap-3">
            <input
              type="radio"
              name="visibility"
              value={value}
              checked={visibility === value}
              onChange={() => setVisibility(value)}
              className="mt-1 accent-primary"
              aria-label={label}
            />
            <span>
              <span className="block text-label-lg">{label}</span>
              <span className="text-caption text-muted-foreground">{hint}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {video.status !== "ready" && (
        <p className="text-muted-foreground">
          {video.status === "error"
            ? "The video could not be processed, so it cannot be published."
            : "You can publish as soon as the processing ends."}
        </p>
      )}
      {message && (
        <p
          role={message.error ? "alert" : "status"}
          className={message.error ? "text-destructive" : "text-link"}
        >
          {message.text}
        </p>
      )}

      <div className="flex justify-end gap-3 border-t border-border pt-4">
        <Button
          type="button"
          variant="secondary"
          disabled={pending}
          onClick={saveDraft}
        >
          {published ? "Save as draft" : "Save draft"}
        </Button>
        <Button type="submit" disabled={pending || video.status !== "ready"}>
          Publish
        </Button>
      </div>
    </form>
  )
}

export { VideoDetailsForm }
