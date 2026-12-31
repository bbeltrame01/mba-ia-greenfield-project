import "server-only";
import { headers } from "next/headers";

import { env } from "@/lib/env";

/**
 * Anonymous read for Server Components. Returns null when the API says the
 * resource is not there for the public; any other failure throws.
 */
export async function getPublic<T>(path: string): Promise<T | null> {
  const forwardedFor = (await headers()).get("x-forwarded-for");
  const response = await fetch(`${env.API_URL}${path}`, {
    cache: "no-store",
    headers: forwardedFor ? { "X-Forwarded-For": forwardedFor } : {},
  });
  if (response.status === 403 || response.status === 404) return null;
  if (!response.ok) throw new Error(`API answered ${response.status}`);
  return (await response.json()) as T;
}
