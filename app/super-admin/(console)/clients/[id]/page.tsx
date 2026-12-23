import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CheckCircle2, Circle, Mail, MessageCircle, Phone, PlugZap } from "lucide-react";
import { ApiForm, FormField, SubmitButton } from "@/components/console/api-form";
import { Badge, SampleBadge, StatusBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader, DetailList, StatCard, UsageMeter } from "@/components/ui/card";
import { FormAlert, Input, Select, Textarea } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, ErrorState, PageLoading } from "@/components/ui/states";
import { TBody, THead, Table, Td, Th } from "@/components/ui/table";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { INDUSTRIES, PLAN_FEATURES } from "@/lib/constants";
import { formatDate, formatDateTime, formatDay, formatRelative } from "@/lib/dates";
import { isNotFound, rawQuery, routeId } from "@/lib/page-query";
import { getClientDetail, type ClientDetail } from "@/lib/services/clients";
import { listPlans, type PlanRow } from "@/lib/services/plans";
import { formatDuration, formatMoney, formatNumber, titleCase } from "@/lib/utils";

export const metadata: Metadata = { title: "Client" };

export default function Page(props: PageProps<"/super-admin/clients/[id]">) {
  return (
    <Suspense fallback={<PageLoading label="Loading client…" />}>
      <ClientPage params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

type Rec = Record<string, unknown>;
const s = (o: Rec | null | undefined, k: string): string | null => (o && typeof o[k] === "string" ? (o[k] as string) : null);
const n = (o: Rec | null | undefined, k: string): number => (o && typeof o[k] === "number" ? (o[k] as number) : 0);
const b = (o: Rec | null | undefined, k: string): boolean => Boolean(o?.[k]);

async function ClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: PageProps<"/super-admin/clients/[id]">["searchParams"] }) {
  await requireSuperAdminPage();
  const id = await routeId(params);
  const raw = await rawQuery(searchParams);
  let detail: ClientDetail;
  let plans: PlanRow[];
  try {
    [detail, plans] = await Promise.all([getClientDetail(id), listPlans({ activeOnly: true })]);
  } catch (error) {
    if (isNotFound(error)) notFound();
    console.error("[clients/detail]", error instanceof Error ? error.message : error);
    return <ErrorState />;
  }
  const org = detail.organization as Rec & { status: string };
  const invoices = detail.invoices as (Rec & { paid: number })[];
  const activity = detail.activity as (Rec & { actorName: string })[];
  const orgId = id.toHexString();
  const api = `/api/super-admin/clients/${orgId}`;
  const tz = detail.timezone;
  const contact = (org.primaryContact ?? {}) as Rec;
  const sub = detail.subscription;
  const suspended = org.status === "suspended";
  const isSample = b(org, "isSample");

  return (
    <div className="space-y-6">
      <PageHeader
        title={s(org, "name") ?? "Client"}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge kind="account" status={suspended ? "suspended" : sub?.status === "trialing" ? "trial" : "active"} />
            {isSample ? <SampleBadge /> : null}
            <span>
              {s(org, "industry") ?? "No industry"} · registered {formatDate(String(org.createdAt), tz)} · {s(org, "slug")}
            </span>
          </span>
        }
        actions={
          <>
            <ButtonLink href={`/super-admin/audit-logs?org=${orgId}`} variant="secondary" size="sm">
              Audit log
            </ButtonLink>
            <ButtonLink href={`/super-admin/invoices/new?org=${orgId}`} variant="secondary" size="sm">
              New invoice
            </ButtonLink>
          </>
        }
      />
      {raw.created ? <FormAlert tone="success">Client created. {detail.clientAdmin?.status === "invited" ? "The Client Admin has been invited to choose their password." : ""}</FormAlert> : null}
      {isSample ? <FormAlert tone="info">This is a SAMPLE DATA organization created by the demo seed. Its integrations are demo-only and never connect to a live provider.</FormAlert> : null}
      {suspended ? (
        <FormAlert tone="error">
          Suspended {org.statusChangedAt ? formatRelative(String(org.statusChangedAt)) : ""}
          {s(org, "statusReason") ? `: ${s(org, "statusReason")}` : ""}. The RingFlow access checks refuse this organization; the client workspace app must also enforce suspension before users are fully locked out.
        </FormAlert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Calls (30 days)" value={formatNumber(detail.usage30d.calls)} icon={Phone} hint={`${formatNumber(detail.usage30d.answered)} answered · ${formatNumber(detail.usage30d.missed)} missed`} />
        <StatCard label="Talk time (30 days)" value={formatDuration(detail.usage30d.durationSeconds)} icon={Phone} accent="blue" />
        <StatCard label="WhatsApp sent (30 days)" value={formatNumber(detail.usage30d.messagesSent)} icon={MessageCircle} accent="teal" hint={`${formatNumber(detail.usage30d.delivered)} delivered · ${formatNumber(detail.usage30d.failed)} failed`} />
        <StatCard label="Outstanding" value={formatMoney(detail.outstanding, s(sub, "currency") ?? "GBP")} icon={Mail} accent={detail.outstanding > 0 ? "amber" : "navy"} />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader title="Subscription" description={sub ? `Billing period ${formatDay(s(sub, "currentPeriodStart") ?? "")} – ${formatDay(s(sub, "currentPeriodEnd") ?? "")}` : undefined} action={sub ? <Link href={`/super-admin/subscriptions/${String(sub.id)}`} className="text-xs font-semibold text-teal-700 hover:underline">History & actions</Link> : null} />
            <CardBody className="space-y-5">
              {sub ? (
                <>
                  <DetailList
                    items={[
                      { label: "Plan", value: s(sub, "planName") },
                      { label: "Status", value: <StatusBadge kind="subscription" status={s(sub, "status") ?? "active"} /> },
                      { label: "Price", value: sub.priceAmount == null ? "—" : `${formatMoney(n(sub, "priceAmount"), s(sub, "currency") ?? "GBP")} / ${s(sub, "billingInterval") === "year" ? "year" : "month"}` },
                      { label: "Trial ends", value: s(sub, "trialEndsAt") ? formatDay(s(sub, "trialEndsAt")!) : "—" },
                      { label: "Renewal", value: b(sub, "cancelAtPeriodEnd") ? "Cancels at period end" : "Renews automatically" },
                      { label: "Features", value: ((sub.features as string[] | undefined) ?? []).map((f) => PLAN_FEATURES.find((p) => p.key === f)?.label ?? f).join(", ") || "—" },
                    ]}
                  />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <UsageMeter label="Call minutes this month" used={detail.usageMonth.callMinutes} limit={n(sub, "callMinutesAllowance")} unit="min" />
                    <UsageMeter label="WhatsApp messages this month" used={detail.usageMonth.messages} limit={n(sub, "whatsappMessageAllowance")} unit="messages" />
                  </div>
                </>
              ) : (
                <EmptyState title="No subscription" description="Assign a plan below." />
              )}
              <details className="rounded-lg border border-line">
                <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">Change plan or billing interval</summary>
                <div className="border-t border-line p-4">
                  <ApiForm action={`${api}/subscription`} method="PUT" successMessage="Subscription updated." confirm="Change this client's subscription?">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <FormField name="planId" id="planId" label="Plan">
                        <Select id="planId" defaultValue={plans.find((p) => p.code === s(sub, "planId"))?.id} options={plans.map((p) => ({ value: p.id, label: `${p.name} · ${formatMoney(p.monthlyPrice, p.currency)}/mo` }))} />
                      </FormField>
                      <FormField name="billingInterval" id="billingInterval" label="Billing">
                        <Select id="billingInterval" defaultValue={s(sub, "billingInterval") ?? "month"} options={[{ value: "month", label: "Monthly" }, { value: "year", label: "Yearly" }]} />
                      </FormField>
                      <FormField name="status" id="subStatus" label="Start as">
                        <Select id="subStatus" name="status" defaultValue="active" options={[{ value: "active", label: "Active (paid)" }, { value: "trialing", label: "Trial" }]} />
                      </FormField>
                      <FormField name="trialDays" id="trialDays" label="Trial days" optional hint="Only used when starting a trial.">
                        <Input id="trialDays" name="trialDays:number" type="number" min={0} max={90} />
                      </FormField>
                      <FormField name="reason" id="subReason" label="Reason" optional className="sm:col-span-2">
                        <Input id="subReason" name="reason" maxLength={500} />
                      </FormField>
                    </div>
                    <SubmitButton size="sm" pendingLabel="Saving…">Update subscription</SubmitButton>
                  </ApiForm>
                </div>
              </details>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Team" description={`${detail.members.length} member${detail.members.length === 1 ? "" : "s"}`} />
            {detail.members.length ? (
              <Table caption="Team members">
                <THead>
                  <Th>Name</Th>
                  <Th>Email</Th>
                  <Th>Role</Th>
                  <Th>Status</Th>
                  <Th>Last active</Th>
                </THead>
                <TBody>
                  {detail.members.map((m) => (
                    <tr key={m.id}>
                      <Td className="font-medium">
                        {m.fullName}
                        {m.jobTitle ? <div className="text-xs text-navy/55">{m.jobTitle}</div> : null}
                      </Td>
                      <Td>{m.email}</Td>
                      <Td>{m.role === "client_admin" ? "Client Admin" : "Staff"}</Td>
                      <Td>
                        <StatusBadge kind="member" status={m.status} />
                      </Td>
                      <Td>{m.lastActiveAt ? formatRelative(m.lastActiveAt) : "Never"}</Td>
                    </tr>
                  ))}
                </TBody>
              </Table>
            ) : (
              <EmptyState title="No members" />
            )}
            {detail.clientAdmin?.status === "invited" ? (
              <CardBody className="border-t border-line">
                <ApiForm action={`${api}/invite`} successMessage="A new invitation was sent to the Client Admin.">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm text-navy/70">{detail.clientAdmin.fullName} hasn&apos;t accepted the invitation yet.</p>
                    <SubmitButton size="sm" variant="secondary" pendingLabel="Sending…">Resend invitation</SubmitButton>
                  </div>
                </ApiForm>
              </CardBody>
            ) : null}
          </Card>

          <Card>
            <CardHeader title="Integrations" description="Status only. Provider credentials are never shown here." action={<PlugZap aria-hidden className="size-4 text-navy/40" />} />
            <CardBody className="space-y-4">
              {detail.phoneNumbers.length + detail.callProviders.length + detail.whatsappProviders.length === 0 ? (
                <p className="text-sm text-navy/60">No phone numbers or providers configured.</p>
              ) : null}
              {detail.phoneNumbers.length ? (
                <ul className="divide-y divide-line rounded-lg border border-line">
                  {detail.phoneNumbers.map((p) => (
                    <li key={String(p.id)} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                      <span>
                        <span className="font-medium tabular-nums">{s(p, "e164")}</span> <span className="text-navy/55">· {s(p, "label")}{b(p, "isPrimary") ? " · primary" : ""}</span>
                      </span>
                      <StatusBadge kind="integration" status={s(p, "status") ?? "not_connected"} />
                    </li>
                  ))}
                </ul>
              ) : null}
              {[...detail.callProviders.map((p) => ({ ...(p as Rec), kind: "Calls" }) as Rec & { kind: string }), ...detail.whatsappProviders.map((p) => ({ ...(p as Rec), kind: "WhatsApp" }) as Rec & { kind: string })].map((p) => (
                <div key={String(p.id)} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line px-4 py-2.5 text-sm">
                  <span>
                    <span className="font-medium">{s(p, "displayName")}</span> <span className="text-navy/55">· {p.kind} · {s(p, "provider")}</span>
                  </span>
                  <span className="flex gap-1.5">
                    {b(p, "isDemo") ? <Badge tone="warning">Demo</Badge> : null}
                    <StatusBadge kind="integration" status={s(p, "status") ?? "not_connected"} />
                    <StatusBadge kind="health" status={s(p, "health") ?? "unknown"} />
                  </span>
                </div>
              ))}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Invoices and payments" action={<Link href={`/super-admin/invoices?org=${orgId}`} className="text-xs font-semibold text-teal-700 hover:underline">All invoices</Link>} />
            {invoices.length ? (
              <Table caption="Recent invoices">
                <THead>
                  <Th>Invoice</Th>
                  <Th>Issued</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Amount</Th>
                  <Th className="text-right">Paid</Th>
                </THead>
                <TBody>
                  {invoices.map((i) => (
                    <tr key={String(i.id)}>
                      <Td>
                        <Link href={`/super-admin/invoices/${String(i.id)}`} className="font-medium hover:underline">
                          {s(i, "invoiceNumber")}
                        </Link>
                      </Td>
                      <Td>{formatDate(String(i.issuedAt), tz)}</Td>
                      <Td>
                        <StatusBadge kind="invoice" status={s(i, "status") ?? "open"} />
                      </Td>
                      <Td className="text-right tabular-nums">{formatMoney(n(i, "amount"), s(i, "currency") ?? "GBP")}</Td>
                      <Td className="text-right tabular-nums">{formatMoney(i.paid, s(i, "currency") ?? "GBP")}</Td>
                    </tr>
                  ))}
                </TBody>
              </Table>
            ) : (
              <EmptyState title="No invoices yet" />
            )}
            {detail.payments.length ? (
              <CardBody className="border-t border-line">
                <h3 className="mb-2 text-sm font-semibold">Recent payments</h3>
                <ul className="space-y-1.5 text-sm">
                  {detail.payments.map((p) => (
                    <li key={String(p.id)} className="flex items-center justify-between gap-3">
                      <span className="text-navy/70">
                        {formatDate(String(p.paidAt), tz)} · {titleCase(s(p, "method") ?? "manual")}
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="font-medium tabular-nums">{formatMoney(n(p, "amount"), s(p, "currency") ?? "GBP")}</span>
                        <StatusBadge kind="payment" status={s(p, "status") ?? "succeeded"} />
                      </span>
                    </li>
                  ))}
                </ul>
              </CardBody>
            ) : null}
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Account status" />
            <CardBody>
              <ApiForm
                action={`${api}/status`}
                extra={{ action: suspended ? "activate" : "suspend" }}
                successMessage={suspended ? "Client reactivated." : "Client suspended."}
                confirm={suspended ? "Reactivate this client?" : "Suspend this client? The organization is marked suspended and refused by the RingFlow access checks until reactivated."}
              >
                <FormField name="reason" id="statusReason" label="Reason" optional hint="Recorded in the audit log.">
                  <Textarea id="statusReason" name="reason" maxLength={500} className="min-h-16" />
                </FormField>
                <SubmitButton variant={suspended ? "primary" : "danger"} size="sm" pendingLabel="Saving…">
                  {suspended ? "Activate client" : "Suspend client"}
                </SubmitButton>
              </ApiForm>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Primary contact" />
            <CardBody className="space-y-4">
              <DetailList
                items={[
                  { label: "Name", value: s(contact, "name") ?? detail.clientAdmin?.fullName ?? "—" },
                  { label: "Email", value: s(contact, "email") ?? detail.clientAdmin?.email ?? "—" },
                  { label: "Phone", value: s(contact, "phone") ?? "—" },
                  { label: "Country", value: s(org, "country") ?? "—" },
                  { label: "Timezone", value: tz },
                ]}
              />
              <details className="rounded-lg border border-line">
                <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">Edit details</summary>
                <div className="border-t border-line p-4">
                  <ApiForm action={api} method="PATCH" successMessage="Details saved.">
                    <FormField name="name" id="name" label="Organization name">
                      <Input id="name" defaultValue={s(org, "name") ?? ""} maxLength={200} />
                    </FormField>
                    <FormField name="industry" id="industry" label="Industry" optional>
                      <Select id="industry" defaultValue={s(org, "industry") ?? ""} placeholder="None" options={INDUSTRIES.map((i) => ({ value: i, label: i }))} />
                    </FormField>
                    <FormField name="country" id="country" label="Country" optional>
                      <Input id="country" defaultValue={s(org, "country") ?? ""} maxLength={80} />
                    </FormField>
                    <FormField name="contactName" id="contactName" label="Contact name" optional>
                      <Input id="contactName" defaultValue={s(contact, "name") ?? ""} maxLength={120} />
                    </FormField>
                    <FormField name="contactEmail" id="contactEmail" label="Contact email" optional>
                      <Input id="contactEmail" type="email" defaultValue={s(contact, "email") ?? ""} />
                    </FormField>
                    <FormField name="contactPhone" id="contactPhone" label="Contact phone" optional>
                      <Input id="contactPhone" type="tel" defaultValue={s(contact, "phone") ?? ""} />
                    </FormField>
                    <SubmitButton size="sm" pendingLabel="Saving…">Save details</SubmitButton>
                  </ApiForm>
                </div>
              </details>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Onboarding" description={<StatusBadge kind="onboarding" status={detail.onboarding.status} />} />
            <ul className="divide-y divide-line">
              {detail.onboarding.steps.map((step) => (
                <li key={step.key} className="px-5 py-2.5">
                  <ApiForm action={`${api}/onboarding`} method="PATCH" extra={{ step: step.key, completed: !step.completed }} className="space-y-1">
                    <div className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2 text-sm">
                        {step.completed ? <CheckCircle2 aria-hidden className="size-4 text-teal-700" /> : <Circle aria-hidden className="size-4 text-navy/30" />}
                        <span className={step.completed ? "" : "text-navy/70"}>{step.label}</span>
                      </span>
                      <SubmitButton size="sm" variant="ghost" className="h-7 px-2 text-xs" aria-label={`${step.completed ? "Reopen" : "Complete"}: ${step.label}`}>
                        {step.completed ? "Reopen" : "Mark done"}
                      </SubmitButton>
                    </div>
                    {step.completedAt ? <p className="pl-6 text-xs text-navy/50">{formatDateTime(step.completedAt, tz)}</p> : null}
                  </ApiForm>
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <CardHeader title="Support tickets" action={<Link href={`/super-admin/support?org=${orgId}`} className="text-xs font-semibold text-teal-700 hover:underline">All</Link>} />
            {detail.tickets.length ? (
              <ul className="divide-y divide-line">
                {detail.tickets.map((t) => (
                  <li key={String(t.id)} className="px-5 py-2.5">
                    <Link href={`/super-admin/support/${String(t.id)}`} className="text-sm font-medium hover:underline">
                      #{n(t, "number")} {s(t, "subject")}
                    </Link>
                    <div className="mt-1 flex gap-1.5">
                      <StatusBadge kind="ticket" status={s(t, "status") ?? "open"} />
                      <StatusBadge kind="priority" status={s(t, "priority") ?? "normal"} />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No tickets" />
            )}
          </Card>

          <Card>
            <CardHeader title="Recent activity" />
            {activity.length ? (
              <ul className="divide-y divide-line">
                {activity.map((a) => (
                  <li key={String(a.id)} className="px-5 py-2.5">
                    <p className="text-sm">{s(a, "summary")}</p>
                    <p className="text-xs text-navy/55">
                      {a.actorName}
                      {s(a, "actorType") === "super_admin" ? " (Super Admin)" : ""} · {formatRelative(String(a.createdAt))}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No activity yet" />
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
