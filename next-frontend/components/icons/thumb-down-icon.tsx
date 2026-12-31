import * as React from "react"

import { cn } from "@/lib/utils"

function ThumbDownIcon({ className, ...props }: React.ComponentProps<"svg">) {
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
      <path d="M17 13V4h3v9Z" />
      <path d="M17 13l-4 7c-1.5 0-2.5-1-2-3l.5-3H5c-1.2 0-2-1-1.7-2.2L5 5.4C5.300000000000001 4.5 6 4 7 4h10" />
    </svg>
  )
}

export { ThumbDownIcon }
