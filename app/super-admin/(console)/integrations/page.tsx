import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PlugZap, ShieldCheck } from "lucide-react";
import { FilterBar, FilterSelect } from "@/components/console/filters";
import { Badge, SampleBadge, StatusBadge } from "@/components/ui/badge";
import { Card, StatCard } from "@/components/ui/card";
import { FormAlert } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, ErrorState, PageLoading } from "@/components/ui/states";
import { TBody, THead, Table, Td, Th } from "@/components/ui/table";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { INTEGRATION_STATUSES } from "@/lib/constants";
import { formatRelative } from "@/lib/dates";
import { rawQuery } from "@/lib/page-query";
import { listIntegrations } from "@/lib/services/integrations";
import { formatNumber, titleCase } from "@/lib/utils";

export const metadata: Metadata = { title: "Integrations" };
const BASE = "/super-admin/integrations";

export default function Page(props: PageProps<"/super-admin/integrations">) {
  return (
    <Suspense fallback={<PageLoading label="Loading integrations…" />}>
      <Integrations searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Integrations({ searchParams }: { searchParams: PageProps<"/super-admin/integrations">["searchParams"] }) {
  await requireSuperAdminPage();
  const raw = await rawQuery(searchParams);
  const kind = raw.kind === "call" || raw.kind === "whatsapp" ? raw.kind : undefined;
  const status = (INTEGRATION_STATUSES as readonly string[]).includes(raw.status ?? "") ? (raw.status as (typeof INTEGRATION_STATUSES)[number]) : undefined;
  let data: Awaited<ReturnType<typeof listIntegrations>>;
  try {
    data = await listIntegrations({ kind, status });
  } catch (error) {
    console.error("[integrations]", error instanceof Error ? error.message : error);
    return <ErrorState />;
  }
  const numbers = (s: string) => data.phoneNumbers.filter((p) => p.status === s).reduce((a, p) => a + p.count, 0);

  return (
    <div className="space-y-6">
      <PageHeader title="Integrations" description="Call and WhatsApp provider connections across clients." />
      <FormAlert tone="info">
        <span className="flex items-center gap-1.5 font-semibold">
          <ShieldCheck aria-hidden className="size-4" /> Live provider integrations (Exotel, WhatsApp) are not connected in this release.
        </span>
        Connection status is shown for monitoring only. Credentials are stored separately and are never read or displayed by the Super Admin console. Demo organizations always show DEMO ONLY.
      </FormAlert>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {INTEGRATION_STATUSES.map((s) => (
          <StatCard key={s} label={titleCase(s)} value={formatNumber(data.byStatus[s] ?? 0)} hint={`${formatNumber(numbers(s))} phone numbers`} accent={s === "error" && data.byStatus[s] ? "red" : s === "live" ? "teal" : "navy"} />
        ))}
      </div>
      <Card>
        <FilterBar basePath={BASE}>
          <FilterSelect name="kind" label="Type" value={kind} options={[{ value: "call", label: "Calls" }, { value: "whatsapp", label: "WhatsApp" }]} />
          <FilterSelect name="status" label="Status" value={status} options={INTEGRATION_STATUSES.map((s) => ({ value: s, label: titleCase(s) }))} />
        </FilterBar>
        {data.rows.length ? (
          <Table caption="Provider accounts">
            <THead>
              <Th>Client</Th>
              <Th>Type</Th>
              <Th>Provider</Th>
              <Th>Status</Th>
              <Th>Health</Th>
              <Th>Setup</Th>
              <Th>Last checked</Th>
            </THead>
            <TBody>
              {data.rows.map((r) => (
                <tr key={`${r.kind}-${r.id}`}>
                  <Td>
                    <Link href={`/super-admin/clients/${r.organizationId}`} className="font-semibold hover:underline">
                      {r.organizationName}
                    </Link>{" "}
                    {r.isSample ? <SampleBadge /> : null}
                  </Td>
                  <Td>{r.kind === "call" ? "Calls" : "WhatsApp"}</Td>
                  <Td>
                    {r.displayName}
                    <div className="text-xs text-navy/55">
                      {r.provider}
                      {r.senderNumber ? ` · ${r.senderNumber}` : ""}
                    </div>
                  </Td>
                  <Td>
                    <span className="flex gap-1">
                      <StatusBadge kind="integration" status={r.status} />
                      {r.isDemo ? <Badge tone="warning">Demo</Badge> : null}
                    </span>
                  </Td>
                  <Td>
                    <StatusBadge kind="health" status={r.health} />
                  </Td>
                  <Td>{r.configComplete ? "Complete" : "Incomplete"}</Td>
                  <Td>{r.lastCheckedAt ? formatRelative(r.lastCheckedAt) : "Never"}</Td>
                </tr>
              ))}
            </TBody>
          </Table>
        ) : (
          <EmptyState icon={PlugZap} title="No provider accounts" description="Providers appear here once a client configures them." />
        )}
      </Card>
    </div>
  );
}
