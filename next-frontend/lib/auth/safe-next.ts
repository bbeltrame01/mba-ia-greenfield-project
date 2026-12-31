/** Where to go after signing in: only paths of this site. */
export function safeNext(value: string | null): string {
  if (!value || !value.startsWith("/") || /^\/[\/\\]/.test(value)) return "/";
  return value;
}
