import { proxyComment } from "@/lib/api/proxy"

type Context = { params: Promise<{ commentId: string }> }

export function PUT(request: Request, { params }: Context) {
  return proxyComment(request, params, "/reaction")
}

export function DELETE(request: Request, { params }: Context) {
  return proxyComment(request, params, "/reaction")
}
