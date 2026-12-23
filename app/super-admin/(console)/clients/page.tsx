import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Building2, Plus } from "lucide-react";
import { FilterBar, FilterDate, FilterSearch, FilterSelect, SortHeader } from "@/components/console/filters";
import { SampleBadge, StatusBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, ErrorState, PageLoading } from "@/components/ui/states";
import { Pagination, TBody, THead, Table, Td, Th } from "@/components/ui/table";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { formatDate } from "@/lib/dates";
import { pageQuery, rawQuery } from "@/lib/page-query";
import { listClients } from "@/lib/services/clients";
import { platformTimezone } from "@/lib/services/common";
import { listPlans } from "@/lib/services/plans";
import { formatNumber } from "@/lib/utils";
import { listClientsQuery } from "@/lib/validation/clients";

export const metadata: Metadata = { title: "Clients" };
const BASE = "/super-admin/clients";

export default function Page(props: PageProps<"/super-admin/clients">) {
  return (
    <Suspense fallback={<PageLoading label="Loading clients…" />}>
      <Clients searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Clients({ searchParams }: { searchParams: PageProps<"/super-admin/clients">["searchParams"] }) {
  await requireSuperAdminPage();
  const [q, raw] = await Promise.all([pageQuery(listClientsQuery, searchParams), rawQuery(searchParams)]);
  let result: Awaited<ReturnType<typeof listClients>>;
  let plans: Awaited<ReturnType<typeof listPlans>>;
  let tz: string;
  try {
    [result, plans, tz] = await Promise.all([listClients(q), listPlans(), platformTimezone()]);
  } catch (error) {
    console.error("[clients]", error instanceof Error ? error.message : error);
    return <ErrorState />;
  }
  const params = { ...raw, sort: q.sort, dir: q.dir };
  const filtered = Boolean(q.q || q.plan || q.status || q.from || q.to || q.sample);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clients"
        description={`${formatNumber(result.total)} organization${result.total === 1 ? "" : "s"}${filtered ? " match these filters" : ""}`}
        actions={
          <ButtonLink href={`${BASE}/new`}>
            <Plus aria-hidden className="size-4" /> New client
          </ButtonLink>
        }
      />
      <Card>
        <FilterBar basePath={BASE}>
          <FilterSearch value={q.q} placeholder="Organization, contact, email or phone" />
          <FilterSelect name="plan" label="Plan" value={q.plan} allLabel="All plans" options={plans.map((p) => ({ value: p.code, label: p.name }))} />
          <FilterSelect
            name="status"
            label="Status"
            value={q.status}
            options={[
              { value: "active", label: "Active" },
              { value: "trial", label: "Trial" },
              { value: "suspended", label: "Suspended" },
            ]}
          />
          <FilterDate name="from" label="Registered from" value={q.from} />
          <FilterDate name="to" label="Registered to" value={q.to} />
          <FilterSelect name="sample" label="Sample data" value={q.sample} allLabel="Include" options={[{ value: "exclude", label: "Exclude" }, { value: "only", label: "Only sample" }]} />
          {q.sort !== "createdAt" ? <input type="hidden" name="sort" value={q.sort} /> : null}
          {q.dir !== "desc" ? <input type="hidden" name="dir" value={q.dir} /> : null}
        </FilterBar>
        {result.rows.length ? (
          <>
            <Table caption="Clients">
              <THead>
                  <SortHeader label="Organization" column="name" basePath={BASE} params={params} />
                  <Th>Primary contact</Th>
                  <Th>Email</Th>
                  <Th>Phone</Th>
                  <SortHeader label="Plan" column="plan" basePath={BASE} params={params} />
                  <SortHeader label="Status" column="status" basePath={BASE} params={params} />
                  <SortHeader label="Registered" column="createdAt" basePath={BASE} params={params} />
                  <SortHeader label="Usage this month" column="usage" basePath={BASE} params={params} className="text-right" />
                  <Th className="text-right">Actions</Th>
              </THead>
              <TBody>
                {result.rows.map((c) => (
                  <tr key={c.id} className="hover:bg-navy-50/60">
                    <Td>
                      <Link href={`${BASE}/${c.id}`} className="font-semibold hover:underline">
                        {c.name}
                      </Link>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-navy/55">
                        {c.industry ?? "—"}
                        {c.isSample ? <SampleBadge /> : null}
                      </div>
                    </Td>
                    <Td>{c.contact.name ?? "—"}</Td>
                    <Td className="max-w-56 truncate">{c.contact.email ? <a href={`mailto:${c.contact.email}`} className="hover:underline">{c.contact.email}</a> : "—"}</Td>
                    <Td className="whitespace-nowrap">{c.contact.phone ?? "—"}</Td>
                    <Td>
                      {c.plan.name ?? "No plan"}
                      {c.plan.status && c.plan.status !== "active" ? (
                        <div className="mt-0.5">
                          <StatusBadge kind="subscription" status={c.plan.status} />
                        </div>
                      ) : null}
                    </Td>
                    <Td>
                      <StatusBadge kind="account" status={c.accountStatus} />
                    </Td>
                    <Td className="whitespace-nowrap">{formatDate(c.createdAt, tz)}</Td>
                    <Td className="text-right whitespace-nowrap tabular-nums">
                      {formatNumber(c.usage.callMinutes)} min
                      <div className="text-xs text-navy/55">{formatNumber(c.usage.messages)} messages</div>
                    </Td>
                    <Td className="text-right whitespace-nowrap">
                      <Link href={`${BASE}/${c.id}`} className="text-sm font-semibold text-teal-700 hover:underline">
                        Manage
                      </Link>
                    </Td>
                  </tr>
                ))}
              </TBody>
            </Table>
            <Pagination page={result.page} pageSize={result.pageSize} total={result.total} basePath={BASE} params={params} />
          </>
        ) : (
          <EmptyState
            icon={Building2}
            title={filtered ? "No clients match these filters" : "No clients yet"}
            description={filtered ? "Try a different search or clear the filters." : "Create the first client organization to get started."}
            action={filtered ? <ButtonLink href={BASE} variant="secondary">Clear filters</ButtonLink> : <ButtonLink href={`${BASE}/new`}>New client</ButtonLink>}
          />
        )}
      </Card>
    </div>
  );
}
