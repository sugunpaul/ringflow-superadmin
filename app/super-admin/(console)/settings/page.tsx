import type { Metadata } from "next";
import { Suspense } from "react";
import { ApiForm, FormField, SubmitButton } from "@/components/console/api-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Checkbox, Input, Select } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { ErrorState, PageLoading } from "@/components/ui/states";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { CURRENCIES } from "@/lib/constants";
import { formatDateTime } from "@/lib/dates";
import { listPlans, type PlanRow } from "@/lib/services/plans";
import { getPlatformSettings, type PlatformSettingsValues } from "@/lib/services/settings";

export const metadata: Metadata = { title: "Platform settings" };

const TIMEZONES = ["Europe/London", "Europe/Dublin", "Europe/Paris", "Asia/Kolkata", "Asia/Dubai", "America/New_York", "America/Los_Angeles", "Australia/Sydney", "UTC"];

export default function Page() {
  return (
    <Suspense fallback={<PageLoading label="Loading settings…" />}>
      <Settings />
    </Suspense>
  );
}

async function Settings() {
  await requireSuperAdminPage();
  let settings: PlatformSettingsValues;
  let plans: PlanRow[];
  try {
    [settings, plans] = await Promise.all([getPlatformSettings(), listPlans({ activeOnly: true })]);
  } catch (error) {
    console.error("[settings]", error instanceof Error ? error.message : error);
    return <ErrorState />;
  }
  const { platform, branding, defaults, notifications, security, config } = settings;
  const timezones = TIMEZONES.includes(platform.timezone) ? TIMEZONES : [platform.timezone, ...TIMEZONES];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title="Platform settings" description={settings.updatedAt ? `Last changed ${formatDateTime(settings.updatedAt, platform.timezone)}. Every change is recorded in the audit log.` : "Every change is recorded in the audit log."} />
      <ApiForm action="/api/super-admin/settings" method="PUT" successMessage="Settings saved." confirm="Save platform settings?">
        <Card>
          <CardHeader title="Platform" />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <FormField name="platform.name" id="platform-name" label="Platform name">
              <Input id="platform-name" name="platform.name" required maxLength={80} defaultValue={platform.name} />
            </FormField>
            <FormField name="platform.timezone" id="platform-timezone" label="Reporting timezone" hint="Used for dashboard dates and month boundaries.">
              <Select id="platform-timezone" name="platform.timezone" defaultValue={platform.timezone} options={timezones.map((t) => ({ value: t, label: t }))} />
            </FormField>
            <FormField name="platform.supportEmail" id="platform-supportEmail" label="Support email" optional>
              <Input id="platform-supportEmail" name="platform.supportEmail" type="email" defaultValue={platform.supportEmail ?? ""} />
            </FormField>
            <FormField name="platform.supportPhone" id="platform-supportPhone" label="Support phone" optional>
              <Input id="platform-supportPhone" name="platform.supportPhone" maxLength={40} defaultValue={platform.supportPhone ?? ""} />
            </FormField>
            <FormField name="platform.website" id="platform-website" label="Website" optional>
              <Input id="platform-website" name="platform.website" type="url" placeholder="https://" defaultValue={platform.website ?? ""} />
            </FormField>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Branding" description="Stored for emails and client-facing pages." />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <FormField name="branding.primaryColor" id="branding-primaryColor" label="Primary color">
              <Input id="branding-primaryColor" name="branding.primaryColor" type="color" className="h-10 w-24 p-1" defaultValue={branding.primaryColor} />
            </FormField>
            <FormField name="branding.accentColor" id="branding-accentColor" label="Accent color">
              <Input id="branding-accentColor" name="branding.accentColor" type="color" className="h-10 w-24 p-1" defaultValue={branding.accentColor} />
            </FormField>
            <FormField name="branding.logoUrl" id="branding-logoUrl" label="Logo URL" optional>
              <Input id="branding-logoUrl" name="branding.logoUrl" type="url" placeholder="https://" defaultValue={branding.logoUrl ?? ""} />
            </FormField>
            <FormField name="branding.emailFooter" id="branding-emailFooter" label="Email footer" optional>
              <Input id="branding-emailFooter" name="branding.emailFooter" maxLength={300} defaultValue={branding.emailFooter ?? ""} />
            </FormField>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Defaults for new clients" />
          <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <FormField name="defaults.planCode" id="defaults-planCode" label="Default plan" optional>
              <Select id="defaults-planCode" name="defaults.planCode" placeholder="None" defaultValue={defaults.planCode ?? ""} options={plans.map((p) => ({ value: p.code, label: p.name }))} />
            </FormField>
            <FormField name="defaults.billingInterval" id="defaults-billingInterval" label="Billing interval">
              <Select id="defaults-billingInterval" name="defaults.billingInterval" defaultValue={defaults.billingInterval} options={[{ value: "month", label: "Monthly" }, { value: "year", label: "Yearly" }]} />
            </FormField>
            <FormField name="defaults.currency" id="defaults-currency" label="Currency">
              <Select id="defaults-currency" name="defaults.currency" defaultValue={defaults.currency} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
            </FormField>
            <FormField name="defaults.trialDays" id="defaults-trialDays" label="Trial days">
              <Input id="defaults-trialDays" name="defaults.trialDays:number" type="number" min={0} max={90} defaultValue={defaults.trialDays} />
            </FormField>
            <FormField name="defaults.invoiceDueDays" id="defaults-invoiceDueDays" label="Invoice due (days)">
              <Input id="defaults-invoiceDueDays" name="defaults.invoiceDueDays:number" type="number" min={0} max={120} defaultValue={defaults.invoiceDueDays} />
            </FormField>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Super Admin security" description="Applied to Super Admin sign-ins and sessions." />
          <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <FormField name="security.sessionHours" id="security-sessionHours" label="Session length (hours)">
              <Input id="security-sessionHours" name="security.sessionHours:number" type="number" min={1} max={24} defaultValue={security.sessionHours} />
            </FormField>
            <FormField name="security.idleTimeoutMinutes" id="security-idleTimeoutMinutes" label="Idle timeout (minutes)">
              <Input id="security-idleTimeoutMinutes" name="security.idleTimeoutMinutes:number" type="number" min={5} max={240} defaultValue={security.idleTimeoutMinutes} />
            </FormField>
            <FormField name="security.maxLoginAttempts" id="security-maxLoginAttempts" label="Sign-in attempts / 15 min">
              <Input id="security-maxLoginAttempts" name="security.maxLoginAttempts:number" type="number" min={3} max={50} defaultValue={security.maxLoginAttempts} />
            </FormField>
            <FormField name="security.passwordMinLength" id="security-passwordMinLength" label="Minimum password length">
              <Input id="security-passwordMinLength" name="security.passwordMinLength:number" type="number" min={12} max={128} defaultValue={security.passwordMinLength} />
            </FormField>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Notifications" description="Preferences are stored now; email delivery for these events is not yet wired up." />
          <CardBody className="space-y-2">
            <Checkbox id="n-lead" name="notifications.emailOnNewLead:bool" defaultChecked={notifications.emailOnNewLead} label="Email on new lead" />
            <Checkbox id="n-ticket" name="notifications.emailOnNewTicket:bool" defaultChecked={notifications.emailOnNewTicket} label="Email on new support ticket" />
            <Checkbox id="n-payment" name="notifications.emailOnFailedPayment:bool" defaultChecked={notifications.emailOnFailedPayment} label="Email on failed payment" />
            <FormField name="notifications.alertEmail" id="notifications-alertEmail" label="Alert email" optional className="max-w-sm">
              <Input id="notifications-alertEmail" name="notifications.alertEmail" type="email" defaultValue={notifications.alertEmail ?? ""} />
            </FormField>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Platform configuration" description="Stored for the client applications to read. They don't enforce these flags yet." />
          <CardBody className="space-y-2">
            <Checkbox id="c-maintenance" name="config.maintenanceMode:bool" defaultChecked={config.maintenanceMode} label="Maintenance mode" description="Intended to show a maintenance notice in the client workspace." />
            <Checkbox id="c-signups" name="config.allowClientSignups:bool" defaultChecked={config.allowClientSignups} label="Allow client self sign-up" description="Client organizations are created by Super Admins only while this is off." />
          </CardBody>
        </Card>

        <div className="flex justify-end">
          <SubmitButton pendingLabel="Saving…">Save settings</SubmitButton>
        </div>
      </ApiForm>
    </div>
  );
}
