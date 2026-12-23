import "server-only";

import type { PipelineStage } from "mongoose";
import { conflict, notFound, unprocessable } from "@/lib/api/errors";
import { connectDb, withTransaction } from "@/lib/db/connection";
import { serialize, toObjectId, type ObjectId } from "@/lib/db/ids";
import { Counter, Invoice, Payment, Subscription } from "@/lib/db/models";
import { addDays, zonedDayStart } from "@/lib/dates";
import { recordAudit, type Actor } from "@/lib/services/audit";
import { calendar, findOrganization, skipFor, type Page } from "@/lib/services/common";
import { getPaymentProvider } from "@/lib/services/payment-providers";
import { getPlatformSettings } from "@/lib/services/settings";
import { escapeRegex } from "@/lib/validation/common";
import type { CreateInvoiceInput, ListInvoicesQuery, ListPaymentsQuery, RecordPaymentInput } from "@/lib/validation/billing";
import { PAGE_SIZE } from "@/lib/constants";

export interface InvoiceRow {
  id: string;
  invoiceNumber: string;
  organizationId: string;
  organizationName: string;
  periodStart: string;
  periodEnd: string;
  amount: number;
  paid: number;
  balance: number;
  currency: string;
  status: string;
  issuedAt: string;
  dueAt: string | null;
  paidAt: string | null;
  overdue: boolean;
  isSample: boolean;
}

const round = (n: number) => Math.round(n * 100) / 100;

/** Joins each invoice with its organization and the total of its succeeded payments. */
const invoiceJoins: PipelineStage[] = [
  { $lookup: { from: "organizations", localField: "organizationId", foreignField: "_id", as: "org", pipeline: [{ $project: { name: 1, isSample: 1 } }] } },
  { $lookup: { from: "payments", localField: "_id", foreignField: "invoiceId", as: "pays", pipeline: [{ $match: { status: "succeeded" } }, { $group: { _id: null, sum: { $sum: "$amount" } } }] } },
  { $addFields: { org: { $first: "$org" }, paid: { $ifNull: [{ $first: "$pays.sum" }, 0] } } },
];

function toInvoiceRow(r: Record<string, unknown>, now: Date): InvoiceRow {
  const org = r.org as { _id: ObjectId; name: string; isSample?: boolean } | undefined;
  const amount = r.amount as number;
  const paid = r.paid as number;
  const status = r.status as string;
  const dueAt = (r.dueAt as Date | null) ?? null;
  return {
    id: String(r._id),
    invoiceNumber: r.invoiceNumber as string,
    organizationId: String(r.organizationId),
    organizationName: org?.name ?? "Deleted organization",
    periodStart: r.periodStart as string,
    periodEnd: r.periodEnd as string,
    amount,
    paid: round(paid),
    balance: status === "open" ? round(Math.max(0, amount - paid)) : 0,
    currency: r.currency as string,
    status,
    issuedAt: (r.issuedAt as Date).toISOString(),
    dueAt: dueAt?.toISOString() ?? null,
    paidAt: (r.paidAt as Date | null)?.toISOString() ?? null,
    overdue: status === "open" && Boolean(dueAt && dueAt < now),
    isSample: Boolean(r.isSample || org?.isSample),
  };
}

