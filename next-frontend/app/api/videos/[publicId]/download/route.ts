import { proxyVideo } from "@/lib/api/proxy";

type Context = { params: Promise<{ publicId: string }> };

export function GET(request: Request, { params }: Context) {
  return proxyVideo(request, params, "/download", "optional");
}
