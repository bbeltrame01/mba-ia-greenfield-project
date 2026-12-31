import Link from "next/link"

import { Button } from "@/components/ui/button"

/** First, last and the neighbours of the current page. */
export function pagesToShow(current: number, last: number): (number | null)[] {
  const pages = [...Array(last).keys()]
    .map((index) => index + 1)
    .filter(
      (page) => page === 1 || page === last || Math.abs(page - current) <= 1
    )
  return pages.flatMap((page, index) =>
    index > 0 && page - pages[index - 1] > 1 ? [null, page] : [page]
  )
}

function Pagination({
  page,
  total,
  limit,
  hrefFor,
  onSelect,
}: {
  page: number
  total: number
  limit: number
  /** Links for pages rendered by the server, `onSelect` for client lists. */
  hrefFor?: (page: number) => string
  onSelect?: (page: number) => void
}) {
  const last = Math.ceil(total / limit)
  if (last <= 1) return null

  return (
    <nav aria-label="Pagination" className="flex justify-center gap-2 py-6">
      {pagesToShow(page, last).map((item, index) =>
        item === null ? (
          <span key={`gap-${index}`} className="px-2 text-muted-foreground">
            …
          </span>
        ) : (
          <Button
            key={item}
            asChild={!!hrefFor}
            size="icon"
            variant={item === page ? "default" : "ghost"}
            aria-current={item === page ? "page" : undefined}
            onClick={onSelect && (() => onSelect(item))}
          >
            {hrefFor ? <Link href={hrefFor(item)}>{item}</Link> : item}
          </Button>
        )
      )}
    </nav>
  )
}

export { Pagination }