export async function listInvoices(q: ListInvoicesQuery): Promise<Page<InvoiceRow> & { summary: { currency: string; outstanding: number; open: number; overdue: number }[] }> {
  await connectDb();
  const cal = await calendar();
  const now = new Date();
  const match: Record<string, unknown> = {};
  if (q.status) match.status = q.status;
  if (q.org) match.organizationId = toObjectId(q.org);
  if (q.q) match.invoiceNumber = { $regex: escapeRegex(q.q), $options: "i" };
  if (q.from || q.to) match.issuedAt = { ...(q.from ? { $gte: zonedDayStart(q.from, cal.tz) } : {}), ...(q.to ? { $lt: zonedDayStart(addDays(q.to, 1), cal.tz) } : {}) };
  if (q.overdue) Object.assign(match, { status: "open", dueAt: { $lt: now } });

  const [result] = await Invoice.aggregate<{ rows: Record<string, unknown>[]; total: { n: number }[] }>([
    { $match: match },
    { $facet: { rows: [{ $sort: { issuedAt: -1, _id: -1 } }, { $skip: skipFor(q.page) }, { $limit: PAGE_SIZE }, ...invoiceJoins] as PipelineStage.FacetPipelineStage[], total: [{ $count: "n" }] } },
  ]);
  const summary = await Invoice.aggregate<{ _id: string; outstanding: number; open: number; overdue: number }>([
    { $match: { status: "open" } },
    ...invoiceJoins,
    {
      $group: {
        _id: "$currency",
        outstanding: { $sum: { $max: [0, { $subtract: ["$amount", "$paid"] }] } },
        open: { $sum: 1 },
        overdue: { $sum: { $cond: [{ $and: [{ $ne: ["$dueAt", null] }, { $lt: ["$dueAt", now] }] }, 1, 0] } },
      },
    },
  ]);
  return {
    rows: (result?.rows ?? []).map((r) => toInvoiceRow(r, now)),
    total: result?.total[0]?.n ?? 0,
    page: q.page,
    pageSize: PAGE_SIZE,
    summary: summary.map((s) => ({ currency: s._id, outstanding: round(s.outstanding), open: s.open, overdue: s.overdue })),
  };
}

export async function getInvoice(id: ObjectId) {
  await connectDb();
  const [row] = await Invoice.aggregate([{ $match: { _id: id } }, ...invoiceJoins]);
  if (!row) throw notFound("Invoice");
  const payments = await Payment.find({ invoiceId: id }).sort({ paidAt: -1 }).lean();
  const raw = await Invoice.findById(id).lean();
  return {
    invoice: { ...toInvoiceRow(row, new Date()), lineItems: (raw?.lineItems ?? []) as { description: string; quantity: number; unitAmount: number }[], notes: raw?.notes ?? null, voidedAt: raw?.voidedAt?.toISOString() ?? null },
    payments: payments.map((p) => serialize<Record<string, unknown>>(p)),
  };
}

async function nextInvoiceNumber(session: import("mongoose").ClientSession | null): Promise<string> {
  const { today } = await calendar();
  const counter = await Counter.findOneAndUpdate({ _id: "invoice_number" }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: "after", session }).lean();
  return `RF-${today.slice(0, 7).replace("-", "")}-${String(counter?.seq ?? 1).padStart(6, "0")}`;
}

export async function createInvoice(actor: Actor, input: CreateInvoiceInput): Promise<{ id: string; invoiceNumber: string }> {
  const org = await findOrganization(toObjectId(input.organizationId));
  const cal = await calendar();
  const { defaults } = await getPlatformSettings();
  return withTransaction(async (session) => {
    const sub = await Subscription.findOne({ organizationId: org._id }, { _id: 1 }).session(session).lean();
    const invoiceNumber = await nextInvoiceNumber(session);
    const issuedAt = new Date();
    const dueYmd = input.dueDate ?? addDays(cal.today, defaults.invoiceDueDays);
    const [invoice] = await Invoice.create(
      [
        {
          organizationId: org._id,
          invoiceNumber,
          subscriptionId: sub?._id ?? null,
          periodStart: input.periodStart,
          periodEnd: input.periodEnd,
          lineItems: [{ description: input.description, quantity: 1, unitAmount: input.amount }],
          amount: input.amount,
          currency: input.currency,
          status: input.status,
          issuedAt,
          dueAt: zonedDayStart(addDays(dueYmd, 1), cal.tz),
          paidAt: null,
          notes: input.notes,
          isSample: false,
          createdBy: actor.userId,
        },
      ],
      { session },
    );
    await recordAudit(
      actor,
      { action: "invoice.created", entityType: "invoices", entityId: invoice!._id, organizationId: org._id, summary: `Invoice ${invoiceNumber} created for ${input.currency} ${input.amount.toFixed(2)} (${input.status})`, details: { amount: input.amount, currency: input.currency, status: input.status } },
      session,
    );
    return { id: invoice!._id.toHexString(), invoiceNumber };
  });
}

