import "server-only";

/**
 * Server-only environment variables. Importing this file from a Client
 * Component fails the build (via the `server-only` package), which keeps
 * secrets out of browser bundles.
 */
function optional(name: string): string | undefined {
  const value = process.env[name];
  return value === undefined || value === "" ? undefined : value;
}

export const serverEnv = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  /** Internal URL for server-to-server calls (falls back to the public API URL). */
  internalApiUrl:
    optional("INTERNAL_API_URL") ??
    process.env.NEXT_PUBLIC_API_URL ??
    "http://localhost:4000/api/v1",
} as const;
