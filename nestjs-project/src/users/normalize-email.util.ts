/** Mail providers ignore case, so the same address must lead to one account. */
export function normalizeEmail(email: string): string {
  return email.toLowerCase();
}
