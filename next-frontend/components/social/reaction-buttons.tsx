"use client"

import * as React from "react"

import { ThumbDownIcon } from "@/components/icons/thumb-down-icon"
import { ThumbUpIcon } from "@/components/icons/thumb-up-icon"
import { useSignIn } from "@/components/social/use-sign-in"
import { Button } from "@/components/ui/button"
import { api } from "@/lib/api/browser"
import type { ReactionSummary, ReactionType } from "@/lib/api/contracts"
import { cn } from "@/lib/utils"

const CHOICES = [
  { type: "like", label: "Like", icon: ThumbUpIcon, side: "rounded-r-none" },
  {
    type: "dislike",
    label: "Dislike",
    icon: ThumbDownIcon,
    side: "rounded-l-none",
  },
] as const

/** Like and dislike of a video or a comment; a second click takes it back. */
function ReactionButtons({
  path,
  summary,
  onChange,
  subject = "",
}: {
  /** BFF route of the reaction. */
  path: string
  /** Undefined while loading. */
  summary: ReactionSummary | undefined
  onChange: (summary: ReactionSummary) => void
  /** Ends the accessible name, as in "Like comment". */
  subject?: string
}) {
  const { isLoggedIn, signIn } = useSignIn()
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string>()

  async function choose(type: ReactionType) {
    if (!isLoggedIn) return signIn()
    setBusy(true)
    setError(undefined)
    try {
      onChange(
        summary?.my_reaction === type
          ? await api<ReactionSummary>(path, "DELETE")
          : await api<ReactionSummary>(path, "PUT", { type })
      )
    } catch (cause) {
      setError((cause as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex">
        {CHOICES.map(({ type, label, icon: Icon, side }) => {
          const count = type === "like" ? summary?.likes : summary?.dislikes
          const chosen = summary?.my_reaction === type
          const name = subject ? `${label} ${subject}` : label
          return (
            <Button
              key={type}
              variant="secondary"
              className={cn(
                "min-w-0",
                side,
                chosen && "bg-foreground text-background"
              )}
              disabled={!summary || busy}
              aria-pressed={chosen}
              aria-label={count === undefined ? name : `${name} (${count})`}
              onClick={() => choose(type)}
            >
              <Icon />
              {!!count && <span aria-hidden="true">{count}</span>}
            </Button>
          )
        })}
      </div>
      {error && (
        <span role="alert" className="text-caption text-destructive">
          {error}
        </span>
      )}
    </div>
  )
}

export { ReactionButtons }
