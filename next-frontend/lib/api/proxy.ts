import "server-only";

import { clientAddressHeaders } from "@/lib/api/client-address";
import { withRefresh } from "@/lib/auth/refresh";
import { getSession } from "@/lib/auth/session";
import { env } from "@/lib/env";

/** `optional`: the answer depends on who asks, but anyone may ask. */
type Auth = "required" | "optional" | "none";

function error(statusCode: number, code: string, message: string) {
  return Response.json({ statusCode, error: code, message }, { status: statusCode });
}

/**
 * Sends a browser request on to the API with the session of the person, and
 * hands the answer back. Tokens never reach the browser.
 */
export async function proxyToApi(
  request: Request,
  path: string,
  auth: Auth = "required"
): Promise<Response> {
  const loggedIn = auth !== "none" && (await getSession()).isLoggedIn;
  if (auth === "required" && !loggedIn) {
    return error(401, "UNAUTHORIZED", "Sign in to continue");
  }

  const hasBody = !["GET", "HEAD", "DELETE"].includes(request.method);
  const body = hasBody ? await request.text() : "";

  const call = async () => {
    const headers: Record<string, string> = clientAddressHeaders(request);
    if (body) headers["Content-Type"] = "application/json";
    if (loggedIn) {
      headers.Authorization = `Bearer ${(await getSession()).accessToken}`;
    }
    return fetch(`${env.API_URL}${path}`, {
      method: request.method,
      headers,
      body: body || undefined,
      cache: "no-store",
      // Redirects to storage are for the browser to follow.
      redirect: "manual",
    });
  };

  try {
    const response = loggedIn ? await withRefresh(request, call) : await call();
    const headers = new Headers({ "Cache-Control": "no-store" });
    for (const name of ["content-type", "location"]) {
      const value = response.headers.get(name);
      if (value) headers.set(name, value);
    }
    const empty = response.status === 204 || response.status === 302;
    return new Response(empty ? null : await response.text(), {
      status: response.status,
      headers,
    });
  } catch {
    return error(502, "API_UNAVAILABLE", "The service is unavailable, try again");
  }
}

/** Ids from the URL go into the API path: only the characters an id can have. */
export async function proxyVideo(
  request: Request,
  params: Promise<{ publicId: string }>,
  suffix = "",
  auth: Auth = "required"
): Promise<Response> {
  const { publicId } = await params;
  if (!/^[A-Za-z0-9_-]{1,20}$/.test(publicId)) {
    return error(404, "VIDEO_NOT_FOUND", "Video not found");
  }
  return proxyToApi(request, `/videos/${publicId}${suffix}`, auth);
}

export async function proxyComment(
  request: Request,
  params: Promise<{ commentId: string }>,
  suffix = "",
  auth: Auth = "required"
): Promise<Response> {
  const { commentId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(commentId)) {
    return error(404, "COMMENT_NOT_FOUND", "Comment not found");
  }
  return proxyToApi(request, `/comments/${commentId}${suffix}`, auth);
}

export async function proxyChannel(
  request: Request,
  params: Promise<{ nickname: string }>,
  suffix: string,
  auth: Auth = "required"
): Promise<Response> {
  const { nickname } = await params;
  if (!/^[a-z0-9_-]{1,50}$/.test(nickname)) {
    return error(404, "CHANNEL_NOT_FOUND", "Channel not found");
  }
  return proxyToApi(request, `/channels/${nickname}${suffix}`, auth);
}
