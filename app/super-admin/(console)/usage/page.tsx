import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { MessageCircle, Phone, PhoneMissed, Timer } from "lucide-react";
import { TimeSeriesChart } from "@/components/charts/time-series-chart";
import { RangeFilter } from "@/components/console/filters";
import { SampleBadge, StatusBadge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader, StatCard } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, ErrorState, PageLoading } from "@/components/ui/states";
import { TBody, THead, Table, Td, Th } from "@/components/ui/table";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { pageQuery, rawQuery } from "@/lib/page-query";
import { getUsageAnalytics } from "@/lib/services/analytics";
import { organizationOptions } from "@/lib/services/common";
import { cn, formatDuration, formatNumber, formatPercent } from "@/lib/utils";
import { rangeQuery } from "@/lib/validation/misc";

export const metadata: Metadata = { title: "Usage & analytics" };

export default function Page(props: PageProps<"/super-admin/usage">) {
  return (
    <Suspense fallback={<PageLoading label="Loading usage…" />}>
      <Usage searchParams={props.searchParams} />
    </Suspense>
  );
}

function meter(used: number, limit: number | null) {
  if (!limit) return <span className="tabular-nums">{formatNumber(used)}</span>;
  const pct = used / limit;
  return (
    <span className={cn("tabular-nums", pct >= 1 ? "font-semibold text-red-700" : pct >= 0.8 ? "font-semibold text-amber-800" : "")}>
      {formatNumber(used)} / {formatNumber(limit)}
    </span>
  );
}

async function Usage({ searchParams }: { searchParams: PageProps<"/super-admin/usage">["searchParams"] }) {
  await requireSuperAdminPage();
  const [q, raw] = await Promise.all([pageQuery(rangeQuery, searchParams), rawQuery(searchParams)]);
  let data: Awaited<ReturnType<typeof getUsageAnalytics>>;
  let orgs: Awaited<ReturnType<typeof organizationOptions>>;
  try {
    [data, orgs] = await Promise.all([getUsageAnalytics(q), organizationOptions()]);
  } catch (error) {
    console.error("[usage]", error instanceof Error ? error.message : error);
    return <ErrorState />;
  }
  const t = data.totals;
  const g = data.range.granularity;

  return (
    <div className="space-y-6">
      <PageHeader title="Usage & analytics" description={`${data.range.label} · ${data.range.from} to ${data.range.to}. Calls and messages are counted once each, from their source records.`} />
      <RangeFilter basePath="/super-admin/usage" params={raw} organizations={orgs} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Incoming calls" value={formatNumber(t.incomingCalls)} icon={Phone} hint={t.incomingCalls ? `${formatPercent((t.answered / t.incomingCalls) * 100)} answered` : undefined} />
        <StatCard label="Missed calls" value={formatNumber(t.missed)} icon={PhoneMissed} accent={t.missed ? "amber" : "navy"} />
        <StatCard label="Talk time" value={formatDuration(t.durationSeconds)} icon={Timer} accent="blue" />
        <StatCard label="WhatsApp messages" value={formatNumber(t.messagesSent)} icon={MessageCircle} accent="teal" hint={`${formatNumber(t.delivered)} delivered · ${formatNumber(t.failed)} failed`} />
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Calls" />
          <CardBody>
            <TimeSeriesChart
              title="Calls by outcome"
              granularity={g}
              data={data.callSeries.map((p) => ({ day: p.key, values: p.values }))}
              series={[
                { key: "answered", label: "Answered", color: "var(--color-series-2)" },
                { key: "missed", label: "Missed", color: "var(--color-series-3)" },
                { key: "other", label: "Other", color: "var(--color-series-1)" },
              ]}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="WhatsApp messages" />
          <CardBody>
            <TimeSeriesChart
              title="WhatsApp messages by status"
              granularity={g}
              data={data.messageSeries.map((p) => ({ day: p.key, values: p.values }))}
              series={[
                { key: "delivered", label: "Delivered", color: "var(--color-series-1)" },
                { key: "failed", label: "Failed", color: "var(--color-status-critical)" },
                { key: "other", label: "Pending / sent", color: "var(--color-series-2)" },
              ]}
            />
          </CardBody>
        </Card>
      </div>
      <Card>
        <CardHeader title="By organization" description="Activity in the selected period. Allowance columns show the current billing period against the plan." />
        {data.rows.length ? (
          <Table caption="Usage by organization">
            <THead>
              <Th>Organization</Th>
              <Th className="text-right">Calls</Th>
              <Th className="text-right">Answered</Th>
              <Th className="text-right">Missed</Th>
              <Th className="text-right">Talk time</Th>
              <Th className="text-right">Messages</Th>
              <Th className="text-right">Delivered</Th>
              <Th className="text-right">Failed</Th>
              <Th className="text-right">Call minutes (period)</Th>
              <Th className="text-right">Messages (period)</Th>
            </THead>
            <TBody>
              {data.rows.map((r) => (
                <tr key={r.id} className="hover:bg-navy-50/60">
                  <Td>
                    <Link href={`/super-admin/clients/${r.id}`} className="font-semibold hover:underline">
                      {r.name}
                    </Link>
                    <div className="mt-0.5 flex items-center gap-1.5 text-xs text-navy/55">
                      {r.plan ?? "No plan"}
                      {r.isSample ? <SampleBadge /> : null}
                      {r.status === "suspended" ? <StatusBadge kind="account" status="suspended" /> : null}
                    </div>
                  </Td>
                  <Td className="text-right tabular-nums">{formatNumber(r.incomingCalls)}</Td>
                  <Td className="text-right tabular-nums">{formatNumber(r.answered)}</Td>
                  <Td className="text-right tabular-nums">{formatNumber(r.missed)}</Td>
                  <Td className="text-right tabular-nums">{formatDuration(r.durationSeconds)}</Td>
                  <Td className="text-right tabular-nums">{formatNumber(r.messagesSent)}</Td>
                  <Td className="text-right tabular-nums">{formatNumber(r.delivered)}</Td>
                  <Td className="text-right tabular-nums">{formatNumber(r.failed)}</Td>
                  <Td className="text-right">{meter(r.callMinutes.used, r.callMinutes.limit)}</Td>
                  <Td className="text-right">{meter(r.messages.used, r.messages.limit)}</Td>
                </tr>
              ))}
            </TBody>
          </Table>
        ) : (
          <EmptyState title="No organizations in scope" />
        )}
      </Card>
    </div>
  );
}
