import { clientAddressHeaders } from "@/lib/api/client-address";
import { env } from "@/lib/env";

import { destroySession, getSession, setSession } from "./session";

type TokenPair = { accessToken: string; refreshToken: string };
/** The API could not renew now; the session may still be good. */
type Refusal = { status: number; body: string; contentType: string };
type Renewal = { tokens: TokenPair } | { refusal: Refusal } | "ended";

/** Keyed by refresh token: people never share the refresh of one another. */
const flights = new Map<string, Promise<Renewal>>();

async function requestTokens(
  refreshToken: string,
  request: Request
): Promise<Renewal> {
  const res = await fetch(`${env.API_URL}/auth/refresh`, {
    method: "POST",
    headers: {
      ...clientAddressHeaders(request),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ refresh_token: refreshToken }),
  });
  if (res.status === 429 || res.status >= 500) {
    return {
      refusal: {
        status: res.status,
        body: await res.text(),
        contentType: res.headers.get("Content-Type") ?? "application/json",
      },
    };
  }
  if (!res.ok) return "ended";

  const data = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
  };
  if (!data.access_token || !data.refresh_token) return "ended";
  return {
    tokens: { accessToken: data.access_token, refreshToken: data.refresh_token },
  };
}

/** `used` is the refresh token the refused call was made with. */
async function refreshOnce(
  used: string,
  request: Request
): Promise<"renewed" | "ended" | Refusal> {
  const session = await getSession();
  // Another call of this request has renewed the session meanwhile.
  if (session.refreshToken !== used) {
    return session.isLoggedIn ? "renewed" : "ended";
  }

  const running = flights.get(used);
  const flight = running ?? requestTokens(used, request);
  if (!running) flights.set(used, flight);

  try {
    const renewal = await flight;
    if (renewal === "ended") {
      await destroySession();
      return "ended";
    }
    if ("refusal" in renewal) return renewal.refusal;
    await setSession({
      ...renewal.tokens,
      userId: session.userId,
      email: session.email,
      channelSlug: session.channelSlug,
      channelName: session.channelName,
    });
    return "renewed";
  } finally {
    // Removed only after the new tokens are saved.
    if (!running) flights.delete(used);
  }
}

/**
 * Calls the API on behalf of `request`, renewing the tokens if they are refused.
 * Only a refresh token that is no longer good ends the session.
 */
export async function withRefresh(
  request: Request,
  fetcher: () => Promise<Response>
): Promise<Response> {
  const { refreshToken } = await getSession();
  const response = await fetcher();

  if (response.status !== 401) {
    return response;
  }

  const outcome = await refreshOnce(refreshToken, request);

  if (outcome === "ended") {
    return new Response(
      JSON.stringify({
        statusCode: 401,
        error: "UNAUTHORIZED",
        message: "Session expired",
      }),
      { status: 401, headers: { "Content-Type": "application/json" } }
    );
  }

  if (outcome !== "renewed") {
    return new Response(outcome.body, {
      status: outcome.status,
      headers: { "Content-Type": outcome.contentType },
    });
  }

  return fetcher();
}
