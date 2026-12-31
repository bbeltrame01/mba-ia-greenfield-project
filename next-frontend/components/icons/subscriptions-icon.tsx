import * as React from "react"

import { cn } from "@/lib/utils"

function SubscriptionsIcon({ className, ...props }: React.ComponentProps<"svg">) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={cn(className)}
      {...props}
    >
      <path d="M4 9h16v11H4Z" />
      <path d="M6 6h12M8 3h8" />
      <path d="m10 12 5 2.5-5 2.5Z" />
    </svg>
  )
}

export { SubscriptionsIcon }
