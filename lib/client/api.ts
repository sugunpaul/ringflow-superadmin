/**
 * Browser-side calls to this app's own API (/api/super-admin/*). The session
 * travels in the HttpOnly cookie; nothing here can read it. JSON bodies and the
 * same-origin request satisfy the server's CSRF checks.
 */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fieldErrors: Record<string, string> = {},
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export async function apiRequest<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = init.method ?? (init.body === undefined ? "GET" : "POST");
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: method === "GET" ? { Accept: "application/json" } : { Accept: "application/json", "Content-Type": "application/json" },
      body: method === "GET" ? undefined : JSON.stringify(init.body ?? {}),
      cache: "no-store",
    });
  } catch {
    throw new ApiRequestError(0, "network", "We couldn't reach the server. Check your connection and try again.");
  }
  const json = (await res.json().catch(() => null)) as { success?: boolean; data?: T; error?: { code: string; message: string; details?: Record<string, unknown> } } | null;
  if (res.ok && json?.success) return json.data as T;
  // An expired session sends the user to sign in. Auth endpoints (wrong password, etc.) report their 401 in place.
  if (res.status === 401 && typeof window !== "undefined" && !path.startsWith("/api/super-admin/auth/")) {
    // Full navigation: the expired session's cached pages must not be reused.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/super-admin/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
  }
  const details = json?.error?.details ?? {};
  throw new ApiRequestError(
    res.status,
    json?.error?.code ?? "error",
    json?.error?.message ?? "Something went wrong. Please try again.",
    (details.fieldErrors as Record<string, string> | undefined) ?? {},
    details,
  );
}
