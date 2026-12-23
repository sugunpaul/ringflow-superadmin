import type { Metadata } from "next";
import { Suspense } from "react";
import { CreditCard } from "lucide-react";
import { ApiForm, FormField, SubmitButton } from "@/components/console/api-form";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Checkbox, Input, Select } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, ErrorState, PageLoading } from "@/components/ui/states";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { INDUSTRIES } from "@/lib/constants";
import { listPlans } from "@/lib/services/plans";
import { formatMoney } from "@/lib/utils";

export const metadata: Metadata = { title: "New client" };

export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <NewClient />
    </Suspense>
  );
}

const TIMEZONES = ["Europe/London", "Europe/Dublin", "Europe/Paris", "Asia/Kolkata", "Asia/Dubai", "America/New_York", "America/Los_Angeles", "Australia/Sydney", "UTC"];

async function NewClient() {
  await requireSuperAdminPage();
  let plans: Awaited<ReturnType<typeof listPlans>>;
  try {
    plans = await listPlans({ activeOnly: true });
  } catch (error) {
    console.error("[clients/new]", error instanceof Error ? error.message : error);
    return <ErrorState />;
  }
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="New client" description="Creates the organization, its Client Admin, settings, subscription and onboarding in one step. If any part fails, nothing is saved." />
      {!plans.length ? (
        <Card>
          <EmptyState icon={CreditCard} title="No active plans" description="Create or activate a plan before adding a client." action={<ButtonLink href="/super-admin/plans">Plans & pricing</ButtonLink>} />
        </Card>
      ) : (
        <ApiForm action="/api/super-admin/clients" redirectTo="/super-admin/clients/{organizationId}?created=1">
          <Card>
            <CardHeader title="Organization" />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              <FormField name="organizationName" id="organizationName" label="Organization name" className="sm:col-span-2">
                <Input id="organizationName" required maxLength={200} />
              </FormField>
              <FormField name="industry" id="industry" label="Industry" optional>
                <Select id="industry" placeholder="Choose…" options={INDUSTRIES.map((i) => ({ value: i, label: i }))} />
              </FormField>
              <FormField name="country" id="country" label="Country" optional>
                <Input id="country" maxLength={80} />
              </FormField>
              <FormField name="timezone" id="timezone" label="Timezone">
                <Select id="timezone" defaultValue="Europe/London" options={TIMEZONES.map((t) => ({ value: t, label: t }))} />
              </FormField>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Client Admin" description="The primary contact. They receive an invitation and choose their own password; you never see or set it." />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              <FormField name="contactName" id="contactName" label="Full name">
                <Input id="contactName" required maxLength={120} autoComplete="off" />
              </FormField>
              <FormField name="jobTitle" id="jobTitle" label="Job title" optional>
                <Input id="jobTitle" maxLength={80} />
              </FormField>
              <FormField name="contactEmail" id="contactEmail" label="Email">
                <Input id="contactEmail" type="email" required autoComplete="off" />
              </FormField>
              <FormField name="contactPhone" id="contactPhone" label="Phone" optional hint="International format, e.g. +44 20 7946 0000">
                <Input id="contactPhone" type="tel" />
              </FormField>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Subscription" />
            <CardBody className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField name="planId" id="planId" label="Plan">
                  <Select id="planId" required options={plans.map((p) => ({ value: p.id, label: `${p.name}${p.isSample ? " (sample)" : ""} · ${formatMoney(p.monthlyPrice, p.currency)}/mo · ${formatMoney(p.yearlyPrice, p.currency)}/yr` }))} />
                </FormField>
                <FormField name="billingInterval" id="billingInterval" label="Billing">
                  <Select id="billingInterval" defaultValue="month" options={[{ value: "month", label: "Monthly" }, { value: "year", label: "Yearly" }]} />
                </FormField>
              </div>
              <Checkbox id="startTrial" name="startTrial:bool" defaultChecked label="Start with the plan's free trial" description="Uses the trial length configured on the plan (or the platform default)." />
              <Checkbox id="sendInvite" name="sendInvite:bool" defaultChecked label="Email the invitation now" description="You can resend it later from the client page." />
            </CardBody>
          </Card>
          <div className="flex justify-end gap-3">
            <ButtonLink href="/super-admin/clients" variant="ghost">
              Cancel
            </ButtonLink>
            <SubmitButton pendingLabel="Creating…">Create client</SubmitButton>
          </div>
        </ApiForm>
      )}
    </div>
  );
}
