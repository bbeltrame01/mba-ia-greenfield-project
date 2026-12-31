import { proxyToApi } from "@/lib/api/proxy"

export function GET(request: Request) {
  return proxyToApi(request, `/subscriptions${new URL(request.url).search}`)
}
