import { NextResponse } from "next/server";

import type { LoginDto, LoginTokenPair, ApiErrorEnvelope } from "@/lib/api/contracts";
import { clientAddressHeaders } from "@/lib/api/client-address";
import { upstream } from "@/lib/api/upstream";
import { setSession } from "@/lib/auth/session";

/** The header shows the channel; signing in works even if this read fails. */
async function findChannel(accessToken: string, request: Request) {
  try {
    const { data } = await upstream.GET("/channels/me", {
      headers: {
        ...clientAddressHeaders(request),
        Authorization: `Bearer ${accessToken}`,
      },
    });
    return data;
  } catch {
    return undefined;
  }
}

export async function POST(request: Request) {
  const body = (await request.json()) as LoginDto;

  const { data, error, response } = await upstream.POST("/auth/login", {
    body: body as never,
    headers: clientAddressHeaders(request),
  });
  if (error) {
    return NextResponse.json<ApiErrorEnvelope>(error as ApiErrorEnvelope, {
      status: response.status,
    });
  }

  const tokens = data as LoginTokenPair;

  const channel = await findChannel(tokens.access_token ?? "", request);

  // Seal tokens into the iron-session cookie — tokens never cross to the browser.
  await setSession({
    accessToken: tokens.access_token ?? "",
    refreshToken: tokens.refresh_token ?? "",
    userId: "",
    email: (body as Record<string, string>).email ?? "",
    channelSlug: channel?.nickname ?? "",
    channelName: channel?.name,
  });

  // FE-facing body omits access_token / refresh_token (per API Contract).
  return NextResponse.json({}, { status: 200 });
}
