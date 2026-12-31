import { proxyToApi } from "@/lib/api/proxy";
import type { Channel } from "@/lib/api/contracts";
import { getSession } from "@/lib/auth/session";

export function GET(request: Request) {
  return proxyToApi(request, "/channels/me");
}

export async function PATCH(request: Request) {
  const response = await proxyToApi(request, "/channels/me");
  if (response.ok) {
    // The header shows the channel kept in the session.
    const channel = (await response.clone().json()) as Channel;
    const session = await getSession();
    session.channelSlug = channel.nickname;
    session.channelName = channel.name;
    await session.save();
  }
  return response;
}
