import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Plus, Target } from "lucide-react";
import { FilterBar, FilterDate, FilterSearch, FilterSelect } from "@/components/console/filters";
import { LEAD_STATUS_OPTIONS } from "@/components/console/lead-fields";
import { SampleBadge, StatusBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, ErrorState, PageLoading } from "@/components/ui/states";
import { Pagination, TBody, THead, Table, Td, Th } from "@/components/ui/table";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { formatDate, formatDay } from "@/lib/dates";
import { pageQuery, rawQuery } from "@/lib/page-query";
import { listSuperAdmins, platformTimezone } from "@/lib/services/common";
import { listLeads } from "@/lib/services/leads";
import { cn, formatNumber, titleCase } from "@/lib/utils";
import { listLeadsQuery } from "@/lib/validation/leads";
import { LEAD_SOURCES } from "@/lib/constants";
import { ymdInTz } from "@/lib/dates";

export const metadata: Metadata = { title: "Leads" };
const BASE = "/super-admin/leads";

export default function Page(props: PageProps<"/super-admin/leads">) {
  return (
    <Suspense fallback={<PageLoading label="Loading leads…" />}>
      <Leads searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Leads({ searchParams }: { searchParams: PageProps<"/super-admin/leads">["searchParams"] }) {
  const session = await requireSuperAdminPage();
  const [q, raw] = await Promise.all([pageQuery(listLeadsQuery, searchParams), rawQuery(searchParams)]);
  let result: Awaited<ReturnType<typeof listLeads>>;
  let owners: Awaited<ReturnType<typeof listSuperAdmins>>;
  let tz: string;
  try {
    [result, owners, tz] = await Promise.all([listLeads(q, session.userId), listSuperAdmins(), platformTimezone()]);
  } catch (error) {
    console.error("[leads]", error instanceof Error ? error.message : error);
    return <ErrorState />;
  }
  const today = ymdInTz(new Date(), tz);
  const filtered = Boolean(q.q || q.status || q.source || q.assigned || q.followUp || q.from || q.to);
  const statusLink = (status?: string) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(raw)) if (v && k !== "status" && k !== "page") p.set(k, v);
    if (status) p.set("status", status);
    const qs = p.toString();
    return qs ? `${BASE}?${qs}` : BASE;
  };
  const total = Object.values(result.counts).reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Leads"
        description="Demo requests and enquiries from the RingFlow website, plus leads added by the sales team."
        actions={
          <ButtonLink href={`${BASE}/new`}>
            <Plus aria-hidden className="size-4" /> New lead
          </ButtonLink>
        }
      />
      <nav aria-label="Lead status" className="flex flex-wrap gap-2">
        {[{ value: "", label: "All" }, ...LEAD_STATUS_OPTIONS].map((o) => {
          const active = (q.status ?? "") === o.value;
          const count = o.value ? (result.counts[o.value] ?? 0) : total;
          return (
            <Link key={o.value || "all"} href={statusLink(o.value || undefined)} aria-current={active ? "page" : undefined} className={cn("rounded-full border px-3 py-1 text-xs font-semibold", active ? "border-navy bg-navy text-white" : "border-line bg-white hover:bg-navy-50")}>
              {o.label} <span className={active ? "text-white/70" : "text-navy/50"}>{formatNumber(count)}</span>
            </Link>
          );
        })}
      </nav>
      <Card>
        <FilterBar basePath={BASE}>
          <FilterSearch value={q.q} placeholder="Business, contact, email or phone" />
          {q.status ? <input type="hidden" name="status" value={q.status} /> : null}
          <FilterSelect name="source" label="Source" value={q.source} options={LEAD_SOURCES.map((s) => ({ value: s, label: titleCase(s) }))} />
          <FilterSelect name="assigned" label="Sales rep" value={q.assigned} allLabel="Anyone" options={[{ value: "me", label: "Me" }, { value: "unassigned", label: "Unassigned" }, ...owners.map((o) => ({ value: o.id, label: o.fullName }))]} />
          <FilterSelect name="followUp" label="Follow-up" value={q.followUp} allLabel="Any" options={[{ value: "overdue", label: "Overdue" }, { value: "today", label: "Today" }, { value: "upcoming", label: "Upcoming" }]} />
          <FilterDate name="from" label="Received from" value={q.from} />
          <FilterDate name="to" label="Received to" value={q.to} />
        </FilterBar>
        {result.rows.length ? (
          <>
            <Table caption="Leads">
              <THead>
                <Th>Lead</Th>
                <Th>Contact</Th>
                <Th>Source</Th>
                <Th>Status</Th>
                <Th>Sales rep</Th>
                <Th>Follow-up</Th>
                <Th>Received</Th>
              </THead>
              <TBody>
                {result.rows.map((l) => {
                  const overdue = l.followUpDate && l.followUpDate < today && !["converted", "lost"].includes(l.status);
                  return (
                    <tr key={l.id} className="hover:bg-navy-50/60">
                      <Td>
                        <Link href={`${BASE}/${l.id}`} className="font-semibold hover:underline">
                          {l.businessName ?? l.contactPerson}
                        </Link>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-navy/55">
                          {l.industry ?? "—"} {l.isSample ? <SampleBadge /> : null}
                        </div>
                      </Td>
                      <Td>
                        {l.contactPerson}
                        <div className="text-xs text-navy/55">{l.email}</div>
                      </Td>
                      <Td>{titleCase(l.source)}</Td>
                      <Td>
                        <StatusBadge kind="lead" status={l.status} />
                      </Td>
                      <Td>{l.assignedToName ?? <span className="text-navy/50">Unassigned</span>}</Td>
                      <Td className={cn("whitespace-nowrap", overdue && "font-semibold text-red-700")}>{l.followUpDate ? `${formatDay(l.followUpDate)}${overdue ? " (overdue)" : ""}` : "—"}</Td>
                      <Td className="whitespace-nowrap">{formatDate(l.createdAt, tz)}</Td>
                    </tr>
                  );
                })}
              </TBody>
            </Table>
            <Pagination page={result.page} pageSize={result.pageSize} total={result.total} basePath={BASE} params={raw} />
          </>
        ) : (
          <EmptyState
            icon={Target}
            title={filtered ? "No leads match these filters" : "No leads yet"}
            description={filtered ? "Try a different search or clear the filters." : "Website demo requests appear here automatically."}
            action={filtered ? <ButtonLink href={BASE} variant="secondary">Clear filters</ButtonLink> : undefined}
          />
        )}
      </Card>
    </div>
  );
}
