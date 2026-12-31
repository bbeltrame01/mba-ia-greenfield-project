"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import { HomeIcon } from "@/components/icons/home-icon"
import { SubscriptionsIcon } from "@/components/icons/subscriptions-icon"
import { ThumbUpIcon } from "@/components/icons/thumb-up-icon"
import { VideosIcon } from "@/components/icons/videos-icon"
import { SidebarSubscriptions } from "@/components/social/sidebar-subscriptions"
import { cn } from "@/lib/utils"

const ITEMS = [
  { label: "Home", href: "/", icon: HomeIcon },
  { label: "Subscriptions", href: "/subscriptions", icon: SubscriptionsIcon },
  { label: "Your videos", href: "/studio/videos", icon: VideosIcon },
  { label: "Liked videos", href: "/liked", icon: ThumbUpIcon },
]

const ITEM =
  "flex items-center gap-4 rounded-[var(--radius-2)] px-3 py-2 text-label-md [&_svg]:size-5"

function AppSidebar({ className }: { className?: string }) {
  const pathname = usePathname()

  return (
    <nav
      aria-label="Main"
      className={cn(
        "w-60 shrink-0 flex-col gap-1 border-r border-border bg-background p-3",
        className
      )}
    >
      {ITEMS.map(({ label, href, icon: Icon }) => (
        <Link
          key={label}
          href={href}
          aria-current={pathname === href ? "page" : undefined}
          className={cn(ITEM, "hover:bg-muted aria-[current=page]:bg-muted")}
        >
          <Icon />
          {label}
        </Link>
      ))}
      <SidebarSubscriptions />
    </nav>
  )
}

export { AppSidebar }