export async function applyInvoiceAction(actor: Actor, id: ObjectId, action: { action: "finalize" | "void" | "mark_uncollectible"; reason?: string | null }) {
  await connectDb();
  return withTransaction(async (session) => {
    const invoice = await Invoice.findById(id).session(session).lean();
    if (!invoice) throw notFound("Invoice");
    const set: Record<string, unknown> = {};
    if (action.action === "finalize") {
      if (invoice.status !== "draft") throw conflict("Only a draft invoice can be finalized.");
      Object.assign(set, { status: "open", issuedAt: new Date() });
    } else if (action.action === "void") {
      if (!["draft", "open"].includes(invoice.status)) throw conflict("Only a draft or open invoice can be voided.");
      const paid = await Payment.exists({ invoiceId: id, status: "succeeded" }).session(session);
      if (paid) throw conflict("This invoice has payments recorded. Refund them before voiding it.");
      Object.assign(set, { status: "void", voidedAt: new Date() });
    } else {
      if (invoice.status !== "open") throw conflict("Only an open invoice can be marked uncollectible.");
      set.status = "uncollectible";
    }
    await Invoice.updateOne({ _id: id }, { $set: set }, { session: session ?? undefined });
    await recordAudit(
      actor,
      { action: `invoice.${action.action}`, entityType: "invoices", entityId: id, organizationId: invoice.organizationId, summary: `Invoice ${invoice.invoiceNumber}: ${invoice.status} → ${String(set.status)}${action.reason ? ` (${action.reason})` : ""}`, details: { reason: action.reason ?? null } },
      session,
    );
    return { status: set.status };
  });
}

/**
 * Records a payment against an invoice in one transaction: the payment, the
 * invoice's paid status when fully settled, and the audit entry. Overpayment
 * is refused so balances can't go negative.
 */
export async function recordPayment(actor: Actor, invoiceId: ObjectId, input: RecordPaymentInput) {
  await connectDb();
  const cal = await calendar();
  const provider = getPaymentProvider();
  return withTransaction(async (session) => {
    const invoice = await Invoice.findById(invoiceId).session(session).lean();
    if (!invoice) throw notFound("Invoice");
    if (invoice.status !== "open") throw conflict(invoice.status === "draft" ? "Finalize the invoice before recording a payment." : `This invoice is ${invoice.status}; payments can only be recorded against open invoices.`);
    const [paidAgg] = await Payment.aggregate<{ sum: number }>([{ $match: { invoiceId, status: "succeeded" } }, { $group: { _id: null, sum: { $sum: "$amount" } } }]).session(session);
    const paidSoFar = paidAgg?.sum ?? 0;
    const balance = round(invoice.amount - paidSoFar);
    if (input.status === "succeeded" && input.amount > balance + 0.001) throw unprocessable(`That's more than the balance due (${invoice.currency} ${balance.toFixed(2)}).`);

    const result = await provider.collect({ invoiceNumber: invoice.invoiceNumber, amount: input.amount, currency: invoice.currency, method: input.method, reference: input.reference, status: input.status });
    const paidAt = zonedDayStart(input.paidOn, cal.tz);
    const [payment] = await Payment.create(
      [
        {
          organizationId: invoice.organizationId,
          invoiceId,
          amount: input.amount,
          currency: invoice.currency,
          status: result.status,
          method: input.method,
          methodLabel: result.methodLabel,
          provider: result.provider,
          providerReference: result.providerReference,
          paidAt,
          notes: input.notes,
          recordedBy: actor.userId,
          isSample: false,
        },
      ],
      { session },
    );
    const settled = result.status === "succeeded" && round(paidSoFar + input.amount) >= round(invoice.amount);
    if (settled) await Invoice.updateOne({ _id: invoiceId }, { $set: { status: "paid", paidAt } }, { session: session ?? undefined });
    await recordAudit(
      actor,
      {
        action: "payment.recorded",
        entityType: "payments",
        entityId: payment!._id,
        organizationId: invoice.organizationId,
        summary: `${result.status === "succeeded" ? "Payment" : `${result.status[0]!.toUpperCase()}${result.status.slice(1)} payment`} of ${invoice.currency} ${input.amount.toFixed(2)} recorded on ${invoice.invoiceNumber}${settled ? " (invoice paid)" : ""}`,
        details: { invoiceId, amount: input.amount, method: input.method, provider: result.provider, status: result.status },
      },
      session,
    );
    return { paymentId: payment!._id.toHexString(), invoiceStatus: settled ? "paid" : "open", balance: settled ? 0 : round(balance - (result.status === "succeeded" ? input.amount : 0)) };
  });
}

