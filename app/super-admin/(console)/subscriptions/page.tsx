import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CreditCard } from "lucide-react";
import { FilterBar, FilterSearch, FilterSelect } from "@/components/console/filters";
import { SampleBadge, StatusBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, StatCard } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, ErrorState, PageLoading } from "@/components/ui/states";
import { Pagination, TBody, THead, Table, Td, Th } from "@/components/ui/table";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { formatDay } from "@/lib/dates";
import { pageQuery, rawQuery } from "@/lib/page-query";
import { listPlans } from "@/lib/services/plans";
import { listSubscriptions } from "@/lib/services/subscriptions";
import { formatMoney, formatNumber } from "@/lib/utils";
import { listSubscriptionsQuery } from "@/lib/validation/billing";

export const metadata: Metadata = { title: "Subscriptions" };
const BASE = "/super-admin/subscriptions";

export default function Page(props: PageProps<"/super-admin/subscriptions">) {
  return (
    <Suspense fallback={<PageLoading label="Loading subscriptions…" />}>
      <Subscriptions searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Subscriptions({ searchParams }: { searchParams: PageProps<"/super-admin/subscriptions">["searchParams"] }) {
  await requireSuperAdminPage();
  const [q, raw] = await Promise.all([pageQuery(listSubscriptionsQuery, searchParams), rawQuery(searchParams)]);
  let result: Awaited<ReturnType<typeof listSubscriptions>>;
  let plans: Awaited<ReturnType<typeof listPlans>>;
  try {
    [result, plans] = await Promise.all([listSubscriptions(q), listPlans()]);
  } catch (error) {
    console.error("[subscriptions]", error instanceof Error ? error.message : error);
    return <ErrorState />;
  }
  const count = (status: string) => result.summary.find((x) => x.status === status)?.count ?? 0;
  const filtered = Boolean(q.q || q.status || q.plan || q.interval || q.renewal);

  return (
    <div className="space-y-6">
      <PageHeader title="Subscriptions" description="Every client's plan, billing interval, trial and renewal." actions={<ButtonLink href="/super-admin/plans" variant="secondary">Plans & pricing</ButtonLink>} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active" value={formatNumber(count("active"))} accent="teal" />
        <StatCard label="Trialing" value={formatNumber(count("trialing"))} accent="blue" />
        <StatCard label="Past due" value={formatNumber(count("past_due"))} accent={count("past_due") ? "amber" : "navy"} />
        <StatCard label="Canceled" value={formatNumber(count("canceled"))} />
      </div>
      <Card>
        <FilterBar basePath={BASE}>
          <FilterSearch value={q.q} placeholder="Organization name" />
          <FilterSelect name="status" label="Status" value={q.status} options={[{ value: "active", label: "Active" }, { value: "trialing", label: "Trialing" }, { value: "past_due", label: "Past due" }, { value: "canceled", label: "Canceled" }]} />
          <FilterSelect name="plan" label="Plan" value={q.plan} allLabel="All plans" options={plans.map((p) => ({ value: p.code, label: p.name }))} />
          <FilterSelect name="interval" label="Billing" value={q.interval} options={[{ value: "month", label: "Monthly" }, { value: "year", label: "Yearly" }]} />
          <FilterSelect name="renewal" label="Renewal" value={q.renewal} allLabel="Any time" options={[{ value: "7d", label: "Within 7 days" }, { value: "30d", label: "Within 30 days" }, { value: "overdue", label: "Overdue" }]} />
        </FilterBar>
        {result.rows.length ? (
          <>
            <Table caption="Subscriptions">
              <THead>
                <Th>Client</Th>
                <Th>Plan</Th>
                <Th>Status</Th>
                <Th className="text-right">Price</Th>
                <Th>Current period</Th>
                <Th>Trial ends</Th>
                <Th className="text-right">Actions</Th>
              </THead>
              <TBody>
                {result.rows.map((r) => (
                  <tr key={r.id} className="hover:bg-navy-50/60">
                    <Td>
                      <Link href={`/super-admin/clients/${r.organizationId}`} className="font-semibold hover:underline">
                        {r.organizationName}
                      </Link>
                      <div className="mt-0.5 flex gap-1.5">
                        {r.isSample ? <SampleBadge /> : null}
                        {r.orgStatus === "suspended" ? <StatusBadge kind="account" status="suspended" /> : null}
                      </div>
                    </Td>
                    <Td>
                      {r.planName}
                      <div className="text-xs text-navy/55">{r.billingInterval === "year" ? "Yearly" : "Monthly"}</div>
                    </Td>
                    <Td>
                      <StatusBadge kind="subscription" status={r.status} />
                      {r.cancelAtPeriodEnd ? <div className="mt-0.5 text-xs text-amber-800">Cancels at period end</div> : null}
                    </Td>
                    <Td className="text-right tabular-nums">{r.priceAmount == null ? "—" : formatMoney(r.priceAmount, r.currency)}</Td>
                    <Td className="whitespace-nowrap">
                      {formatDay(r.currentPeriodStart)} – {formatDay(r.currentPeriodEnd)}
                    </Td>
                    <Td className="whitespace-nowrap">{r.trialEndsAt ? formatDay(r.trialEndsAt) : "—"}</Td>
                    <Td className="text-right">
                      <Link href={`${BASE}/${r.id}`} className="text-sm font-semibold text-teal-700 hover:underline">
                        Manage
                      </Link>
                    </Td>
                  </tr>
                ))}
              </TBody>
            </Table>
            <Pagination page={result.page} pageSize={result.pageSize} total={result.total} basePath={BASE} params={raw} />
          </>
        ) : (
          <EmptyState icon={CreditCard} title={filtered ? "No subscriptions match these filters" : "No subscriptions yet"} action={filtered ? <ButtonLink href={BASE} variant="secondary">Clear filters</ButtonLink> : undefined} />
        )}
      </Card>
    </div>
  );
}
