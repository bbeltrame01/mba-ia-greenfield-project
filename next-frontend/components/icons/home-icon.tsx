import * as React from "react"

import { cn } from "@/lib/utils"

function HomeIcon({ className, ...props }: React.ComponentProps<"svg">) {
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
      <path d="M4 10.5 12 4l8 6.5V20h-5v-6H9v6H4Z" />
    </svg>
  )
}

export { HomeIcon }
