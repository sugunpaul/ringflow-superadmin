import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ApiForm, SubmitButton } from "@/components/console/api-form";
import { PlanFields } from "@/components/console/plan-fields";
import { SampleBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { ErrorState, PageLoading } from "@/components/ui/states";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { isNotFound, routeId } from "@/lib/page-query";
import { getPlan, type PlanRow } from "@/lib/services/plans";

export const metadata: Metadata = { title: "Edit plan" };

export default function Page(props: PageProps<"/super-admin/plans/[id]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <EditPlan params={props.params} />
    </Suspense>
  );
}

async function EditPlan({ params }: { params: Promise<{ id: string }> }) {
  await requireSuperAdminPage();
  const id = await routeId(params);
  let plan: PlanRow;
  try {
    plan = await getPlan(id);
  } catch (error) {
    if (isNotFound(error)) notFound();
    console.error("[plans/edit]", error instanceof Error ? error.message : error);
    return <ErrorState />;
  }
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title={`Edit ${plan.name}`}
        description={
          <span className="flex items-center gap-2">
            Code <code className="rounded bg-navy-50 px-1">{plan.code}</code> {plan.isSample ? <SampleBadge /> : null}
          </span>
        }
      />
      <Card>
        <CardBody>
          <ApiForm action={`/api/super-admin/plans/${plan.id}`} method="PATCH" redirectTo="/super-admin/plans" confirm="Save changes to this plan? New assignments will use the new terms.">
            <PlanFields plan={plan} />
            <div className="flex justify-end gap-3">
              <ButtonLink href="/super-admin/plans" variant="ghost">
                Cancel
              </ButtonLink>
              <SubmitButton pendingLabel="Saving…">Save plan</SubmitButton>
            </div>
          </ApiForm>
        </CardBody>
      </Card>
    </div>
  );
}
