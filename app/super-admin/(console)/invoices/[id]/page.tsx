import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ApiForm, FormField, SubmitButton } from "@/components/console/api-form";
import { Badge, SampleBadge, StatusBadge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader, DetailList } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, ErrorState, PageLoading } from "@/components/ui/states";
import { TBody, THead, Table, Td, Th } from "@/components/ui/table";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { PAYMENT_METHODS } from "@/lib/constants";
import { formatDate, formatDay, ymdInTz } from "@/lib/dates";
import { isNotFound, routeId } from "@/lib/page-query";
import { getInvoice } from "@/lib/services/billing";
import { platformTimezone } from "@/lib/services/common";
import { formatMoney, titleCase } from "@/lib/utils";

export const metadata: Metadata = { title: "Invoice" };

type Rec = Record<string, unknown>;

export default function Page(props: PageProps<"/super-admin/invoices/[id]">) {
  return (
    <Suspense fallback={<PageLoading label="Loading invoice…" />}>
      <InvoicePage params={props.params} />
    </Suspense>
  );
}

async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  await requireSuperAdminPage();
  const id = await routeId(params);
  let data: Awaited<ReturnType<typeof getInvoice>>;
  let tz: string;
  try {
    [data, tz] = await Promise.all([getInvoice(id), platformTimezone()]);
  } catch (error) {
    if (isNotFound(error)) notFound();
    console.error("[invoices/detail]", error instanceof Error ? error.message : error);
    return <ErrorState />;
  }
  const inv = data.invoice;
  const payments = data.payments as Rec[];
  const api = `/api/super-admin/invoices/${inv.id}`;
  const money = (v: number) => formatMoney(v, inv.currency);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Invoice ${inv.invoiceNumber}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge kind="invoice" status={inv.status} />
            {inv.overdue ? <Badge tone="critical">Overdue</Badge> : null}
            {inv.isSample ? <SampleBadge /> : null}
            <Link href={`/super-admin/clients/${inv.organizationId}`} className="hover:underline">
              {inv.organizationName}
            </Link>
          </span>
        }
      />
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader title="Details" />
            <CardBody className="space-y-5">
              <DetailList
                items={[
                  { label: "Period", value: `${formatDay(inv.periodStart)} – ${formatDay(inv.periodEnd)}` },
                  { label: "Issued", value: formatDate(inv.issuedAt, tz) },
                  { label: "Due", value: inv.dueAt ? formatDate(inv.dueAt, tz) : "—" },
                  { label: "Paid", value: inv.paidAt ? formatDate(inv.paidAt, tz) : "—" },
                  { label: "Amount", value: money(inv.amount) },
                  { label: "Balance", value: <span className="font-semibold">{money(inv.status === "open" ? inv.balance : 0)}</span> },
                ]}
              />
              {inv.lineItems.length ? (
                <Table caption="Line items">
                  <THead>
                    <Th>Description</Th>
                    <Th className="text-right">Qty</Th>
                    <Th className="text-right">Unit</Th>
                    <Th className="text-right">Total</Th>
                  </THead>
                  <TBody>
                    {inv.lineItems.map((l, i) => (
                      <tr key={i}>
                        <Td>{l.description}</Td>
                        <Td className="text-right tabular-nums">{l.quantity}</Td>
                        <Td className="text-right tabular-nums">{money(l.unitAmount)}</Td>
                        <Td className="text-right tabular-nums">{money(l.quantity * l.unitAmount)}</Td>
                      </tr>
                    ))}
                  </TBody>
                </Table>
              ) : null}
              {inv.notes ? <p className="text-sm text-navy/70">Notes: {inv.notes}</p> : null}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Payments" description={`${money(inv.paid)} received`} />
            {payments.length ? (
              <Table caption="Payments">
                <THead>
                  <Th>Date</Th>
                  <Th>Method</Th>
                  <Th>Reference</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Amount</Th>
                </THead>
                <TBody>
                  {payments.map((p) => (
                    <tr key={String(p.id)}>
                      <Td>{formatDate(String(p.paidAt), tz)}</Td>
                      <Td>{String(p.methodLabel ?? titleCase(String(p.method ?? "manual")))}</Td>
                      <Td>{String(p.providerReference ?? "—")}</Td>
                      <Td>
                        <StatusBadge kind="payment" status={String(p.status)} />
                      </Td>
                      <Td className="text-right tabular-nums">{formatMoney(Number(p.amount), String(p.currency))}</Td>
                    </tr>
                  ))}
                </TBody>
              </Table>
            ) : (
              <EmptyState title="No payments recorded" />
            )}
          </Card>
        </div>
        <div className="space-y-6">
          {inv.status === "open" ? (
            <Card>
              <CardHeader title="Record a payment" description="Manual entry (bank transfer, card terminal, etc.). No card details are stored." />
              <CardBody>
                <ApiForm action={`${api}/payments`} successMessage="Payment recorded." resetOnSuccess>
                  <FormField name="amount" id="amount" label="Amount">
                    <Input id="amount" name="amount:number" type="number" min={0.01} step="0.01" required defaultValue={inv.balance || undefined} />
                  </FormField>
                  <FormField name="method" id="method" label="Method">
                    <Select id="method" defaultValue="bank_transfer" options={PAYMENT_METHODS.map((m) => ({ value: m, label: m === "upi" ? "UPI" : titleCase(m) }))} />
                  </FormField>
                  <FormField name="paidOn" id="paidOn" label="Paid on">
                    <Input id="paidOn" type="date" required defaultValue={ymdInTz(new Date(), tz)} />
                  </FormField>
                  <FormField name="reference" id="reference" label="Reference" optional>
                    <Input id="reference" maxLength={120} />
                  </FormField>
                  <FormField name="status" id="payStatus" label="Status">
                    <Select id="payStatus" name="status" defaultValue="succeeded" options={[{ value: "succeeded", label: "Succeeded" }, { value: "pending", label: "Pending" }, { value: "failed", label: "Failed" }]} />
                  </FormField>
                  <FormField name="notes" id="payNotes" label="Notes" optional>
                    <Textarea id="payNotes" name="notes" maxLength={1000} className="min-h-16" />
                  </FormField>
                  <SubmitButton size="sm" pendingLabel="Saving…">Record payment</SubmitButton>
                </ApiForm>
              </CardBody>
            </Card>
          ) : null}
          {inv.status === "draft" ? (
            <Card>
              <CardHeader title="Draft" />
              <CardBody>
                <ApiForm action={api} extra={{ action: "finalize" }} successMessage="Invoice issued." confirm="Issue this invoice to the client?">
                  <SubmitButton size="sm">Issue invoice</SubmitButton>
                </ApiForm>
              </CardBody>
            </Card>
          ) : null}
          {inv.status === "open" || inv.status === "draft" ? (
            <Card>
              <CardHeader title="Close without payment" />
              <CardBody className="space-y-3">
                <ApiForm action={api} extra={{ action: "void" }} successMessage="Invoice voided." confirm="Void this invoice? This can't be undone.">
                  <FormField name="reason" id="voidReason" label="Reason" optional>
                    <Input id="voidReason" name="reason" maxLength={500} />
                  </FormField>
                  <SubmitButton size="sm" variant="danger">Void invoice</SubmitButton>
                </ApiForm>
                {inv.status === "open" ? (
                  <ApiForm action={api} extra={{ action: "mark_uncollectible" }} successMessage="Marked uncollectible." confirm="Mark this invoice as uncollectible?">
                    <SubmitButton size="sm" variant="secondary">Mark uncollectible</SubmitButton>
                  </ApiForm>
                ) : null}
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
