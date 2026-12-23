import type { Metadata } from "next";
import { Suspense } from "react";
import { ApiForm, SubmitButton } from "@/components/console/api-form";
import { LeadFields } from "@/components/console/lead-fields";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { ErrorState, PageLoading } from "@/components/ui/states";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { listSuperAdmins } from "@/lib/services/common";

export const metadata: Metadata = { title: "New lead" };

export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <NewLead />
    </Suspense>
  );
}

async function NewLead() {
  const session = await requireSuperAdminPage();
  let owners: Awaited<ReturnType<typeof listSuperAdmins>>;
  try {
    owners = await listSuperAdmins();
  } catch (error) {
    console.error("[leads/new]", error instanceof Error ? error.message : error);
    return <ErrorState />;
  }
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="New lead" description="Add a lead from a call, event or referral." />
      <Card>
        <CardBody>
          <ApiForm action="/api/super-admin/leads" redirectTo="/super-admin/leads/{id}">
            <LeadFields owners={owners} lead={{ assignedTo: session.user.id }} />
            <div className="flex justify-end gap-3">
              <ButtonLink href="/super-admin/leads" variant="ghost">
                Cancel
              </ButtonLink>
              <SubmitButton pendingLabel="Saving…">Create lead</SubmitButton>
            </div>
          </ApiForm>
        </CardBody>
      </Card>
    </div>
  );
}
