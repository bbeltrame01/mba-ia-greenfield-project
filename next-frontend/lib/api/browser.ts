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
