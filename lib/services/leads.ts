import "server-only";

import { notFound, unprocessable } from "@/lib/api/errors";
import { connectDb } from "@/lib/db/connection";
import { serialize, toObjectId, type ObjectId } from "@/lib/db/ids";
import { Lead, User } from "@/lib/db/models";
import { addDays, zonedDayStart } from "@/lib/dates";
import { recordAudit, type Actor } from "@/lib/services/audit";
import { calendar, skipFor, userDirectory, type Page } from "@/lib/services/common";
import { escapeRegex } from "@/lib/validation/common";
import type { CreateLeadInput, ListLeadsQuery, UpdateLeadInput } from "@/lib/validation/leads";
import { PAGE_SIZE } from "@/lib/constants";

export interface LeadRow {
  id: string;
  source: string;
  status: string;
  businessName: string | null;
  contactPerson: string;
  email: string;
  phone: string | null;
  industry: string | null;
  preferredContactMethod: string | null;
  requirements: string | null;
  notes: string | null;
  assignedTo: string | null;
  assignedToName: string | null;
  followUpDate: string | null;
  statusHistory: { status: string; at: string; by?: string | null }[];
  isSample: boolean;
  createdAt: string;
  updatedAt: string;
}

/** An owner must be an active Super Admin (ids from the request are checked, never trusted). */
async function assertOwner(id: string | null | undefined): Promise<ObjectId | null> {
  if (!id) return null;
  const oid = toObjectId(id);
  const ok = await User.exists({ _id: oid, platformRole: "super_admin", platformStatus: { $ne: "disabled" } });
  if (!ok) throw unprocessable("Choose a Super Admin as the lead owner.");
  return oid;
}

export async function listLeads(q: ListLeadsQuery, me: ObjectId): Promise<Page<LeadRow> & { counts: Record<string, number> }> {
  await connectDb();
  const cal = await calendar();
  const filter: Record<string, unknown> = {};
  if (q.q) {
    const rx = { $regex: escapeRegex(q.q), $options: "i" };
    filter.$or = [{ businessName: rx }, { contactPerson: rx }, { email: rx }, { phone: rx }];
  }
  if (q.status) filter.status = q.status;
  if (q.source) filter.source = q.source;
  if (q.assigned === "unassigned") filter.assignedTo = null;
  else if (q.assigned === "me") filter.assignedTo = me;
  else if (q.assigned) filter.assignedTo = toObjectId(q.assigned);
  if (q.followUp === "overdue") filter.followUpDate = { $lt: cal.today, $type: "string" };
  if (q.followUp === "today") filter.followUpDate = cal.today;
  if (q.followUp === "upcoming") filter.followUpDate = { $gt: cal.today, $lte: addDays(cal.today, 14) };
  if (q.followUp) filter.status = filter.status ?? { $nin: ["converted", "lost"] };
  if (q.from || q.to) filter.createdAt = { ...(q.from ? { $gte: zonedDayStart(q.from, cal.tz) } : {}), ...(q.to ? { $lt: zonedDayStart(addDays(q.to, 1), cal.tz) } : {}) };

  const [docs, total, counts] = await Promise.all([
    Lead.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skipFor(q.page)).limit(PAGE_SIZE).lean(),
    Lead.countDocuments(filter),
    Lead.aggregate<{ _id: string; n: number }>([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
  ]);
  const users = await userDirectory(docs.map((d) => d.assignedTo));
  return {
    rows: docs.map((d) => toRow(d, users)),
    total,
    page: q.page,
    pageSize: PAGE_SIZE,
    counts: Object.fromEntries(counts.map((c) => [c._id, c.n])),
  };
}

function toRow(d: Record<string, unknown> & { assignedTo?: ObjectId | null }, users: Map<string, { fullName: string }>): LeadRow {
  const row = serialize<LeadRow>(d);
  return {
    ...row,
    assignedTo: row.assignedTo ?? null,
    assignedToName: d.assignedTo ? (users.get(d.assignedTo.toHexString())?.fullName ?? "Former admin") : null,
    followUpDate: row.followUpDate ?? null,
    isSample: Boolean(d.isSample),
    statusHistory: (row.statusHistory ?? []) as LeadRow["statusHistory"],
  };
}

export async function getLead(id: ObjectId): Promise<LeadRow> {
  await connectDb();
  const doc = await Lead.findById(id).lean();
  if (!doc) throw notFound("Lead");
  const users = await userDirectory([doc.assignedTo, ...(doc.statusHistory ?? []).map((h) => (h as { by?: ObjectId }).by)]);
  const row = toRow(doc, users);
  row.statusHistory = row.statusHistory.map((h) => ({ ...h, by: h.by ? (users.get(h.by)?.fullName ?? "Super Admin") : null }));
  return row;
}

export async function createLead(actor: Actor, input: CreateLeadInput): Promise<{ id: string }> {
  await connectDb();
  const assignedTo = await assertOwner(input.assignedTo);
  const now = new Date();
  const lead = await Lead.create({
    source: "manual",
    status: input.status,
    businessName: input.businessName,
    contactPerson: input.contactPerson,
    email: input.email,
    phone: input.phone,
    industry: input.industry,
    locations: null,
    dailyCalls: null,
    preferredContactMethod: input.preferredContactMethod,
    requirements: input.requirements,
    notes: input.notes,
    statusHistory: [{ status: input.status, at: now, by: actor.userId }],
    assignedTo,
    followUpDate: input.followUpDate,
    createdBy: actor.userId,
  });
  await recordAudit(actor, { action: "lead.created", entityType: "leads", entityId: lead._id, summary: `Lead created: ${input.businessName ?? input.contactPerson}` });
  return { id: lead._id.toHexString() };
}

export async function updateLead(actor: Actor, id: ObjectId, input: UpdateLeadInput): Promise<LeadRow> {
  await connectDb();
  const current = await Lead.findById(id).lean();
  if (!current) throw notFound("Lead");
  const set: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) if (v !== undefined && k !== "assignedTo") set[k] = v;
  if (input.assignedTo !== undefined) set.assignedTo = await assertOwner(input.assignedTo);

  const changed = Object.keys(set).filter((k) => JSON.stringify((current as Record<string, unknown>)[k] ?? null) !== JSON.stringify(set[k] ?? null));
  if (!changed.length) return getLead(id);
  const update: Record<string, unknown> = { $set: set };
  if (changed.includes("status")) update.$push = { statusHistory: { status: set.status, at: new Date(), by: actor.userId } };
  await Lead.updateOne({ _id: id }, update);

  const parts = changed.map((k) => (k === "status" ? `status ${current.status} → ${String(set.status)}` : k === "assignedTo" ? "owner" : k));
  await recordAudit(actor, {
    action: changed.includes("status") ? "lead.status_changed" : "lead.updated",
    entityType: "leads",
    entityId: id,
    summary: `Lead updated (${parts.join(", ")}): ${current.businessName ?? current.contactPerson}`,
    details: { changed, ...(changed.includes("status") ? { from: current.status, to: set.status } : {}) },
  });
  return getLead(id);
}
