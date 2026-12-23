/**
 * Date ranges and formatting in the organization's timezone. Metrics are
 * computed for the business's local days, not the server's or the browser's.
 */

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** Offset of `tz` from UTC at `instant`, in milliseconds. */
function tzOffset(instant: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The instant local midnight starts on `ymd` in `tz`. */
export function zonedDayStart(ymd: string, tz: string): Date {
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  const guess = Date.UTC(y, m - 1, d);
  let result = guess - tzOffset(new Date(guess), tz);
  // Re-check once in case the offset changes across that night (DST).
  result = guess - tzOffset(new Date(result), tz);
  return new Date(result);
}

/** "YYYY-MM-DD" for `instant` in `tz`. */
export function ymdInTz(instant: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant);
}

export function addDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function isYmd(value: unknown): value is string {
  return typeof value === "string" && YMD.test(value) && !Number.isNaN(Date.parse(value));
}

export const RANGE_OPTIONS = [
  { key: "today", label: "Today" },
  { key: "7d", label: "Last 7 days" },
  { key: "30d", label: "Last 30 days" },
  { key: "month", label: "This month" },
  { key: "custom", label: "Custom range" },
] as const;

export type RangeKey = (typeof RANGE_OPTIONS)[number]["key"];

export interface DateRange {
  key: RangeKey;
  label: string;
  /** Inclusive local start day and end day. */
  fromYmd: string;
  toYmd: string;
  /** Instants for queries: [from, to). */
  from: Date;
  to: Date;
}

const MAX_RANGE_DAYS = 366;

/** Reads ?range=&from=&to= (validated) and returns the range in the organization's timezone. */
export function resolveRange(
  params: { range?: string | string[]; from?: string | string[]; to?: string | string[] },
  tz: string,
  fallback: RangeKey = "30d",
): DateRange {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const today = ymdInTz(new Date(), tz);
  let key = (RANGE_OPTIONS.find((o) => o.key === one(params.range))?.key ?? fallback) as RangeKey;

  let fromYmd: string;
  let toYmd = today;
  switch (key) {
    case "today":
      fromYmd = today;
      break;
    case "7d":
      fromYmd = addDays(today, -6);
      break;
    case "month":
      fromYmd = `${today.slice(0, 8)}01`;
      break;
    case "custom": {
      const f = one(params.from);
      const t = one(params.to);
      if (isYmd(f) && isYmd(t) && f <= t) {
        fromYmd = f;
        toYmd = t;
        if (addDays(fromYmd, MAX_RANGE_DAYS) < toYmd) fromYmd = addDays(toYmd, -MAX_RANGE_DAYS);
      } else {
        key = "30d";
        fromYmd = addDays(today, -29);
      }
      break;
    }
    default:
      fromYmd = addDays(today, -29);
  }

  const label =
    key === "custom" ? `${formatDay(fromYmd)} – ${formatDay(toYmd)}` : RANGE_OPTIONS.find((o) => o.key === key)!.label;
  return { key, label, fromYmd, toYmd, from: zonedDayStart(fromYmd, tz), to: zonedDayStart(addDays(toYmd, 1), tz) };
}

/** "2026-12-22" → "22 Dec 2026". */
export function formatDay(ymd: string, opts: { year?: boolean } = { year: true }): string {
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    ...(opts.year ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatDateTime(iso: string | null | undefined, tz: string): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: tz,
  }).format(new Date(iso));
}

export function formatDate(iso: string | null | undefined, tz: string): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: tz }).format(new Date(iso));
}

export function formatTime(iso: string | null | undefined, tz: string): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: tz }).format(new Date(iso));
}

export function formatRelative(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return "Never";
  const diff = (now.getTime() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return "Just now";
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} d ago`;
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}
