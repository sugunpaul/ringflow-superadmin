/**
 * Errors thrown by services and middleware. The API wrapper maps them to HTTP
 * responses; `message` is always safe to show to the user.
 */
export class HttpError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 410 | 413 | 415 | 422 | 429 | 500 | 503,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export const badRequest = (message: string, details?: Record<string, unknown>) => new HttpError(400, "bad_request", message, details);
export const invalidId = (label = "id") => new HttpError(400, "invalid_id", `That ${label} isn't valid.`);
export const unauthenticated = () => new HttpError(401, "unauthenticated", "Sign in to continue.");
export const forbidden = (message = "You don't have permission to do that.") => new HttpError(403, "forbidden", message);
export const notFound = (what = "Record") => new HttpError(404, "not_found", `${what} not found.`);
export const conflict = (message: string) => new HttpError(409, "conflict", message);
export const unprocessable = (message: string, details?: Record<string, unknown>) => new HttpError(422, "unprocessable", message, details);
export const tooManyRequests = (retryAfterSeconds: number) =>
  new HttpError(429, "rate_limited", "Too many attempts. Please wait a few minutes and try again.", { retryAfterSeconds });
