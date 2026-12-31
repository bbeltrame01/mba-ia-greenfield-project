import * as React from "react"

import { cn } from "@/lib/utils"

function ThumbUpIcon({ className, ...props }: React.ComponentProps<"svg">) {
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
      <path d="M7 11v9H4v-9Z" />
      <path d="M7 11l4-7c1.5 0 2.5 1 2 3l-.5 3H19c1.2 0 2 1 1.7 2.2l-1.7 6.4c-.3.9-1 1.4-2 1.4H7" />
    </svg>
  )
}

export { ThumbUpIcon }
