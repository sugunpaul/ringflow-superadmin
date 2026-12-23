import "server-only";

import { notFound, unprocessable } from "@/lib/api/errors";
import { connectDb } from "@/lib/db/connection";
import { ObjectId, toObjectId } from "@/lib/db/ids";
import { Invoice, Lead, Notification, Organization, OrganizationMember, Subscription, SupportTicket } from "@/lib/db/models";
import { addDays } from "@/lib/dates";
import { recordAudit, type Actor } from "@/lib/services/audit";
import { calendar, userDirectory } from "@/lib/services/common";
import type { BroadcastInput } from "@/lib/validation/misc";

export interface Alert {
  id: string;
  tone: "info" | "warning" | "critical";
  title: string;
  body: string;
  href: string;
  count: number;
}

/**
 * Live alerts for the top bar, computed from the database on each request
 * (new leads, urgent tickets, overdue invoices, trials ending, follow-ups due).
 */
export async function getAlerts(): Promise<Alert[]> {
  await connectDb();
  const cal = await calendar();
  const now = new Date();
  const dayAgo = new Date(now.getTime() - 86_400_000);
  const [newLeads, urgent, unassigned, overdue, trials, followUps, suspended] = await Promise.all([
    Lead.countDocuments({ status: "new", createdAt: { $gte: dayAgo } }),
    SupportTicket.countDocuments({ status: { $in: ["open", "in_progress"] }, priority: { $in: ["urgent", "high"] } }),
    SupportTicket.countDocuments({ status: "open", assignedTo: null }),
    Invoice.countDocuments({ status: "open", dueAt: { $lt: now } }),
    Subscription.countDocuments({ status: "trialing", trialEndsAt: { $lte: addDays(cal.today, 7) } }),
    Lead.countDocuments({ followUpDate: { $lte: cal.today, $type: "string" }, status: { $nin: ["converted", "lost"] } }),
    Organization.countDocuments({ status: "suspended" }),
  ]);
  const alerts: Alert[] = [];
  if (urgent) alerts.push({ id: "urgent-tickets", tone: "critical", title: `${urgent} high-priority ticket${urgent === 1 ? "" : "s"} open`, body: "Urgent and high-priority tickets waiting on the team.", href: "/super-admin/support?status=pending", count: urgent });
  if (overdue) alerts.push({ id: "overdue-invoices", tone: "critical", title: `${overdue} overdue invoice${overdue === 1 ? "" : "s"}`, body: "Open invoices past their due date.", href: "/super-admin/invoices?overdue=1", count: overdue });
  if (newLeads) alerts.push({ id: "new-leads", tone: "info", title: `${newLeads} new lead${newLeads === 1 ? "" : "s"} in the last 24 hours`, body: "Website demo requests and contact forms.", href: "/super-admin/leads?status=new", count: newLeads });
  if (followUps) alerts.push({ id: "lead-follow-ups", tone: "warning", title: `${followUps} lead follow-up${followUps === 1 ? "" : "s"} due`, body: "Follow-up dates today or earlier.", href: "/super-admin/leads?followUp=overdue", count: followUps });
  if (unassigned) alerts.push({ id: "unassigned-tickets", tone: "warning", title: `${unassigned} unassigned ticket${unassigned === 1 ? "" : "s"}`, body: "Open tickets without an owner.", href: "/super-admin/support?assigned=unassigned", count: unassigned });
  if (trials) alerts.push({ id: "trials-ending", tone: "warning", title: `${trials} trial${trials === 1 ? "" : "s"} ending within 7 days`, body: "Convert or extend these trials.", href: "/super-admin/subscriptions?status=trialing", count: trials });
  if (suspended) alerts.push({ id: "suspended-clients", tone: "info", title: `${suspended} suspended client${suspended === 1 ? "" : "s"}`, body: "Clients that can't access their workspace.", href: "/super-admin/clients?status=suspended", count: suspended });
  return alerts;
}

/** Sends an in-app notification to client users (shown in the client workspace bell). */
export async function broadcast(actor: Actor, input: BroadcastInput): Promise<{ broadcastId: string; recipients: number }> {
  await connectDb();
  const memberFilter: Record<string, unknown> = { status: "active" };
  let orgName: string | null = null;
  if (input.audience !== "all_admins") {
    const orgId = toObjectId(input.organizationId!);
    const org = await Organization.findById(orgId, { name: 1 }).lean();
    if (!org) throw notFound("Client");
    orgName = org.name;
    memberFilter.organizationId = orgId;
  }
  if (input.audience !== "org_members") memberFilter.role = "client_admin";
  const members = await OrganizationMember.find(memberFilter, { organizationId: 1, userId: 1 }).limit(5000).lean();
  if (!members.length) throw unprocessable("No active users match that audience.");

  const broadcastId = new ObjectId();
  const now = new Date();
  await Notification.insertMany(
    members.map((m) => ({ organizationId: m.organizationId, userId: m.userId, category: "announcement", title: input.title, body: input.body, link: input.link, readAt: null, broadcastId, sentBy: actor.userId, isSample: false, createdAt: now })),
    { ordered: false },
  );
  const audienceLabel = input.audience === "all_admins" ? "all Client Admins" : input.audience === "org_admins" ? `Client Admins of ${orgName}` : `all members of ${orgName}`;
  await recordAudit(actor, {
    action: "notification.broadcast",
    entityType: "notifications",
    entityId: broadcastId,
    organizationId: input.audience === "all_admins" ? null : toObjectId(input.organizationId!),
    summary: `Notification "${input.title}" sent to ${audienceLabel} (${members.length})`,
    details: { audience: input.audience, recipients: members.length },
  });
  return { broadcastId: broadcastId.toHexString(), recipients: members.length };
}

export async function listBroadcasts(limit = 50) {
  await connectDb();
  const rows = await Notification.aggregate<{ _id: ObjectId; title: string; body: string; link: string | null; sentBy: ObjectId; createdAt: Date; recipients: number; read: number; orgs: ObjectId[] }>([
    { $match: { broadcastId: { $type: "objectId" } } },
    { $group: { _id: "$broadcastId", title: { $first: "$title" }, body: { $first: "$body" }, link: { $first: "$link" }, sentBy: { $first: "$sentBy" }, createdAt: { $first: "$createdAt" }, recipients: { $sum: 1 }, read: { $sum: { $cond: [{ $ne: ["$readAt", null] }, 1, 0] } }, orgs: { $addToSet: "$organizationId" } } },
    { $sort: { createdAt: -1 } },
    { $limit: limit },
  ]);
  const users = await userDirectory(rows.map((r) => r.sentBy));
  return rows.map((r) => ({
    id: r._id.toHexString(),
    title: r.title,
    body: r.body,
    link: r.link,
    sentByName: users.get(r.sentBy?.toHexString?.() ?? "")?.fullName ?? "Super Admin",
    createdAt: r.createdAt.toISOString(),
    recipients: r.recipients,
    read: r.read,
    organizations: r.orgs.length,
  }));
}
