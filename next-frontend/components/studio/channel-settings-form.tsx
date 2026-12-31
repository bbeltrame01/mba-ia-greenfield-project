"use client"

import * as React from "react"
import { useRouter } from "next/navigation"

import { FieldError } from "@/components/auth/field-error"
import { Avatar } from "@/components/layout/avatar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import type { Channel } from "@/lib/api/contracts"
import { api } from "@/lib/api/browser"
import { formatDate } from "@/lib/videos/format"

const NICKNAME = /^[a-z0-9_]{3,50}$/

function ChannelSettingsForm() {
  const router = useRouter()
  const [saved, setSaved] = React.useState<Channel>()
  const [values, setValues] = React.useState({
    nickname: "",
    name: "",
    description: "",
  })
  const [pending, setPending] = React.useState(false)
  const [message, setMessage] = React.useState<{ text: string; error: boolean }>()

  const reset = (channel: Channel) =>
    setValues({
      nickname: channel.nickname,
      name: channel.name,
      description: channel.description ?? "",
    })

  React.useEffect(() => {
    api<Channel>("/api/channels/me").then(
      (channel) => {
        setSaved(channel)
        reset(channel)
      },
      (cause: Error) => setMessage({ text: cause.message, error: true })
    )
  }, [])

  if (!saved) {
    return message ? (
      <p role="alert" className="text-destructive">
        {message.text}
      </p>
    ) : (
      <p className="text-muted-foreground">Loading…</p>
    )
  }

  // A nickname that was not touched is accepted as it is.
  const nicknameError =
    values.nickname === saved.nickname || NICKNAME.test(values.nickname)
      ? undefined
      : "Use de 3 a 50 letras minúsculas, números ou _."
  const nameError = values.name.trim() ? undefined : "O nome é obrigatório."
  const change = (changes: Partial<typeof values>) => {
    setMessage(undefined)
    setValues((current) => ({ ...current, ...changes }))
  }

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (nicknameError || nameError) return
    setPending(true)
    try {
      const channel = await api<Channel>("/api/channels/me", "PATCH", {
        name: values.name.trim(),
        description: values.description.trim() || null,
        ...(values.nickname !== saved!.nickname && {
          nickname: values.nickname,
        }),
      })
      setSaved(channel)
      reset(channel)
      setMessage({ text: "Channel updated.", error: false })
      // The header shows the channel kept in the session.
      router.refresh()
    } catch (cause) {
      setMessage({ text: (cause as Error).message, error: true })
    } finally {
      setPending(false)
    }
  }

  return (
    <form onSubmit={save} className="flex max-w-3xl flex-col gap-6" noValidate>
      <div className="flex items-center gap-4 rounded-[var(--radius-3)] bg-card p-6">
        <Avatar name={saved.name} className="size-20 text-display" />
        <div className="min-w-0">
          <p className="text-h2">{saved.name}</p>
          <p className="text-muted-foreground">@{saved.nickname}</p>
        </div>
      </div>

      <fieldset className="flex flex-col gap-4 rounded-[var(--radius-3)] bg-card p-6">
        <legend className="sr-only">Basic Information</legend>
        <h2 className="text-h3">Basic Information</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="nickname">Nickname</Label>
            <Input
              id="nickname"
              value={values.nickname}
              maxLength={50}
              aria-invalid={!!nicknameError}
              aria-describedby="nickname-hint nickname-error"
              onChange={(event) => change({ nickname: event.target.value })}
            />
            <p id="nickname-hint" className="text-caption text-muted-foreground">
              Your unique identifier on StreamTube
            </p>
            <FieldError id="nickname-error" message={nicknameError} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="name">Channel Name</Label>
            <Input
              id="name"
              value={values.name}
              maxLength={50}
              aria-invalid={!!nameError}
              aria-describedby="name-hint name-error"
              onChange={(event) => change({ name: event.target.value })}
            />
            <p id="name-hint" className="text-caption text-muted-foreground">
              The name that appears on your channel
            </p>
            <FieldError id="name-error" message={nameError} />
          </div>
        </div>

        <h2 className="mt-2 text-h3">About Channel</h2>
        <div className="flex flex-col gap-1">
          <Label htmlFor="description">Description</Label>
          <Textarea
            id="description"
            value={values.description}
            maxLength={5000}
            aria-describedby="description-hint"
            onChange={(event) => change({ description: event.target.value })}
          />
          <p
            id="description-hint"
            className="flex justify-between text-caption text-muted-foreground"
          >
            <span>Describe your channel in up to 5000 characters</span>
            <span>{values.description.length} / 5000</span>
          </p>
        </div>
      </fieldset>

      {message && (
        <p
          role={message.error ? "alert" : "status"}
          className={message.error ? "text-destructive" : "text-link"}
        >
          {message.text}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3">
        <p className="mr-auto text-caption text-muted-foreground">
          Last updated: {formatDate(saved.updated_at)}
        </p>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            reset(saved)
            setMessage(undefined)
          }}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          Save Changes
        </Button>
      </div>
    </form>
  )
}

export { ChannelSettingsForm }
