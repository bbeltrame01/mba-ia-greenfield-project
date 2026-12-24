/**
 * Headers that tell the API who is behind a request, so that its rate limit
 * counts each person and not the frontend server as a whole.
 *
 * Next.js fills `x-forwarded-for` with the connection address when the header is
 * absent, but keeps whatever a client sent. In production, the reverse proxy in
 * front of the frontend must append the real address (or overwrite the header).
 */
export function clientAddressHeaders(request: Request): Record<string, string> {
  const forwardedFor = request.headers.get("x-forwarded-for");
  return forwardedFor ? { "X-Forwarded-For": forwardedFor } : {};
}
