import { clientAddressHeaders } from "@/lib/api/client-address";
import { upstream } from "@/lib/api/upstream";
import { withRefresh } from "@/lib/auth/refresh";
import { destroySession, getSession } from "@/lib/auth/session";

export async function POST(request: Request) {
  // Call upstream to revoke refresh tokens; ignore the result —
  // logout is idempotent locally regardless of upstream response.
  await withRefresh(request, async () => {
    const session = await getSession();
    const { response } = await upstream.POST("/auth/logout", {
      headers: {
        ...clientAddressHeaders(request),
        Authorization: `Bearer ${session.accessToken}`,
      },
    });
    return response;
  }).catch(() => {
    // Swallow network errors; session destruction below is unconditional.
  });

  await destroySession();

  return new Response(null, { status: 204 });
}
