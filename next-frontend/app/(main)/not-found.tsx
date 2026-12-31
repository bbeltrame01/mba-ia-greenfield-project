import Link from "next/link"

import { Button } from "@/components/ui/button"

export default function NotFound() {
  return (
    <div className="flex flex-col items-center gap-4 p-12">
      <h1 className="text-h1">Page not found</h1>
      <p className="text-muted-foreground">
        It does not exist or is not available.
      </p>
      <Button asChild>
        <Link href="/">Go to home</Link>
      </Button>
    </div>
  )
}
