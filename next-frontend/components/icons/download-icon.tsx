import * as React from "react"

import { cn } from "@/lib/utils"

function DownloadIcon({ className, ...props }: React.ComponentProps<"svg">) {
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
      <path d="M12 4v11m0 0-5-5m5 5 5-5" />
      <path d="M4 20h16" />
    </svg>
  )
}

export { DownloadIcon }
