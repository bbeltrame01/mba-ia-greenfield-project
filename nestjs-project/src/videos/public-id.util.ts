import { randomBytes } from 'node:crypto';

const PUBLIC_ID_BYTES = 8;
const PUBLIC_ID_PATTERN = /^[\w-]{11}$/;

/** 64 random bits as 11 URL-safe characters. */
export function generatePublicId(): string {
  return randomBytes(PUBLIC_ID_BYTES).toString('base64url');
}

/** Whether the text could be an id made by `generatePublicId`. */
export function isPublicId(value: string): boolean {
  return PUBLIC_ID_PATTERN.test(value);
}
