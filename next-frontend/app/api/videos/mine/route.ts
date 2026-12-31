import { proxyToApi } from "@/lib/api/proxy";

export function GET(request: Request) {
  return proxyToApi(request, `/videos/mine${new URL(request.url).search}`);
}
