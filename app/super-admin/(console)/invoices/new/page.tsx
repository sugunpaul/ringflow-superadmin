import type { Metadata } from "next";
import { Suspense } from "react";
import { ApiForm, FormField, SubmitButton } from "@/components/console/api-form";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { ErrorState, PageLoading } from "@/components/ui/states";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { CURRENCIES } from "@/lib/constants";
import { calendar, organizationOptions } from "@/lib/services/common";
import { getPlatformSettings } from "@/lib/services/settings";
import { isObjectIdString } from "@/lib/db/ids";
import { rawQuery } from "@/lib/page-query";

export const metadata: Metadata = { title: "New invoice" };

export default function Page(props: PageProps<"/super-admin/invoices/new">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <NewInvoice searchParams={props.searchParams} />
    </Suspense>
  );
}

async function NewInvoice({ searchParams }: { searchParams: PageProps<"/super-admin/invoices/new">["searchParams"] }) {
  await requireSuperAdminPage();
  const raw = await rawQuery(searchParams);
  let orgs: Awaited<ReturnType<typeof organizationOptions>>;
  let cal: Awaited<ReturnType<typeof calendar>>;
  let currency: string;
  try {
    const [o, c, settings] = await Promise.all([organizationOptions(), calendar(), getPlatformSettings()]);
    orgs = o;
    cal = c;
    currency = settings.defaults.currency;
  } catch (error) {
    console.error("[invoices/new]", error instanceof Error ? error.message : error);
    return <ErrorState />;
  }
  const org = raw.org && isObjectIdString(raw.org) ? raw.org : "";
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="New invoice" description="For one-off charges such as setup fees or extra numbers. Recurring plan charges follow the client's subscription." />
      <Card>
        <CardBody>
          <ApiForm action="/api/super-admin/invoices" redirectTo="/super-admin/invoices/{id}">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField name="organizationId" id="organizationId" label="Client" className="sm:col-span-2">
                <Select id="organizationId" required defaultValue={org} placeholder="Choose a client…" options={orgs.map((o) => ({ value: o.id, label: o.isSample ? `${o.name} (sample)` : o.name }))} />
              </FormField>
              <FormField name="description" id="description" label="Description" className="sm:col-span-2">
                <Input id="description" required maxLength={200} placeholder="e.g. Additional phone number setup" />
              </FormField>
              <FormField name="amount" id="amount" label="Amount">
                <Input id="amount" name="amount:number" type="number" min={0.01} step="0.01" required />
              </FormField>
              <FormField name="currency" id="currency" label="Currency">
                <Select id="currency" defaultValue={currency} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
              </FormField>
              <FormField name="periodStart" id="periodStart" label="Period start">
                <Input id="periodStart" type="date" required defaultValue={cal.monthStart} />
              </FormField>
              <FormField name="periodEnd" id="periodEnd" label="Period end">
                <Input id="periodEnd" type="date" required defaultValue={cal.monthEnd} />
              </FormField>
              <FormField name="dueDate" id="dueDate" label="Due date" optional hint="Defaults to the platform's payment terms.">
                <Input id="dueDate" type="date" />
              </FormField>
              <FormField name="status" id="status" label="Create as">
                <Select id="status" defaultValue="open" options={[{ value: "open", label: "Open (issued)" }, { value: "draft", label: "Draft" }]} />
              </FormField>
              <FormField name="notes" id="notes" label="Notes" optional className="sm:col-span-2">
                <Textarea id="notes" maxLength={1000} />
              </FormField>
            </div>
            <div className="flex justify-end gap-3">
              <ButtonLink href="/super-admin/invoices" variant="ghost">
                Cancel
              </ButtonLink>
              <SubmitButton pendingLabel="Creating…">Create invoice</SubmitButton>
            </div>
          </ApiForm>
        </CardBody>
      </Card>
    </div>
  );
}
