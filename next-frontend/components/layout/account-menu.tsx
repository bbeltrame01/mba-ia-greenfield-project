"use client"

import * as React from "react"
import Link from "next/link"

import { LogoutButton } from "@/components/auth/logout-button"
import { Avatar } from "@/components/layout/avatar"
import { Button } from "@/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { useSession } from "@/hooks/use-session"

function AccountMenu() {
  const { email, channelSlug, channelName } = useSession()
  const [open, setOpen] = React.useState(false)
  const name = channelName || email

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label="Account menu"
        className="rounded-[var(--radius-full)] outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <Avatar name={name} />
      </PopoverTrigger>
      <PopoverContent aria-label="Account">
        <div className="border-b border-border px-4 pt-1 pb-3">
          <p className="text-label-md text-muted-foreground">Account</p>
          <p className="truncate text-label-lg">{name}</p>
          {channelSlug && (
            <p className="truncate text-muted-foreground">@{channelSlug}</p>
          )}
          <p className="truncate text-caption text-muted-foreground">{email}</p>
        </div>
        <Button
          asChild
          variant="ghost"
          className="w-full justify-start"
          onClick={() => setOpen(false)}
        >
          <Link href="/studio/channel">Edit Channel</Link>
        </Button>
        <LogoutButton />
      </PopoverContent>
    </Popover>
  )
}

export { AccountMenu }
