import { cn } from "@/lib/utils"

/** Channels have no picture yet: the first letter of the name stands for it. */
function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-full)] bg-blue-700 text-label-lg text-neutral-100 uppercase",
        className
      )}
    >
      {name.trim().charAt(0) || "?"}
    </span>
  )
}

export { Avatar }
