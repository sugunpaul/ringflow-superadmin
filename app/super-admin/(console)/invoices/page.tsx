import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { FileText, Plus } from "lucide-react";
import { FilterBar, FilterDate, FilterSearch, FilterSelect } from "@/components/console/filters";
import { Badge, SampleBadge, StatusBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, StatCard } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, ErrorState, PageLoading } from "@/components/ui/states";
import { Pagination, TBody, THead, Table, Td, Th } from "@/components/ui/table";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { formatDate } from "@/lib/dates";
import { pageQuery, rawQuery } from "@/lib/page-query";
import { listInvoices } from "@/lib/services/billing";
import { organizationOptions, platformTimezone } from "@/lib/services/common";
import { formatMoney, formatNumber } from "@/lib/utils";
import { listInvoicesQuery } from "@/lib/validation/billing";

export const metadata: Metadata = { title: "Invoices" };
const BASE = "/super-admin/invoices";

export default function Page(props: PageProps<"/super-admin/invoices">) {
  return (
    <Suspense fallback={<PageLoading label="Loading invoices…" />}>
      <Invoices searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Invoices({ searchParams }: { searchParams: PageProps<"/super-admin/invoices">["searchParams"] }) {
  await requireSuperAdminPage();
  const [q, raw] = await Promise.all([pageQuery(listInvoicesQuery, searchParams), rawQuery(searchParams)]);
  let result: Awaited<ReturnType<typeof listInvoices>>;
  let orgs: Awaited<ReturnType<typeof organizationOptions>>;
  let tz: string;
  try {
    [result, orgs, tz] = await Promise.all([listInvoices(q), organizationOptions(), platformTimezone()]);
  } catch (error) {
    console.error("[invoices]", error instanceof Error ? error.message : error);
    return <ErrorState />;
  }
  const filtered = Boolean(q.q || q.status || q.org || q.from || q.to || q.overdue);
  const primary = result.summary[0];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Invoices"
        description="Invoices are recorded here; payments are recorded manually until a payment gateway is connected."
        actions={
          <ButtonLink href={`${BASE}/new${q.org ? `?org=${q.org}` : ""}`}>
            <Plus aria-hidden className="size-4" /> New invoice
          </ButtonLink>
        }
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Outstanding balance" value={primary ? formatMoney(primary.outstanding, primary.currency) : formatMoney(0)} accent="amber" hint={result.summary.length > 1 ? `Also ${result.summary.slice(1).map((x) => formatMoney(x.outstanding, x.currency)).join(", ")}` : undefined} />
        <StatCard label="Open invoices" value={formatNumber(result.summary.reduce((a, x) => a + x.open, 0))} />
        <StatCard label="Overdue" value={formatNumber(result.summary.reduce((a, x) => a + x.overdue, 0))} accent={result.summary.some((x) => x.overdue) ? "red" : "navy"} />
      </div>
      <Card>
        <FilterBar basePath={BASE}>
          <FilterSearch value={q.q} placeholder="Invoice number" />
          <FilterSelect name="org" label="Client" value={q.org} allLabel="All clients" options={orgs.map((o) => ({ value: o.id, label: o.isSample ? `${o.name} (sample)` : o.name }))} />
          <FilterSelect name="status" label="Status" value={q.status} options={["draft", "open", "paid", "void", "uncollectible"].map((v) => ({ value: v, label: v[0]!.toUpperCase() + v.slice(1) }))} />
          <FilterSelect name="overdue" label="Overdue" value={q.overdue} allLabel="Any" options={[{ value: "1", label: "Overdue only" }]} />
          <FilterDate name="from" label="Issued from" value={q.from} />
          <FilterDate name="to" label="Issued to" value={q.to} />
        </FilterBar>
        {result.rows.length ? (
          <>
            <Table caption="Invoices">
              <THead>
                <Th>Invoice</Th>
                <Th>Client</Th>
                <Th>Issued</Th>
                <Th>Due</Th>
                <Th>Status</Th>
                <Th className="text-right">Amount</Th>
                <Th className="text-right">Balance</Th>
              </THead>
              <TBody>
                {result.rows.map((i) => (
                  <tr key={i.id} className="hover:bg-navy-50/60">
                    <Td>
                      <Link href={`${BASE}/${i.id}`} className="font-semibold hover:underline">
                        {i.invoiceNumber}
                      </Link>
                    </Td>
                    <Td>
                      <Link href={`/super-admin/clients/${i.organizationId}`} className="hover:underline">
                        {i.organizationName}
                      </Link>{" "}
                      {i.isSample ? <SampleBadge /> : null}
                    </Td>
                    <Td className="whitespace-nowrap">{formatDate(i.issuedAt, tz)}</Td>
                    <Td className="whitespace-nowrap">{i.dueAt ? formatDate(i.dueAt, tz) : "—"}</Td>
                    <Td>
                      <span className="flex gap-1">
                        <StatusBadge kind="invoice" status={i.status} />
                        {i.overdue ? <Badge tone="critical">Overdue</Badge> : null}
                      </span>
                    </Td>
                    <Td className="text-right tabular-nums">{formatMoney(i.amount, i.currency)}</Td>
                    <Td className="text-right font-medium tabular-nums">{i.status === "open" ? formatMoney(i.balance, i.currency) : "—"}</Td>
                  </tr>
                ))}
              </TBody>
            </Table>
            <Pagination page={result.page} pageSize={result.pageSize} total={result.total} basePath={BASE} params={raw} />
          </>
        ) : (
          <EmptyState icon={FileText} title={filtered ? "No invoices match these filters" : "No invoices yet"} action={filtered ? <ButtonLink href={BASE} variant="secondary">Clear filters</ButtonLink> : undefined} />
        )}
      </Card>
    </div>
  );
}
