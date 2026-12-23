import "server-only";

import type { PipelineStage } from "mongoose";
import { notFound, unprocessable } from "@/lib/api/errors";
import { connectDb, withTransaction } from "@/lib/db/connection";
import { serialize, toObjectId, type ObjectId } from "@/lib/db/ids";
import { AuditLog, Notification, SupportInternalNote, SupportReply, SupportTicket, User } from "@/lib/db/models";
import { recordAudit, type Actor } from "@/lib/services/audit";
import { findOrganization, skipFor, userDirectory, type Page } from "@/lib/services/common";
import { escapeRegex } from "@/lib/validation/common";
import type { ListTicketsQuery } from "@/lib/validation/misc";
import { PAGE_SIZE } from "@/lib/constants";

export interface TicketRow {
  id: string;
  number: number;
  subject: string;
  category: string;
  priority: string;
  status: string;
  organizationId: string;
  organizationName: string;
  assignedTo: string | null;
  assignedToName: string | null;
  lastReplyAt: string | null;
  createdAt: string;
  updatedAt: string;
  isSample: boolean;
}

const PRIORITY_WEIGHT = { $indexOfArray: [["urgent", "high", "normal", "low"], "$priority"] };

export async function listTickets(q: ListTicketsQuery, me: ObjectId): Promise<Page<TicketRow> & { counts: Record<string, number> }> {
  await connectDb();
  const match: Record<string, unknown> = {};
  if (q.status === "pending") match.status = { $in: ["open", "in_progress"] };
  else if (q.status) match.status = q.status;
  if (q.priority) match.priority = q.priority;
  if (q.org) match.organizationId = toObjectId(q.org);
  if (q.assigned === "unassigned") match.assignedTo = null;
  else if (q.assigned === "me") match.assignedTo = me;
  else if (q.assigned) match.assignedTo = toObjectId(q.assigned);
  if (q.q) {
    const n = Number(q.q.replace(/^#/, ""));
    match.$or = [{ subject: { $regex: escapeRegex(q.q), $options: "i" } }, ...(Number.isInteger(n) && n > 0 ? [{ number: n }] : [])];
  }
  const [result] = await SupportTicket.aggregate<{ rows: Record<string, unknown>[]; total: { n: number }[] }>([
    { $match: match },
    {
      $facet: {
        rows: [
          { $addFields: { weight: PRIORITY_WEIGHT, closed: { $in: ["$status", ["resolved", "closed"]] } } },
          { $sort: { closed: 1, weight: 1, updatedAt: -1, _id: -1 } },
          { $skip: skipFor(q.page) },
          { $limit: PAGE_SIZE },
          { $lookup: { from: "organizations", localField: "organizationId", foreignField: "_id", as: "org", pipeline: [{ $project: { name: 1, isSample: 1 } }] } },
        ] as PipelineStage.FacetPipelineStage[],
        total: [{ $count: "n" }],
      },
    },
  ]);
  const counts = await SupportTicket.aggregate<{ _id: string; n: number }>([{ $group: { _id: "$status", n: { $sum: 1 } } }]);
  const rows = result?.rows ?? [];
  const users = await userDirectory(rows.map((r) => r.assignedTo as ObjectId | null));
  return {
    rows: rows.map((r) => {
      const org = (r.org as { name: string; isSample?: boolean }[])[0];
      const assigned = r.assignedTo as ObjectId | null;
      return {
        id: String(r._id),
        number: r.number as number,
        subject: r.subject as string,
        category: r.category as string,
        priority: r.priority as string,
        status: r.status as string,
        organizationId: String(r.organizationId),
        organizationName: org?.name ?? "Deleted organization",
        assignedTo: assigned ? assigned.toHexString() : null,
        assignedToName: assigned ? (users.get(assigned.toHexString())?.fullName ?? "Former admin") : null,
        lastReplyAt: (r.lastReplyAt as Date | null)?.toISOString() ?? null,
        createdAt: (r.createdAt as Date).toISOString(),
        updatedAt: (r.updatedAt as Date).toISOString(),
        isSample: Boolean(r.isSample || org?.isSample),
      };
    }),
    total: result?.total[0]?.n ?? 0,
    page: q.page,
    pageSize: PAGE_SIZE,
    counts: Object.fromEntries(counts.map((c) => [c._id, c.n])),
  };
}

export async function getTicket(id: ObjectId) {
  await connectDb();
  const ticket = await SupportTicket.findById(id).lean();
  if (!ticket) throw notFound("Ticket");
  const [org, replies, notes, history] = await Promise.all([
    findOrganization(ticket.organizationId),
    SupportReply.find({ ticketId: id, organizationId: ticket.organizationId }).sort({ createdAt: 1 }).lean(),
    SupportInternalNote.find({ ticketId: id }).sort({ createdAt: 1 }).lean(),
    AuditLog.find({ organizationId: ticket.organizationId, entityType: { $in: ["support_tickets", "support_replies"] }, $or: [{ entityId: id }, { "details.ticketId": id }] }).sort({ createdAt: -1 }).limit(50).lean(),
  ]);
  const users = await userDirectory([ticket.createdBy, ticket.assignedTo, ...history.map((h) => h.actorId)]);
  return {
    ticket: {
      ...serialize<Record<string, unknown>>(ticket),
      organizationName: org.name,
      organizationStatus: org.status ?? "active",
      isSample: Boolean(ticket.isSample || org.isSample),
      createdByName: ticket.createdBy ? (users.get(ticket.createdBy.toHexString())?.fullName ?? "Client user") : "Client user",
      createdByEmail: ticket.createdBy ? (users.get(ticket.createdBy.toHexString())?.email ?? null) : null,
    },
    replies: replies.map((r) => serialize<Record<string, unknown>>(r)),
    notes: notes.map((n) => serialize<Record<string, unknown>>(n)),
    history: history.map((h) => ({ ...serialize<Record<string, unknown>>(h), actorName: h.actorId ? (users.get(h.actorId.toHexString())?.fullName ?? "Unknown user") : "System" })),
  };
}

export async function updateTicket(actor: Actor, id: ObjectId, input: { status?: string; priority?: string; assignedTo?: string | null }) {
  await connectDb();
  const ticket = await SupportTicket.findById(id).lean();
  if (!ticket) throw notFound("Ticket");
  const set: Record<string, unknown> = {};
  if (input.status !== undefined && input.status !== ticket.status) set.status = input.status;
  if (input.priority !== undefined && input.priority !== ticket.priority) set.priority = input.priority;
  if (input.assignedTo !== undefined) {
    const next = input.assignedTo ? toObjectId(input.assignedTo) : null;
    if (next && !(await User.exists({ _id: next, platformRole: "super_admin", platformStatus: { $ne: "disabled" } }))) throw unprocessable("Tickets can only be assigned to a Super Admin.");
    if (String(next) !== String(ticket.assignedTo ?? null)) set.assignedTo = next;
  }
  if (!Object.keys(set).length) return { changed: [] as string[] };
  await SupportTicket.updateOne({ _id: id }, { $set: set });
  const parts = Object.keys(set).map((k) => (k === "assignedTo" ? (set.assignedTo ? "assigned" : "unassigned") : `${k} ${String((ticket as Record<string, unknown>)[k])} → ${String(set[k])}`));
  await recordAudit(actor, { action: "support_ticket.updated", entityType: "support_tickets", entityId: id, organizationId: ticket.organizationId, summary: `Ticket #${ticket.number} ${parts.join(", ")}`, details: { changed: Object.keys(set), ticketId: id } });
  return { changed: Object.keys(set) };
}

/**
 * Replies to the client: a support_replies document (visible in the client's
 * workspace), the ticket's status/last reply, an in-app notification for the
 * person who opened the ticket, and the audit entry, in one transaction.
 */
export async function replyToTicket(actor: Actor, id: ObjectId, input: { body: string; setStatus?: string; notifyClient: boolean }) {
  await connectDb();
  return withTransaction(async (session) => {
    const ticket = await SupportTicket.findById(id).session(session).lean();
    if (!ticket) throw notFound("Ticket");
    const now = new Date();
    const [reply] = await SupportReply.create(
      [{ organizationId: ticket.organizationId, ticketId: id, authorId: actor.userId, authorType: "support", authorName: "RingFlow Support", body: input.body, isSample: false }],
      { session },
    );
    const status = input.setStatus ?? (ticket.status === "open" ? "awaiting_customer" : ticket.status);
    await SupportTicket.updateOne({ _id: id }, { $set: { lastReplyAt: now, status } }, { session: session ?? undefined });
    if (input.notifyClient && ticket.createdBy) {
      await Notification.create(
        [{ organizationId: ticket.organizationId, userId: ticket.createdBy, category: "support", title: `RingFlow Support replied to #${ticket.number}`, body: input.body.slice(0, 200), link: `/app/support/${id.toHexString()}`, readAt: null, sentBy: actor.userId }],
        { session },
      );
    }
    await recordAudit(
      actor,
      { action: "support_ticket.replied", entityType: "support_replies", entityId: reply!._id, organizationId: ticket.organizationId, summary: `Replied to ticket #${ticket.number}${status !== ticket.status ? ` (status → ${status})` : ""}`, details: { ticketId: id } },
      session,
    );
    return { replyId: reply!._id.toHexString(), status };
  });
}

/** Internal note: Super Admins only, never shown to the client. */
export async function addInternalNote(actor: Actor, id: ObjectId, body: string) {
  await connectDb();
  const ticket = await SupportTicket.findById(id, { organizationId: 1, number: 1 }).lean();
  if (!ticket) throw notFound("Ticket");
  const note = await SupportInternalNote.create({ organizationId: ticket.organizationId, ticketId: id, authorId: actor.userId, authorName: actor.fullName, body });
  await recordAudit(actor, { action: "support_ticket.note_added", entityType: "support_tickets", entityId: id, summary: `Internal note added to ticket #${ticket.number}`, details: { ticketId: id } });
  return { noteId: note._id.toHexString() };
}
