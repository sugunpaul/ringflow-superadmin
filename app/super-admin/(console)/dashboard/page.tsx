import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AlertTriangle, Building2, CheckCircle2, CreditCard, FlaskConical, MessageCircle, PauseCircle, Phone, PoundSterling, Send, Target, XCircle } from "lucide-react";
import { BreakdownBars } from "@/components/charts/breakdown-bars";
import { TimeSeriesChart } from "@/components/charts/time-series-chart";
import { RangeFilter } from "@/components/console/filters";
import { SampleBadge, StatusBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader, StatCard } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, ErrorState, PageLoading } from "@/components/ui/states";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { formatDateTime, formatRelative } from "@/lib/dates";
import { pageQuery, rawQuery } from "@/lib/page-query";
import { getDashboard } from "@/lib/services/analytics";
import { organizationOptions, platformTimezone } from "@/lib/services/common";
import { formatMoney, formatNumber, formatPercent } from "@/lib/utils";
import { rangeQuery } from "@/lib/validation/misc";

export const metadata: Metadata = { title: "Dashboard" };

export default function Page(props: PageProps<"/super-admin/dashboard">) {
  return (
    <Suspense fallback={<PageLoading label="Loading the dashboard…" />}>
      <Dashboard searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Dashboard({ searchParams }: { searchParams: PageProps<"/super-admin/dashboard">["searchParams"] }) {
  await requireSuperAdminPage();
  const [q, raw] = await Promise.all([pageQuery(rangeQuery, searchParams), rawQuery(searchParams)]);
  let data: Awaited<ReturnType<typeof getDashboard>>;
  let orgs: Awaited<ReturnType<typeof organizationOptions>>;
  let tz: string;
  try {
    [data, orgs, tz] = await Promise.all([getDashboard(q), organizationOptions(), platformTimezone()]);
  } catch (error) {
    console.error("[dashboard]", error instanceof Error ? error.message : error);
    return <ErrorState />;
  }
  const m = data.metrics;
  const deliveryRate = m.totalMessages ? m.deliveredMessages / m.totalMessages : 0;
  const mrr = m.mrr[0];
  const outstanding = m.outstanding[0];
  const monthly = data.range.granularity === "month";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform dashboard"
        description={`${data.range.label} · ${data.range.from} to ${data.range.to}${data.range.excludeSample ? " · sample data excluded" : ""}`}
        actions={<ButtonLink href="/super-admin/clients/new">New client</ButtonLink>}
      />
      <RangeFilter basePath="/super-admin/dashboard" params={raw} organizations={orgs} />

      <section aria-labelledby="clients-heading" className="space-y-3">
        <h2 id="clients-heading" className="text-sm font-semibold tracking-wide text-navy/55 uppercase">
          Clients and revenue
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Total organizations" value={formatNumber(m.totalOrganizations)} icon={Building2} />
          <StatCard label="Active" value={formatNumber(m.activeOrganizations)} icon={CheckCircle2} accent="teal" />
          <StatCard label="On trial" value={formatNumber(m.trialOrganizations)} icon={FlaskConical} accent="blue" />
          <StatCard label="Suspended" value={formatNumber(m.suspendedOrganizations)} icon={PauseCircle} accent={m.suspendedOrganizations ? "red" : "navy"} />
          <StatCard
            label="Monthly recurring revenue"
            value={mrr ? formatMoney(mrr.amount, mrr.currency) : formatMoney(0)}
            icon={PoundSterling}
            accent="teal"
            hint={m.mrr.length > 1 ? `Also: ${m.mrr.slice(1).map((x) => formatMoney(x.amount, x.currency)).join(", ")}` : `${formatNumber(mrr?.subscriptions ?? 0)} paying subscriptions`}
          />
          <StatCard
            label="Outstanding payments"
            value={outstanding ? formatMoney(outstanding.amount, outstanding.currency) : formatMoney(0)}
            icon={AlertTriangle}
            accent={outstanding?.overdue ? "red" : "amber"}
            hint={outstanding ? `${outstanding.invoices} open invoice${outstanding.invoices === 1 ? "" : "s"}, ${outstanding.overdue} overdue` : "No open invoices"}
          />
          <StatCard label="Active subscriptions" value={formatNumber(m.activeSubscriptions)} icon={CreditCard} hint={`${m.trialingSubscriptions} trialing · ${m.pastDueSubscriptions} past due`} />
          <StatCard label="New leads" value={formatNumber(m.newLeads)} icon={Target} accent="blue" hint="In the selected period" />
        </div>
      </section>

      <section aria-labelledby="usage-heading" className="space-y-3">
        <h2 id="usage-heading" className="text-sm font-semibold tracking-wide text-navy/55 uppercase">
          Platform usage
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Total calls" value={formatNumber(m.totalCalls)} icon={Phone} />
          <StatCard label="WhatsApp messages sent" value={formatNumber(m.totalMessages)} icon={Send} accent="teal" />
          <StatCard label="Delivered" value={formatNumber(m.deliveredMessages)} icon={MessageCircle} accent="teal" hint={m.totalMessages ? `${formatPercent(deliveryRate * 100)} delivery rate` : undefined} />
          <StatCard label="Failed" value={formatNumber(m.failedMessages)} icon={XCircle} accent={m.failedMessages ? "red" : "navy"} />
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Revenue" description={`Succeeded payments in ${data.charts.revenue.currency}${data.charts.revenue.otherCurrencies.length ? ` (other currencies: ${data.charts.revenue.otherCurrencies.join(", ")})` : ""}`} />
          <CardBody>
            <TimeSeriesChart
              title="Revenue"
              granularity={data.range.granularity}
              data={data.charts.revenue.series.map((p) => ({ day: p.key, values: p.values }))}
              series={[{ key: "revenue", label: `Revenue (${data.charts.revenue.currency})`, color: "var(--color-series-1)" }]}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Client growth" description="New organizations and the running total" />
          <CardBody>
            <TimeSeriesChart
              title="Client growth"
              mode="line"
              granularity={data.range.granularity}
              data={data.charts.clientGrowth.map((p) => ({ day: p.key, values: p.values }))}
              series={[
                { key: "total", label: "Total clients", color: "var(--color-series-2)" },
                { key: "new", label: "New clients", color: "var(--color-series-1)" },
              ]}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Calls and WhatsApp usage" description={monthly ? "Per month" : "Per day"} />
          <CardBody>
            <TimeSeriesChart
              title="Calls and WhatsApp messages"
              mode="line"
              granularity={data.range.granularity}
              data={data.charts.usage.map((p) => ({ day: p.key, values: p.values }))}
              series={[
                { key: "calls", label: "Calls", color: "var(--color-series-2)" },
                { key: "messages", label: "WhatsApp messages", color: "var(--color-series-1)" },
              ]}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Subscription distribution" description="Clients per plan (excluding canceled)" />
          <CardBody>
            {data.charts.subscriptionDistribution.length ? (
              <BreakdownBars items={data.charts.subscriptionDistribution} unit="clients" color="var(--color-series-2)" />
            ) : (
              <EmptyState title="No subscriptions yet" />
            )}
          </CardBody>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-1">
          <CardHeader title="Recent registrations" action={<Link href="/super-admin/clients?sort=createdAt&dir=desc" className="text-xs font-semibold text-teal-700 hover:underline">All clients</Link>} />
          {data.recentOrganizations.length ? (
            <ul className="divide-y divide-line">
              {data.recentOrganizations.map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <Link href={`/super-admin/clients/${o.id}`} className="block truncate text-sm font-semibold hover:underline">
                      {o.name}
                    </Link>
                    <p className="text-xs text-navy/55">{formatRelative(o.createdAt)}{o.industry ? ` · ${o.industry}` : ""}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {o.isSample ? <SampleBadge /> : null}
                    {o.status === "suspended" ? <StatusBadge kind="subscription" status="canceled" /> : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No clients yet" />
          )}
        </Card>

        <Card>
          <CardHeader title="Recent payments" action={<Link href="/super-admin/payments" className="text-xs font-semibold text-teal-700 hover:underline">All payments</Link>} />
          {data.recentPayments.length ? (
            <ul className="divide-y divide-line">
              {data.recentPayments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <Link href={`/super-admin/clients/${p.organizationId}`} className="block truncate text-sm font-semibold hover:underline">
                      {p.organizationName}
                    </Link>
                    <p className="text-xs text-navy/55">{formatDateTime(p.paidAt, tz)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold tabular-nums">{formatMoney(p.amount, p.currency)}</p>
                    <div className="mt-0.5 flex justify-end gap-1">
                      {p.isSample ? <SampleBadge /> : null}
                      <StatusBadge kind="payment" status={p.status} />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No payments recorded" />
          )}
        </Card>

        <Card>
          <CardHeader title="Pending support tickets" description={`${m.openTickets} open or in progress`} action={<Link href="/super-admin/support?status=pending" className="text-xs font-semibold text-teal-700 hover:underline">Support</Link>} />
          {data.pendingTickets.length ? (
            <ul className="divide-y divide-line">
              {data.pendingTickets.map((t) => (
                <li key={t.id} className="px-5 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <Link href={`/super-admin/support/${t.id}`} className="text-sm font-semibold hover:underline">
                      #{t.number} {t.subject}
                    </Link>
                    <StatusBadge kind="priority" status={t.priority} />
                  </div>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-navy/55">
                    {t.organizationName} · {formatRelative(t.updatedAt)} {t.isSample ? <SampleBadge /> : null}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No pending tickets" description="Open and in-progress tickets appear here." />
          )}
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Busiest clients" description="By calls in the selected period" />
          {data.topOrganizations.length ? (
            <CardBody>
              <BreakdownBars items={data.topOrganizations.map((o) => ({ label: o.isSample ? `${o.name} (sample)` : o.name, value: o.calls }))} unit="calls" />
            </CardBody>
          ) : (
            <EmptyState title="No calls in this period" />
          )}
        </Card>
        <Card>
          <CardHeader title="Recent activity" action={<Link href="/super-admin/audit-logs" className="text-xs font-semibold text-teal-700 hover:underline">Audit logs</Link>} />
          {data.recentActivity.length ? (
            <ul className="divide-y divide-line">
              {data.recentActivity.map((a) => (
                <li key={a.id} className="px-5 py-3">
                  <p className="text-sm">{a.summary}</p>
                  <p className="mt-0.5 text-xs text-navy/55">
                    {a.actorName}
                    {a.actorType === "super_admin" ? " (Super Admin)" : ""}
                    {a.organizationName ? ` · ${a.organizationName}` : ""} · {formatRelative(a.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No activity yet" />
          )}
        </Card>
      </div>
    </div>
  );
}
