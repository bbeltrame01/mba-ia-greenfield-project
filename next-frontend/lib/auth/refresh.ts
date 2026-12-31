import { env } from "@/lib/env";

import { destroySession, getSession, setSession } from "./session";

type TokenPair = { accessToken: string; refreshToken: string };

/** Keyed by refresh token: people never share the refresh of one another. */
const flights = new Map<string, Promise<TokenPair | null>>();

async function requestTokens(refreshToken: string): Promise<TokenPair | null> {
  const res = await fetch(`${env.API_URL}/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: refreshToken }),
  });
  if (!res.ok) return null;

  const data = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
  };
  if (!data.access_token || !data.refresh_token) return null;
  return { accessToken: data.access_token, refreshToken: data.refresh_token };
}

/** `used` is the refresh token the refused call was made with. */
async function refreshOnce(used: string): Promise<boolean> {
  const session = await getSession();
  // Another call of this request has renewed the session meanwhile.
  if (session.refreshToken !== used) return session.isLoggedIn;

  const running = flights.get(used);
  const flight = running ?? requestTokens(used);
  if (!running) flights.set(used, flight);

  try {
    const tokens = await flight;
    if (!tokens) {
      await destroySession();
      return false;
    }
    await setSession({
      ...tokens,
      userId: session.userId,
      email: session.email,
      channelSlug: session.channelSlug,
      channelName: session.channelName,
    });
    return true;
  } finally {
    // Removed only after the new tokens are saved.
    if (!running) flights.delete(used);
  }
}

export async function withRefresh(
  fetcher: () => Promise<Response>
): Promise<Response> {
  const { refreshToken } = await getSession();
  const response = await fetcher();

  if (response.status !== 401) {
    return response;
  }

  const refreshed = await refreshOnce(refreshToken);

  if (!refreshed) {
    return new Response(
      JSON.stringify({
        statusCode: 401,
        error: "UNAUTHORIZED",
        message: "Session expired",
      }),
      { status: 401, headers: { "Content-Type": "application/json" } }
    );
  }

  return fetcher();
}
