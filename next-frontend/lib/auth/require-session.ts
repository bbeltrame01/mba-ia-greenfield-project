import "server-only";
import { redirect } from "next/navigation";

import { getSession } from "./session";

/** For pages of the signed-in person; comes back here after signing in. */
export async function requireSession(path: string) {
  const session = await getSession();
  if (!session.isLoggedIn) redirect(`/login?next=${encodeURIComponent(path)}`);
  return session;
}
