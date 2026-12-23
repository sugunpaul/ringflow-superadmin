import "server-only";

/**
 * Server-only configuration. Importing this file from a Client Component fails
 * the build (`server-only`), which keeps secrets out of browser bundles.
 *
 * Values are read on access (getters), not at module load, so scripts and
 * tests can set process.env before first use.
 */
function optional(name: string): string | undefined {
  const value = process.env[name];
  return value === undefined || value.trim() === "" ? undefined : value.trim();
}

function int(name: string, fallback: number, min: number, max: number): number {
  const raw = optional(name);
  const n = raw === undefined ? fallback : Number(raw);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : fallback;
}

export const serverEnv = {
  get nodeEnv() {
    return process.env.NODE_ENV ?? "development";
  },
  get isProduction() {
    return process.env.NODE_ENV === "production";
  },
  get isTest() {
    return process.env.NODE_ENV === "test";
  },

  /** MongoDB Atlas (mongodb+srv://...) or local URI. Same variable as Phase 1. */
  get mongodbUri() {
    return optional("MONGODB_URI");
  },
  /** Database name, shared with Phase 1. */
  get mongodbDb() {
    return optional("MONGODB_DB") ?? "ringflow";
  },
  get mongodbMaxPool() {
    return int("MONGODB_MAX_POOL_SIZE", 10, 1, 200);
  },

  /** This app's public origin. Used for email links and the CSRF origin check. */
  get appUrl() {
    return (optional("APP_URL") ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3002").replace(/\/+$/, "");
  },
  /** Phase 1 client workspace (ringflow-admin): Client Admin invitation links point here. */
  get workspaceUrl() {
    return (optional("WORKSPACE_URL") ?? "http://localhost:3001").replace(/\/+$/, "");
  },

  /** SMTP URL (EMAIL_SERVER; SMTP_URL accepted for parity with Phase 1). */
  get emailServer() {
    return optional("EMAIL_SERVER") ?? optional("SMTP_URL");
  },
  get emailFrom() {
    return optional("EMAIL_FROM") ?? optional("MAIL_FROM");
  },

  /** Number of trusted reverse proxies in front of the app (for client IPs in rate limits). */
  get trustProxy() {
    return int("TRUST_PROXY", 0, 0, 10);
  },
} as const;
