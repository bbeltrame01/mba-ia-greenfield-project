import Link from "next/link"

import { Button } from "@/components/ui/button"

/** A choice of filter or order, shown as a link so it can be shared. */
function Chip({
  href,
  active,
  children,
}: {
  href: string
  active: boolean
  children: React.ReactNode
}) {
  return (
    <Button
      asChild
      variant="secondary"
      className={
        active
          ? "min-w-0 bg-foreground text-background"
          : "min-w-0 bg-card text-foreground"
      }
    >
      <Link href={href} aria-current={active ? "true" : undefined}>
        {children}
      </Link>
    </Button>
  )
}

export { Chip }
