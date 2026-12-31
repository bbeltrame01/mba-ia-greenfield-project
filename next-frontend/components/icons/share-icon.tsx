import * as React from "react"

import { cn } from "@/lib/utils"

function ShareIcon({ className, ...props }: React.ComponentProps<"svg">) {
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
      <path d="M14 5l6 6-6 6v-4c-5 0-8 1.500000000000002-10 6 0-7 4-11 10-11Z" />
    </svg>
  )
}

export { ShareIcon }
