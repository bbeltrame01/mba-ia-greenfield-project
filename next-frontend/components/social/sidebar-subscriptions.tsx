"use client"

import * as React from "react"
import Link from "next/link"

import { Avatar } from "@/components/layout/avatar"
import { SUBSCRIPTIONS_CHANGED } from "@/components/social/subscriptions-changed"
import { useSession } from "@/hooks/use-session"
import { read } from "@/lib/api/browser"
import type { SubscriptionList } from "@/lib/api/contracts"

/** Quick way to the followed channels, at the foot of the menu. */
function SidebarSubscriptions() {
  const { isLoggedIn } = useSession()
  const [list, setList] = React.useState<SubscriptionList>()

  React.useEffect(() => {
    if (!isLoggedIn) return
    let active = true
    const load = () =>
      read<SubscriptionList>("/api/subscriptions?limit=10").then(
        (next) => active && setList(next),
        // The menu is not the place for the error; the page shows it.
        () => {}
      )
    load()
    window.addEventListener(SUBSCRIPTIONS_CHANGED, load)
    return () => {
      active = false
      window.removeEventListener(SUBSCRIPTIONS_CHANGED, load)
    }
  }, [isLoggedIn])

  return (
    <div className="mt-4 flex flex-col gap-1 border-t border-border pt-4">
      <p className="px-3 text-label-lg">Subscriptions</p>
      {!isLoggedIn && (
        <p className="px-3 text-caption text-muted-foreground">
          Sign in to follow channels.
        </p>
      )}
      {isLoggedIn && list?.total === 0 && (
        <p className="px-3 text-caption text-muted-foreground">
          No subscriptions yet.
        </p>
      )}
      {isLoggedIn &&
        list?.items.map((channel) => (
          <Link
            key={channel.nickname}
            href={`/channel/${channel.nickname}`}
            className="flex items-center gap-3 rounded-[var(--radius-2)] px-3 py-1 text-label-md hover:bg-muted"
          >
            <Avatar name={channel.name} className="size-6" />
            <span className="truncate">{channel.name}</span>
          </Link>
        ))}
      {isLoggedIn && !!list && list.total > list.items.length && (
        <Link href="/subscriptions" className="px-3 text-label-md text-link">
          Show all ({list.total})
        </Link>
      )}
    </div>
  )
}

export { SidebarSubscriptions }
