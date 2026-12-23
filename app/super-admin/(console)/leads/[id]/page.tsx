import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ApiForm, SubmitButton } from "@/components/console/api-form";
import { LeadFields } from "@/components/console/lead-fields";
import { SampleBadge, StatusBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader, DetailList } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { ErrorState, PageLoading } from "@/components/ui/states";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { formatDateTime } from "@/lib/dates";
import { isNotFound, routeId } from "@/lib/page-query";
import { listSuperAdmins, platformTimezone } from "@/lib/services/common";
import { getLead, type LeadRow } from "@/lib/services/leads";
import { titleCase } from "@/lib/utils";

export const metadata: Metadata = { title: "Lead" };

export default function Page(props: PageProps<"/super-admin/leads/[id]">) {
  return (
    <Suspense fallback={<PageLoading label="Loading lead…" />}>
      <Lead params={props.params} />
    </Suspense>
  );
}

async function Lead({ params }: { params: Promise<{ id: string }> }) {
  await requireSuperAdminPage();
  const id = await routeId(params);
  let lead: LeadRow;
  let owners: Awaited<ReturnType<typeof listSuperAdmins>>;
  let tz: string;
  try {
    [lead, owners, tz] = await Promise.all([getLead(id), listSuperAdmins(), platformTimezone()]);
  } catch (error) {
    if (isNotFound(error)) notFound();
    console.error("[leads/detail]", error instanceof Error ? error.message : error);
    return <ErrorState />;
  }
  return (
    <div className="space-y-6">
      <PageHeader
        title={lead.businessName ?? lead.contactPerson}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge kind="lead" status={lead.status} />
            {lead.isSample ? <SampleBadge /> : null}
            <span>
              {titleCase(lead.source)} · received {formatDateTime(lead.createdAt, tz)}
            </span>
          </span>
        }
        actions={
          lead.status === "qualified" || lead.status === "proposal_sent" ? (
            <ButtonLink href="/super-admin/clients/new" variant="secondary" size="sm">
              Create client
            </ButtonLink>
          ) : null
        }
      />
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Lead details" description="Status changes and reassignments are recorded in the audit log." />
          <CardBody>
            <ApiForm action={`/api/super-admin/leads/${lead.id}`} method="PATCH" successMessage="Lead saved.">
              <LeadFields owners={owners} lead={lead} />
              <div className="flex justify-end">
                <SubmitButton pendingLabel="Saving…">Save lead</SubmitButton>
              </div>
            </ApiForm>
          </CardBody>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Summary" />
            <CardBody>
              <DetailList
                items={[
                  { label: "Sales rep", value: lead.assignedToName ?? "Unassigned" },
                  { label: "Email", value: <a href={`mailto:${lead.email}`} className="hover:underline">{lead.email}</a> },
                  { label: "Phone", value: lead.phone ?? "—" },
                  { label: "Preferred contact", value: lead.preferredContactMethod ? titleCase(lead.preferredContactMethod) : "—" },
                  { label: "Last updated", value: formatDateTime(lead.updatedAt, tz) },
                ]}
              />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Status history" />
            <ol className="divide-y divide-line">
              {[...lead.statusHistory].reverse().map((h, i) => (
                <li key={`${h.at}-${i}`} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                  <StatusBadge kind="lead" status={h.status} />
                  <span className="text-xs text-navy/55">{formatDateTime(h.at, tz)}</span>
                </li>
              ))}
              {!lead.statusHistory.length ? <li className="px-5 py-3 text-sm text-navy/60">No changes yet.</li> : null}
            </ol>
          </Card>
        </div>
      </div>
    </div>
  );
}
