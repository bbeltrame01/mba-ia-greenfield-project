import { proxyToApi } from "@/lib/api/proxy"

export function GET(request: Request) {
  return proxyToApi(request, `/liked-videos${new URL(request.url).search}`)
}
