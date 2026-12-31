import { proxyVideo } from "@/lib/api/proxy"

type Context = { params: Promise<{ publicId: string }> }

export function GET(request: Request, { params }: Context) {
  return proxyVideo(request, params, "/reaction", "optional")
}

export function PUT(request: Request, { params }: Context) {
  return proxyVideo(request, params, "/reaction")
}

export function DELETE(request: Request, { params }: Context) {
  return proxyVideo(request, params, "/reaction")
}
