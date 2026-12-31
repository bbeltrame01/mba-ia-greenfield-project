import { proxyVideo } from "@/lib/api/proxy"

type Context = { params: Promise<{ publicId: string }> }

export function GET(request: Request, { params }: Context) {
  const { search } = new URL(request.url)
  return proxyVideo(request, params, `/comments${search}`, "optional")
}

export function POST(request: Request, { params }: Context) {
  return proxyVideo(request, params, "/comments")
}
