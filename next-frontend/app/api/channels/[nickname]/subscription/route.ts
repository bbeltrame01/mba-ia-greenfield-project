import { proxyChannel } from "@/lib/api/proxy"

type Context = { params: Promise<{ nickname: string }> }

export function GET(request: Request, { params }: Context) {
  return proxyChannel(request, params, "/subscription", "optional")
}

export function PUT(request: Request, { params }: Context) {
  return proxyChannel(request, params, "/subscription")
}

export function DELETE(request: Request, { params }: Context) {
  return proxyChannel(request, params, "/subscription")
}
