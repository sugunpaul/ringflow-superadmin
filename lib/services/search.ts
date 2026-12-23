import "server-only";

import { connectDb } from "@/lib/db/connection";
import { Invoice, Lead, Organization, OrganizationMember, SupportTicket, User } from "@/lib/db/models";
import { escapeRegex } from "@/lib/validation/common";

export interface SearchResult {
  type: "client" | "user" | "lead" | "invoice" | "ticket";
  id: string;
  title: string;
  subtitle: string;
  href: string;
}

/** Global search across clients, client users, leads, invoices and tickets (5 per type). */
export async function globalSearch(term: string): Promise<SearchResult[]> {
  await connectDb();
  const rx = { $regex: escapeRegex(term), $options: "i" };
  const n = Number(term.replace(/^#/, ""));
  const [orgs, users, leads, invoices, tickets] = await Promise.all([
    Organization.find({ $or: [{ name: rx }, { slug: rx }, { "primaryContact.email": rx }] }, { name: 1, slug: 1, status: 1 }).limit(5).lean(),
    User.find({ platformRole: { $ne: "super_admin" }, $or: [{ email: rx }, { fullName: rx }] }, { email: 1, fullName: 1 }).limit(5).lean(),
    Lead.find({ $or: [{ businessName: rx }, { contactPerson: rx }, { email: rx }] }, { businessName: 1, contactPerson: 1, email: 1, status: 1 }).limit(5).lean(),
    Invoice.find({ invoiceNumber: rx }, { invoiceNumber: 1, amount: 1, currency: 1, status: 1 }).limit(5).lean(),
    SupportTicket.find({ $or: [{ subject: rx }, ...(Number.isInteger(n) && n > 0 ? [{ number: n }] : [])] }, { subject: 1, number: 1, status: 1 }).limit(5).lean(),
  ]);
  // Users link to their organization (the console has no per-user page).
  const memberships = users.length ? await OrganizationMember.find({ userId: { $in: users.map((u) => u._id) } }, { userId: 1, organizationId: 1, role: 1 }).lean() : [];
  const orgOf = new Map(memberships.map((m) => [m.userId.toHexString(), m]));
  const results: SearchResult[] = [
    ...orgs.map((o) => ({ type: "client" as const, id: o._id.toHexString(), title: o.name, subtitle: `Client · ${o.status ?? "active"}`, href: `/super-admin/clients/${o._id.toHexString()}` })),
    ...users.flatMap((u) => {
      const m = orgOf.get(u._id.toHexString());
      return m ? [{ type: "user" as const, id: u._id.toHexString(), title: u.fullName, subtitle: `${u.email} · ${m.role === "client_admin" ? "Client Admin" : "Staff"}`, href: `/super-admin/clients/${m.organizationId.toHexString()}` }] : [];
    }),
    ...leads.map((l) => ({ type: "lead" as const, id: l._id.toHexString(), title: l.businessName ?? l.contactPerson, subtitle: `Lead · ${l.email} · ${l.status.replace(/_/g, " ")}`, href: `/super-admin/leads/${l._id.toHexString()}` })),
    ...invoices.map((i) => ({ type: "invoice" as const, id: i._id.toHexString(), title: i.invoiceNumber, subtitle: `Invoice · ${i.currency} ${i.amount.toFixed(2)} · ${i.status}`, href: `/super-admin/invoices/${i._id.toHexString()}` })),
    ...tickets.map((t) => ({ type: "ticket" as const, id: t._id.toHexString(), title: `#${t.number} ${t.subject}`, subtitle: `Ticket · ${t.status.replace(/_/g, " ")}`, href: `/super-admin/support/${t._id.toHexString()}` })),
  ];
  return results;
}
