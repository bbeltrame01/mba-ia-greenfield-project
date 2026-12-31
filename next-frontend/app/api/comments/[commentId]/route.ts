import { proxyComment } from "@/lib/api/proxy"

type Context = { params: Promise<{ commentId: string }> }

export function DELETE(request: Request, { params }: Context) {
  return proxyComment(request, params)
}
