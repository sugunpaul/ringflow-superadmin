import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LifeBuoy } from "lucide-react";
import { FilterBar, FilterSearch, FilterSelect } from "@/components/console/filters";
import { SampleBadge, StatusBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, ErrorState, PageLoading } from "@/components/ui/states";
import { Pagination, TBody, THead, Table, Td, Th } from "@/components/ui/table";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { TICKET_PRIORITIES, TICKET_STATUSES } from "@/lib/constants";
import { formatRelative } from "@/lib/dates";
import { pageQuery, rawQuery } from "@/lib/page-query";
import { listSuperAdmins, organizationOptions } from "@/lib/services/common";
import { listTickets } from "@/lib/services/support";
import { cn, formatNumber, titleCase } from "@/lib/utils";
import { listTicketsQuery } from "@/lib/validation/misc";

export const metadata: Metadata = { title: "Support tickets" };
const BASE = "/super-admin/support";

export default function Page(props: PageProps<"/super-admin/support">) {
  return (
    <Suspense fallback={<PageLoading label="Loading tickets…" />}>
      <Support searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Support({ searchParams }: { searchParams: PageProps<"/super-admin/support">["searchParams"] }) {
  const session = await requireSuperAdminPage();
  const [q, raw] = await Promise.all([pageQuery(listTicketsQuery, searchParams), rawQuery(searchParams)]);
  let result: Awaited<ReturnType<typeof listTickets>>;
  let owners: Awaited<ReturnType<typeof listSuperAdmins>>;
  let orgs: Awaited<ReturnType<typeof organizationOptions>>;
  try {
    [result, owners, orgs] = await Promise.all([listTickets(q, session.userId), listSuperAdmins(), organizationOptions()]);
  } catch (error) {
    console.error("[support]", error instanceof Error ? error.message : error);
    return <ErrorState />;
  }
  const filtered = Boolean(q.q || q.status || q.priority || q.org || q.assigned);
  const tabs = [{ value: "", label: "All" }, { value: "pending", label: "Pending" }, ...TICKET_STATUSES.map((s) => ({ value: s, label: titleCase(s) }))];
  const tabHref = (status: string) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(raw)) if (v && k !== "status" && k !== "page") p.set(k, v);
    if (status) p.set("status", status);
    const qs = p.toString();
    return qs ? `${BASE}?${qs}` : BASE;
  };
  const tabCount = (status: string) => (status === "" ? Object.values(result.counts).reduce((a, b) => a + b, 0) : status === "pending" ? (result.counts.open ?? 0) + (result.counts.in_progress ?? 0) : (result.counts[status] ?? 0));

  return (
    <div className="space-y-6">
      <PageHeader title="Support tickets" description="Tickets raised by clients from their workspace. Urgent and high priority first." />
      <nav aria-label="Ticket status" className="flex flex-wrap gap-2">
        {tabs.map((t) => {
          const active = (q.status ?? "") === t.value;
          return (
            <Link key={t.value || "all"} href={tabHref(t.value)} aria-current={active ? "page" : undefined} className={cn("rounded-full border px-3 py-1 text-xs font-semibold", active ? "border-navy bg-navy text-white" : "border-line bg-white hover:bg-navy-50")}>
              {t.label} <span className={active ? "text-white/70" : "text-navy/50"}>{formatNumber(tabCount(t.value))}</span>
            </Link>
          );
        })}
      </nav>
      <Card>
        <FilterBar basePath={BASE}>
          <FilterSearch value={q.q} placeholder="Subject or ticket number" />
          {q.status ? <input type="hidden" name="status" value={q.status} /> : null}
          <FilterSelect name="priority" label="Priority" value={q.priority} options={TICKET_PRIORITIES.map((p) => ({ value: p, label: titleCase(p) }))} />
          <FilterSelect name="org" label="Client" value={q.org} allLabel="All clients" options={orgs.map((o) => ({ value: o.id, label: o.isSample ? `${o.name} (sample)` : o.name }))} />
          <FilterSelect name="assigned" label="Assigned to" value={q.assigned} allLabel="Anyone" options={[{ value: "me", label: "Me" }, { value: "unassigned", label: "Unassigned" }, ...owners.map((o) => ({ value: o.id, label: o.fullName }))]} />
        </FilterBar>
        {result.rows.length ? (
          <>
            <Table caption="Support tickets">
              <THead>
                <Th>Ticket</Th>
                <Th>Client</Th>
                <Th>Priority</Th>
                <Th>Status</Th>
                <Th>Assigned</Th>
                <Th>Updated</Th>
              </THead>
              <TBody>
                {result.rows.map((t) => (
                  <tr key={t.id} className="hover:bg-navy-50/60">
                    <Td>
                      <Link href={`${BASE}/${t.id}`} className="font-semibold hover:underline">
                        #{t.number} {t.subject}
                      </Link>
                      <div className="text-xs text-navy/55">{titleCase(t.category)}</div>
                    </Td>
                    <Td>
                      <Link href={`/super-admin/clients/${t.organizationId}`} className="hover:underline">
                        {t.organizationName}
                      </Link>{" "}
                      {t.isSample ? <SampleBadge /> : null}
                    </Td>
                    <Td>
                      <StatusBadge kind="priority" status={t.priority} />
                    </Td>
                    <Td>
                      <StatusBadge kind="ticket" status={t.status} />
                    </Td>
                    <Td>{t.assignedToName ?? <span className="text-navy/50">Unassigned</span>}</Td>
                    <Td className="whitespace-nowrap">{formatRelative(t.updatedAt)}</Td>
                  </tr>
                ))}
              </TBody>
            </Table>
            <Pagination page={result.page} pageSize={result.pageSize} total={result.total} basePath={BASE} params={raw} />
          </>
        ) : (
          <EmptyState icon={LifeBuoy} title={filtered ? "No tickets match these filters" : "No support tickets"} action={filtered ? <ButtonLink href={BASE} variant="secondary">Clear filters</ButtonLink> : undefined} />
        )}
      </Card>
    </div>
  );
}
