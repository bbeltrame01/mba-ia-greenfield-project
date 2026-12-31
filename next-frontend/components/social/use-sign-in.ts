"use client"

import { usePathname, useRouter } from "next/navigation"

import { useSession } from "@/hooks/use-session"

/** For actions that need an account: sends the person to sign in and back. */
function useSignIn() {
  const { isLoggedIn } = useSession()
  const pathname = usePathname()
  const router = useRouter()
  const href = `/login?next=${encodeURIComponent(pathname)}`

  return { isLoggedIn, href, signIn: () => router.push(href) }
}

export { useSignIn }
