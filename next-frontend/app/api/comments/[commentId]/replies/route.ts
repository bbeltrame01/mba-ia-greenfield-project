import { proxyComment } from "@/lib/api/proxy"

type Context = { params: Promise<{ commentId: string }> }

export function GET(request: Request, { params }: Context) {
  const { search } = new URL(request.url)
  return proxyComment(request, params, `/replies${search}`, "optional")
}
