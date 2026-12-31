import * as React from "react"

import { cn } from "@/lib/utils"

function VideosIcon({ className, ...props }: React.ComponentProps<"svg">) {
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
      <path d="M3 6h18v12H3Z" />
      <path d="m10 9 5 3-5 3Z" />
    </svg>
  )
}

export { VideosIcon }
