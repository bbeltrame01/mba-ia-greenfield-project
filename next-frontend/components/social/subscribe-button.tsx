"use client"

import * as React from "react"

import { SUBSCRIPTIONS_CHANGED } from "@/components/social/subscriptions-changed"
import { useSignIn } from "@/components/social/use-sign-in"
import { Button } from "@/components/ui/button"
import { api, read } from "@/lib/api/browser"
import type { SubscriptionStatus } from "@/lib/api/contracts"

/**
 * Subscribers of a channel and the button to follow it. The owner of the
 * channel only sees the number.
 */
function SubscribeButton({ nickname }: { nickname: string }) {
  const { isLoggedIn, signIn } = useSignIn()
  const [status, setStatus] = React.useState<SubscriptionStatus>()
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string>()
  const path = `/api/channels/${nickname}/subscription`

  React.useEffect(() => {
    let active = true
    read<SubscriptionStatus>(path).then(
      (next) => active && setStatus(next),
      // No button without knowing whose channel this is.
      () => {}
    )
    return () => {
      active = false
    }
  }, [path])

  if (!status) return null

  async function toggle() {
    if (!isLoggedIn) return signIn()
    setBusy(true)
    setError(undefined)
    try {
      setStatus(
        await api<SubscriptionStatus>(
          path,
          status?.subscribed ? "DELETE" : "PUT"
        )
      )
      window.dispatchEvent(new Event(SUBSCRIPTIONS_CHANGED))
    } catch (cause) {
      setError((cause as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-muted-foreground">
        {status.subscribers}{" "}
        {status.subscribers === 1 ? "subscriber" : "subscribers"}
      </span>
      {!status.own && (
        <Button
          variant={status.subscribed ? "secondary" : "default"}
          aria-pressed={status.subscribed}
          disabled={busy}
          onClick={toggle}
        >
          {status.subscribed ? "Subscribed" : "Subscribe"}
        </Button>
      )}
      {error && (
        <span role="alert" className="text-caption text-destructive">
          {error}
        </span>
      )}
    </div>
  )
}

export { SubscribeButton }
