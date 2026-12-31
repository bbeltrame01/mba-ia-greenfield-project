"use client"

import Form from "next/form"
import Link from "next/link"

import { BrandLogo } from "@/components/auth/brand-logo"
import { MenuIcon } from "@/components/icons/menu-icon"
import { SearchIcon } from "@/components/icons/search-icon"
import { UploadIcon } from "@/components/icons/upload-icon"
import { AccountMenu } from "@/components/layout/account-menu"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/ui/icon-button"
import { Input } from "@/components/ui/input"
import { useSession } from "@/hooks/use-session"

function AppHeader({ onToggleMenu }: { onToggleMenu: () => void }) {
  const { isLoggedIn } = useSession()

  return (
    <header className="sticky top-0 z-40 flex items-center gap-2 border-b border-border bg-background px-4 py-2 sm:gap-4">
      <IconButton aria-label="Toggle menu" onClick={onToggleMenu}>
        <MenuIcon />
      </IconButton>
      <Link href="/" aria-label="StreamTube home" className="hidden sm:block">
        <BrandLogo />
      </Link>

      <Form action="/" role="search" className="mx-auto flex w-full max-w-xl">
        <Input
          type="search"
          name="q"
          aria-label="Search"
          placeholder="Search"
          className="rounded-r-none"
        />
        <Button
          type="submit"
          variant="secondary"
          aria-label="Submit search"
          className="min-w-0 rounded-l-none"
        >
          <SearchIcon />
        </Button>
      </Form>

      {isLoggedIn ? (
        <>
          <Button asChild variant="ghost" size="icon">
            <Link href="/studio/upload" aria-label="Upload video">
              <UploadIcon />
            </Link>
          </Button>
          <AccountMenu />
        </>
      ) : (
        <>
          <Button asChild variant="ghost" className="min-w-0">
            <Link href="/signup">Sign up</Link>
          </Button>
          <Button asChild>
            <Link href="/login">Sign in</Link>
          </Button>
        </>
      )}
    </header>
  )
}

export { AppHeader }
