"use client"

import * as React from "react"
import { usePathname } from "next/navigation"

import { AppHeader } from "@/components/layout/app-header"
import { AppSidebar } from "@/components/layout/app-sidebar"
import { useSession } from "@/hooks/use-session"
import { cn } from "@/lib/utils"

function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const { isLoggedIn } = useSession()
  // Kept with the page it was chosen on, so that a new page starts over.
  const [choice, setChoice] = React.useState<{ path: string; open: boolean }>()
  const open = choice?.path === pathname ? choice.open : undefined
  // The video page has no menu until asked for; small screens neither.
  const byDefault = !pathname.startsWith("/watch/")

  function toggle() {
    const wide = window.matchMedia("(min-width: 1024px)").matches
    setChoice({ path: pathname, open: !(open ?? (wide && byDefault)) })
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader onToggleMenu={toggle} />
      <div className="flex flex-1">
        <AppSidebar
          className={cn(
            open === undefined && (byDefault ? "hidden lg:flex" : "hidden"),
            open === true && "flex",
            open === false && "hidden"
          )}
        />
        {/* Signing out starts the page over: nothing of the person stays. */}
        <main key={String(isLoggedIn)} className="min-w-0 flex-1">
          {children}
        </main>
      </div>
    </div>
  )
}

export { AppShell }
