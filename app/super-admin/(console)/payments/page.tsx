import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Wallet } from "lucide-react";
import { FilterBar, FilterDate, FilterSelect } from "@/components/console/filters";
import { SampleBadge, StatusBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, StatCard } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, ErrorState, PageLoading } from "@/components/ui/states";
import { Pagination, TBody, THead, Table, Td, Th } from "@/components/ui/table";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { formatDate } from "@/lib/dates";
import { pageQuery, rawQuery } from "@/lib/page-query";
import { listPayments } from "@/lib/services/billing";
import { organizationOptions, platformTimezone } from "@/lib/services/common";
import { formatMoney, formatNumber, titleCase } from "@/lib/utils";
import { listPaymentsQuery } from "@/lib/validation/billing";

export const metadata: Metadata = { title: "Payments" };
const BASE = "/super-admin/payments";

export default function Page(props: PageProps<"/super-admin/payments">) {
  return (
    <Suspense fallback={<PageLoading label="Loading payments…" />}>
      <Payments searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Payments({ searchParams }: { searchParams: PageProps<"/super-admin/payments">["searchParams"] }) {
  await requireSuperAdminPage();
  const [q, raw] = await Promise.all([pageQuery(listPaymentsQuery, searchParams), rawQuery(searchParams)]);
  let result: Awaited<ReturnType<typeof listPayments>>;
  let orgs: Awaited<ReturnType<typeof organizationOptions>>;
  let tz: string;
  try {
    [result, orgs, tz] = await Promise.all([listPayments(q), organizationOptions(), platformTimezone()]);
  } catch (error) {
    console.error("[payments]", error instanceof Error ? error.message : error);
    return <ErrorState />;
  }
  const filtered = Boolean(q.status || q.org || q.from || q.to);
  return (
    <div className="space-y-6">
      <PageHeader title="Payments" description="Payments recorded against invoices. Record new payments from an invoice." actions={<ButtonLink href="/super-admin/invoices?status=open" variant="secondary">Open invoices</ButtonLink>} />
      <div className="grid gap-4 sm:grid-cols-3">
        {result.totals.length ? (
          result.totals.map((t) => <StatCard key={t.currency} label={`Received (${t.currency})`} value={formatMoney(t.succeeded, t.currency)} accent="teal" hint={`${formatNumber(t.count)} payments${filtered ? " matching filters" : ""}`} />)
        ) : (
          <StatCard label="Received" value={formatMoney(0)} />
        )}
      </div>
      <Card>
        <FilterBar basePath={BASE}>
          <FilterSelect name="org" label="Client" value={q.org} allLabel="All clients" options={orgs.map((o) => ({ value: o.id, label: o.isSample ? `${o.name} (sample)` : o.name }))} />
          <FilterSelect name="status" label="Status" value={q.status} options={["succeeded", "pending", "failed", "refunded"].map((v) => ({ value: v, label: titleCase(v) }))} />
          <FilterDate name="from" label="Paid from" value={q.from} />
          <FilterDate name="to" label="Paid to" value={q.to} />
        </FilterBar>
        {result.rows.length ? (
          <>
            <Table caption="Payments">
              <THead>
                <Th>Date</Th>
                <Th>Client</Th>
                <Th>Invoice</Th>
                <Th>Method</Th>
                <Th>Reference</Th>
                <Th>Status</Th>
                <Th className="text-right">Amount</Th>
              </THead>
              <TBody>
                {result.rows.map((p) => (
                  <tr key={p.id} className="hover:bg-navy-50/60">
                    <Td className="whitespace-nowrap">{formatDate(p.paidAt, tz)}</Td>
                    <Td>
                      <Link href={`/super-admin/clients/${p.organizationId}`} className="hover:underline">
                        {p.organizationName}
                      </Link>{" "}
                      {p.isSample ? <SampleBadge /> : null}
                    </Td>
                    <Td>{p.invoiceId ? <Link href={`/super-admin/invoices/${p.invoiceId}`} className="hover:underline">{p.invoiceNumber}</Link> : "—"}</Td>
                    <Td>
                      {p.methodLabel ?? "—"}
                      <div className="text-xs text-navy/55">{p.provider === "manual" ? "Recorded manually" : p.provider}</div>
                    </Td>
                    <Td>{p.providerReference ?? "—"}</Td>
                    <Td>
                      <StatusBadge kind="payment" status={p.status} />
                    </Td>
                    <Td className="text-right font-medium tabular-nums">{formatMoney(p.amount, p.currency)}</Td>
                  </tr>
                ))}
              </TBody>
            </Table>
            <Pagination page={result.page} pageSize={result.pageSize} total={result.total} basePath={BASE} params={raw} />
          </>
        ) : (
          <EmptyState icon={Wallet} title={filtered ? "No payments match these filters" : "No payments recorded yet"} />
        )}
      </Card>
    </div>
  );
}
