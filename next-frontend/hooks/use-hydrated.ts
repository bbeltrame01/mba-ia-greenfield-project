"use client"

import { useSyncExternalStore } from "react"

const subscribe = () => () => {}

// False in the server HTML and while React hydrates it, true from then on.
// Until it is true, no event handler of the page runs.
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  )
}
