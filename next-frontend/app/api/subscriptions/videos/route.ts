import { proxyToApi } from "@/lib/api/proxy"

export function GET(request: Request) {
  const { search } = new URL(request.url)
  return proxyToApi(request, `/subscriptions/videos${search}`)
}
