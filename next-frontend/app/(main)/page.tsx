import { Chip } from "@/components/videos/chip"
import { Pagination } from "@/components/videos/pagination"
import { VideoGrid } from "@/components/videos/video-grid"
import { Button } from "@/components/ui/button"
import type { VideoList } from "@/lib/api/contracts"
import { getPublic } from "@/lib/api/server"
import { CATEGORY_LABELS, isCategory } from "@/lib/videos/format"

/** Filters of the design that the platform does not have yet. */
const COMING_SOON = ["Live", "Mixes", "Watched", "New to you"]

export default async function HomePage({ searchParams }: PageProps<"/">) {
  const params = await searchParams
  const category = isCategory(params.category) ? params.category : undefined
  const q = typeof params.q === "string" ? params.q.slice(0, 100) : ""
  const page = Math.max(1, Math.trunc(Number(params.page)) || 1)

  const query = new URLSearchParams({ page: String(page) })
  if (category) query.set("category", category)
  if (q) query.set("q", q)
  const list = await getPublic<VideoList>(`/videos?${query}`)

  const hrefFor = (target: number) => {
    const next = new URLSearchParams(query)
    next.set("page", String(target))
    return `/?${next}`
  }

  return (
    <div className="flex flex-col gap-6 p-4">
      <h1 className="sr-only">Home</h1>
      <nav aria-label="Categories" className="flex gap-3 overflow-x-auto pb-1">
        <Chip href="/" active={!category && !q}>
          All
        </Chip>
        {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
          <Chip
            key={value}
            href={`/?category=${value}`}
            active={category === value}
          >
            {label}
          </Chip>
        ))}
        {COMING_SOON.map((label) => (
          <Button
            key={label}
            variant="secondary"
            className="min-w-0"
            disabled
            title="Coming soon"
          >
            {label}
          </Button>
        ))}
      </nav>

      {q && <p className="text-body-lg">Results for “{q}”</p>}

      {list?.items.length ? (
        <>
          <VideoGrid videos={list.items} />
          <Pagination
            page={list.page}
            total={list.total}
            limit={list.limit}
            hrefFor={hrefFor}
          />
        </>
      ) : (
        <p className="py-12 text-center text-muted-foreground">
          No videos found.
        </p>
      )}
    </div>
  )
}
