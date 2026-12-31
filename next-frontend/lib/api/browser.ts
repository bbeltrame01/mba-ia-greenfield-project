import type { ApiErrorEnvelope } from "@/lib/api/contracts";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

/** Call to our own `/api/**`. A session that ended sends the person to sign in. */
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown
): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 401) {
    const next = window.location.pathname + window.location.search;
    // A full load, so that the layout reads the ended session again.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/login?next=${encodeURIComponent(next)}`);
  }
  if (!response.ok) {
    const envelope = (await response.json().catch(() => null)) as ApiErrorEnvelope | null;
    const message: unknown = envelope?.message;
    throw new ApiError(
      response.status,
      Array.isArray(message) ? message.join(". ") : String(message ?? "Something went wrong")
    );
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

/**
 * A read that anyone may make: an ended session is not a reason to leave the
 * page. The refused call drops the session, so the next one is anonymous.
 */
export async function read<T>(path: string): Promise<T> {
  let response = await fetch(path);
  if (response.status === 401) response = await fetch(path);
  if (!response.ok) throw new ApiError(response.status, "Could not load this");
  return (await response.json()) as T;
}
