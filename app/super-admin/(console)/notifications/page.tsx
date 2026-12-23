import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BellRing, CheckCircle2 } from "lucide-react";
import { ApiForm, FormField, SubmitButton } from "@/components/console/api-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, ErrorState, PageLoading } from "@/components/ui/states";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { formatDateTime } from "@/lib/dates";
import { listBroadcasts, getAlerts } from "@/lib/services/notifications";
import { organizationOptions, platformTimezone } from "@/lib/services/common";
import { cn, formatNumber } from "@/lib/utils";

export const metadata: Metadata = { title: "Notifications" };

const toneClasses: Record<string, string> = {
  critical: "border-red-200 bg-red-50",
  warning: "border-amber-200 bg-amber-50",
  info: "border-blue-200 bg-blue-50",
  neutral: "border-line bg-white",
  good: "border-teal-100 bg-teal-50",
};

export default function Page() {
  return (
    <Suspense fallback={<PageLoading label="Loading notifications…" />}>
      <Notifications />
    </Suspense>
  );
}

async function Notifications() {
  await requireSuperAdminPage();
  let alerts: Awaited<ReturnType<typeof getAlerts>>;
  let sent: Awaited<ReturnType<typeof listBroadcasts>>;
  let orgs: Awaited<ReturnType<typeof organizationOptions>>;
  let tz: string;
  try {
    [alerts, sent, orgs, tz] = await Promise.all([getAlerts(), listBroadcasts(), organizationOptions(), platformTimezone()]);
  } catch (error) {
    console.error("[notifications]", error instanceof Error ? error.message : error);
    return <ErrorState />;
  }
  return (
    <div className="space-y-6">
      <PageHeader title="Notifications" description="Items that need attention across the platform, and announcements sent to clients." />
      <section aria-labelledby="alerts-heading" className="space-y-3">
        <h2 id="alerts-heading" className="text-sm font-semibold tracking-wide text-navy/55 uppercase">
          Needs attention
        </h2>
        {alerts.length ? (
          <div className="grid gap-3 md:grid-cols-2">
            {alerts.map((a) => (
              <Link key={a.id} href={a.href} className={cn("block rounded-xl border p-4 transition hover:shadow-sm", toneClasses[a.tone] ?? toneClasses.neutral)}>
                <p className="flex items-center justify-between gap-3 font-semibold">
                  {a.title}
                  <span className="rounded-full bg-white/80 px-2 py-0.5 text-xs tabular-nums">{formatNumber(a.count)}</span>
                </p>
                <p className="mt-1 text-sm text-navy/70">{a.body}</p>
              </Link>
            ))}
          </div>
        ) : (
          <Card>
            <EmptyState icon={CheckCircle2} title="All clear" description="No overdue invoices, urgent tickets, overdue follow-ups or ending trials." />
          </Card>
        )}
      </section>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Send an announcement" description="Appears in the notification bell of the chosen client users." />
          <CardBody>
            <ApiForm action="/api/super-admin/notifications" successMessage="Announcement sent." resetOnSuccess confirm="Send this announcement now?">
              <FormField name="audience" id="audience" label="Send to">
                <Select
                  id="audience"
                  defaultValue="all_admins"
                  options={[
                    { value: "all_admins", label: "Client Admins of every active client" },
                    { value: "org_admins", label: "Client Admins of one organization" },
                    { value: "org_members", label: "Everyone in one organization" },
                  ]}
                />
              </FormField>
              <FormField name="organizationId" id="organizationId" label="Organization" optional hint="Required when sending to one organization.">
                <Select id="organizationId" placeholder="Choose…" options={orgs.map((o) => ({ value: o.id, label: o.isSample ? `${o.name} (sample)` : o.name }))} />
              </FormField>
              <FormField name="title" id="title" label="Title">
                <Input id="title" required maxLength={160} />
              </FormField>
              <FormField name="body" id="body" label="Message">
                <Textarea id="body" required maxLength={1000} />
              </FormField>
              <FormField name="link" id="link" label="Link in the workspace" optional hint="A path like /app/billing.">
                <Input id="link" maxLength={200} placeholder="/app/…" />
              </FormField>
              <SubmitButton pendingLabel="Sending…">Send announcement</SubmitButton>
            </ApiForm>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Sent announcements" />
          {sent.length ? (
            <ul className="divide-y divide-line">
              {sent.map((b) => (
                <li key={b.id} className="px-5 py-3">
                  <p className="font-semibold">{b.title}</p>
                  <p className="mt-0.5 text-sm text-navy/70">{b.body}</p>
                  <p className="mt-1 text-xs text-navy/55">
                    {formatDateTime(b.createdAt, tz)} · {b.sentByName} · {formatNumber(b.recipients)} recipients, {formatNumber(b.read)} read · {formatNumber(b.organizations)} organization{b.organizations === 1 ? "" : "s"}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={BellRing} title="No announcements sent yet" />
          )}
        </Card>
      </div>
    </div>
  );
}
