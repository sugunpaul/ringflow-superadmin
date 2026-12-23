import "server-only";

import { invalidId, notFound } from "@/lib/api/errors";
import { connectDb } from "@/lib/db/connection";
import { parseObjectId, type ObjectId } from "@/lib/db/ids";
import { Organization, User } from "@/lib/db/models";
import { addDays, resolveRange, ymdInTz, zonedDayStart, type DateRange } from "@/lib/dates";
import { getPlatformSettings } from "@/lib/services/settings";
import { PAGE_SIZE } from "@/lib/constants";

export interface Page<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
}

export const skipFor = (page: number, pageSize = PAGE_SIZE) => (page - 1) * pageSize;

/** Validates a route/query id: 400 when malformed (before any query runs). */
export function requireId(value: unknown, label = "id"): ObjectId {
  const id = parseObjectId(value);
  if (!id) throw invalidId(label);
  return id;
}

/** The organization, or 404. */
export async function findOrganization(id: ObjectId) {
  await connectDb();
  const org = await Organization.findById(id).lean();
  if (!org) throw notFound("Client");
  return org;
}

export async function platformTimezone(): Promise<string> {
  return (await getPlatformSettings()).platform.timezone || "UTC";
}

/** Today and the current calendar month, in the platform's timezone. */
export async function calendar(now = new Date()) {
  const tz = await platformTimezone();
  const today = ymdInTz(now, tz);
  const monthStart = `${today.slice(0, 8)}01`;
  const [y, m] = monthStart.split("-").map(Number) as [number, number];
  const nextMonthStart = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  return { tz, today, monthStart, monthEnd: addDays(nextMonthStart, -1), monthStartAt: zonedDayStart(monthStart, tz), nextMonthAt: zonedDayStart(nextMonthStart, tz) };
}

/** Date range from ?range=&from=&to= in the platform timezone (adds 90-day and 12-month presets). */
export async function rangeFrom(params: { range?: string; from?: string; to?: string }, fallback: "30d" | "12m" = "30d"): Promise<DateRange & { tz: string }> {
  const tz = await platformTimezone();
  if (params.range === "90d" || params.range === "12m" || (!params.range && fallback === "12m" && !params.from)) {
    const today = ymdInTz(new Date(), tz);
    const key = params.range === "90d" ? "90d" : "12m";
    const fromYmd = key === "90d" ? addDays(today, -89) : shiftMonths(`${today.slice(0, 8)}01`, -11);
    return {
      key: "custom",
      label: key === "90d" ? "Last 90 days" : "Last 12 months",
      fromYmd,
      toYmd: today,
      from: zonedDayStart(fromYmd, tz),
      to: zonedDayStart(addDays(today, 1), tz),
      tz,
    };
  }
  return { ...resolveRange(params, tz, fallback === "12m" ? "30d" : fallback), tz };
}

/** Names and emails for user ids already obtained from documents (owners, authors, assignees). */
export async function userDirectory(ids: (ObjectId | null | undefined)[]): Promise<Map<string, { fullName: string; email: string }>> {
  const unique = [...new Map(ids.filter((i): i is ObjectId => Boolean(i)).map((i) => [i.toHexString(), i])).values()];
  if (!unique.length) return new Map();
  await connectDb();
  const users = await User.find({ _id: { $in: unique } }, { fullName: 1, email: 1 }).lean();
  return new Map(users.map((u) => [u._id.toHexString(), { fullName: u.fullName, email: u.email }]));
}

/** Super Admin accounts, for owner/assignee pickers. */
export async function listSuperAdmins(): Promise<{ id: string; fullName: string; email: string }[]> {
  await connectDb();
  const users = await User.find({ platformRole: "super_admin", platformStatus: { $ne: "disabled" } }, { fullName: 1, email: 1 }).sort({ fullName: 1 }).lean();
  return users.map((u) => ({ id: u._id.toHexString(), fullName: u.fullName, email: u.email }));
}

/** Organization id/name pairs for filter dropdowns. */
export async function organizationOptions(): Promise<{ id: string; name: string; isSample: boolean }[]> {
  await connectDb();
  const orgs = await Organization.find({}, { name: 1, isSample: 1 }).sort({ name: 1 }).limit(1000).lean();
  return orgs.map((o) => ({ id: o._id.toHexString(), name: o.name, isSample: Boolean(o.isSample) }));
}

export function shiftMonths(ymd: string, months: number): string {
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}
