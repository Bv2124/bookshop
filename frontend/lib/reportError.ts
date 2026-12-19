import { track } from "./analytics";

/** Report a render error caught by an error boundary (message and digest, truncated). */
export function reportClientError(error: Error & { digest?: string }): void {
  track("client_error", {
    message: (error?.message ?? "Unknown error").slice(0, 200),
    digest: (error?.digest ?? "").slice(0, 64),
  });
}
