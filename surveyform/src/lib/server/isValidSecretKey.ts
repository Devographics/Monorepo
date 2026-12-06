import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Compares a request key to process.env.SECRET_KEY in constant time.
 * A missing key or an unset SECRET_KEY is never valid.
 */
export function isValidSecretKey(key: string | null): boolean {
  const expected = process.env.SECRET_KEY;
  if (!key || !expected) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(key), digest(expected));
}
