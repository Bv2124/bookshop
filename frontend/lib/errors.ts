import { ApiError } from "./api";

/**
 * Customer-safe error text. Network failures (status 0) already carry a
 * friendly message; everything else gets the supplied fallback so raw API
 * strings like "Request failed (500)" never reach the screen.
 */
export function friendlyError(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.status === 0) return err.message;
  return fallback;
}

/** Like friendlyError, but passes through the server's own message for 4xx
 *  responses, which are written for users (e.g. "Incorrect code. 3 attempt(s) left."). */
export function serverMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError && (err.status === 0 || (err.status >= 400 && err.status < 500))) {
    return err.message;
  }
  return fallback;
}
