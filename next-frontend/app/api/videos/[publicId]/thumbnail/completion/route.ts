import { proxyVideo } from "@/lib/api/proxy";

type Context = { params: Promise<{ publicId: string }> };

export function POST(request: Request, { params }: Context) {
  return proxyVideo(request, params, "/thumbnail/completion");
}
