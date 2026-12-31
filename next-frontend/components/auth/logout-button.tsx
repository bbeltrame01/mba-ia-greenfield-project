"use client"

import * as React from "react"
import { useRouter } from "next/navigation"

import { Button } from "@/components/ui/button"
import { useHydrated } from "@/hooks/use-hydrated"

function LogoutButton({ className }: { className?: string }) {
  const router = useRouter()
  const hydrated = useHydrated()
  const [pending, setPending] = React.useState(false)
  const [failed, setFailed] = React.useState(false)
  const sent = React.useRef(false)

  async function signOut() {
    if (sent.current) return
    sent.current = true
    setPending(true)
    setFailed(false)

    const response = await fetch("/api/auth/logout", { method: "POST" }).catch(
      () => null
    )
    if (response?.ok) {
      router.refresh()
      return
    }
    sent.current = false
    setPending(false)
    setFailed(true)
  }

  return (
    <div className={className}>
      <Button
        type="button"
        variant="ghost"
        className="w-full justify-start"
        disabled={!hydrated || pending}
        onClick={signOut}
      >
        Sign out
      </Button>
      {failed && (
        <p role="alert" className="px-4 text-caption text-destructive">
          Não foi possível sair. Tente novamente.
        </p>
      )}
    </div>
  )
}

export { LogoutButton }
