/** Text of a caught value, for structured logs. */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