export interface PaymentRow {
  id: string;
  organizationId: string;
  organizationName: string;
  invoiceId: string | null;
  invoiceNumber: string | null;
  amount: number;
  currency: string;
  status: string;
  methodLabel: string | null;
  provider: string;
  providerReference: string | null;
  paidAt: string;
  isSample: boolean;
}

export async function listPayments(q: ListPaymentsQuery): Promise<Page<PaymentRow> & { totals: { currency: string; succeeded: number; count: number }[] }> {
  await connectDb();
  const cal = await calendar();
  const match: Record<string, unknown> = {};
  if (q.status) match.status = q.status;
  if (q.org) match.organizationId = toObjectId(q.org);
  if (q.from || q.to) match.paidAt = { ...(q.from ? { $gte: zonedDayStart(q.from, cal.tz) } : {}), ...(q.to ? { $lt: zonedDayStart(addDays(q.to, 1), cal.tz) } : {}) };

  const [result] = await Payment.aggregate<{ rows: Record<string, unknown>[]; total: { n: number }[]; totals: { _id: string; succeeded: number; count: number }[] }>([
    { $match: match },
    {
      $facet: {
        rows: [
          { $sort: { paidAt: -1, _id: -1 } },
          { $skip: skipFor(q.page) },
          { $limit: PAGE_SIZE },
          { $lookup: { from: "organizations", localField: "organizationId", foreignField: "_id", as: "org", pipeline: [{ $project: { name: 1, isSample: 1 } }] } },
          { $lookup: { from: "invoices", localField: "invoiceId", foreignField: "_id", as: "inv", pipeline: [{ $project: { invoiceNumber: 1 } }] } },
        ],
        total: [{ $count: "n" }],
        totals: [{ $group: { _id: "$currency", succeeded: { $sum: { $cond: [{ $eq: ["$status", "succeeded"] }, "$amount", 0] } }, count: { $sum: 1 } } }],
      },
    },
  ]);
  return {
    rows: (result?.rows ?? []).map((r) => {
      const org = (r.org as { name: string; isSample?: boolean }[])[0];
      const inv = (r.inv as { invoiceNumber: string }[])[0];
      return {
        id: String(r._id),
        organizationId: String(r.organizationId),
        organizationName: org?.name ?? "Deleted organization",
        invoiceId: r.invoiceId ? String(r.invoiceId) : null,
        invoiceNumber: inv?.invoiceNumber ?? null,
        amount: r.amount as number,
        currency: r.currency as string,
        status: r.status as string,
        methodLabel: (r.methodLabel as string | null) ?? null,
        provider: (r.provider as string | undefined) ?? "manual",
        providerReference: (r.providerReference as string | null) ?? null,
        paidAt: (r.paidAt as Date).toISOString(),
        isSample: Boolean(r.isSample || org?.isSample),
      };
    }),
    total: result?.total[0]?.n ?? 0,
    page: q.page,
    pageSize: PAGE_SIZE,
    totals: (result?.totals ?? []).map((t) => ({ currency: t._id, succeeded: round(t.succeeded), count: t.count })),
  };
}
