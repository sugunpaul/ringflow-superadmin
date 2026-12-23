import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ScrollText } from "lucide-react";
import { FilterBar, FilterDate, FilterSearch, FilterSelect } from "@/components/console/filters";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, ErrorState, PageLoading } from "@/components/ui/states";
import { Pagination, TBody, THead, Table, Td, Th } from "@/components/ui/table";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { formatDateTime } from "@/lib/dates";
import { pageQuery, rawQuery } from "@/lib/page-query";
import { listAuditLogs } from "@/lib/services/audit-log";
import { organizationOptions, platformTimezone } from "@/lib/services/common";
import { listAuditQuery } from "@/lib/validation/misc";

export const metadata: Metadata = { title: "Audit logs" };
const BASE = "/super-admin/audit-logs";

export default function Page(props: PageProps<"/super-admin/audit-logs">) {
  return (
    <Suspense fallback={<PageLoading label="Loading audit logs…" />}>
      <AuditLogs searchParams={props.searchParams} />
    </Suspense>
  );
}

async function AuditLogs({ searchParams }: { searchParams: PageProps<"/super-admin/audit-logs">["searchParams"] }) {
  await requireSuperAdminPage();
  const [q, raw] = await Promise.all([pageQuery(listAuditQuery, searchParams), rawQuery(searchParams)]);
  let result: Awaited<ReturnType<typeof listAuditLogs>>;
  let orgs: Awaited<ReturnType<typeof organizationOptions>>;
  let tz: string;
  try {
    [result, orgs, tz] = await Promise.all([listAuditLogs(q), organizationOptions(), platformTimezone()]);
  } catch (error) {
    console.error("[audit-logs]", error instanceof Error ? error.message : error);
    return <ErrorState />;
  }
  const filtered = Boolean(q.q || q.scope || q.org || q.actor || q.from || q.to);

  return (
    <div className="space-y-6">
      <PageHeader title="Audit logs" description="Read-only record of sign-ins and every sensitive change, by Super Admins and client users. Entries can't be edited or deleted here." />
      <Card>
        <FilterBar basePath={BASE}>
          <FilterSearch value={q.q} placeholder="Action or summary" />
          <FilterSelect name="scope" label="Scope" value={q.scope} options={[{ value: "platform", label: "Platform" }, { value: "organization", label: "Client organizations" }]} />
          <FilterSelect name="org" label="Client" value={q.org} allLabel="All clients" options={orgs.map((o) => ({ value: o.id, label: o.isSample ? `${o.name} (sample)` : o.name }))} />
          <FilterSelect name="actor" label="Actor" value={q.actor} allLabel="Anyone" options={[{ value: "super_admin", label: "Super Admins" }, { value: "client", label: "Client users" }]} />
          <FilterDate name="from" label="From" value={q.from} />
          <FilterDate name="to" label="To" value={q.to} />
        </FilterBar>
        {result.rows.length ? (
          <>
            <Table caption="Audit log entries">
              <THead>
                <Th>When</Th>
                <Th>Actor</Th>
                <Th>Action</Th>
                <Th>Summary</Th>
                <Th>Client</Th>
                <Th>IP</Th>
              </THead>
              <TBody>
                {result.rows.map((r) => (
                  <tr key={`${r.scope}-${r.id}`}>
                    <Td className="whitespace-nowrap">{formatDateTime(r.createdAt, tz)}</Td>
                    <Td>
                      {r.actorName}
                      <div className="text-xs text-navy/55">{r.actorType === "super_admin" ? "Super Admin" : r.actorType === "system" ? "System" : "Client user"}{r.actorEmail ? ` · ${r.actorEmail}` : ""}</div>
                    </Td>
                    <Td>
                      <code className="text-xs">{r.action}</code>
                      <div className="mt-0.5">
                        <Badge tone={r.scope === "platform" ? "info" : "neutral"} icon={null}>
                          {r.scope === "platform" ? "Platform" : "Organization"}
                        </Badge>
                      </div>
                    </Td>
                    <Td className="max-w-md">{r.summary}</Td>
                    <Td>{r.organizationId ? <Link href={`/super-admin/clients/${r.organizationId}`} className="hover:underline">{r.organizationName ?? "—"}</Link> : "—"}</Td>
                    <Td className="text-xs tabular-nums">{r.ip ?? "—"}</Td>
                  </tr>
                ))}
              </TBody>
            </Table>
            <Pagination page={result.page} pageSize={result.pageSize} total={result.total} basePath={BASE} params={raw} />
          </>
        ) : (
          <EmptyState icon={ScrollText} title={filtered ? "No entries match these filters" : "No audit entries yet"} action={filtered ? <ButtonLink href={BASE} variant="secondary">Clear filters</ButtonLink> : undefined} />
        )}
      </Card>
    </div>
  );
}
