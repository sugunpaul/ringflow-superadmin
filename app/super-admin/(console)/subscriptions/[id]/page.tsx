import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ApiForm, FormField, SubmitButton } from "@/components/console/api-form";
import { SampleBadge, StatusBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader, DetailList } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { ErrorState, PageLoading } from "@/components/ui/states";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { formatDateTime, formatDay } from "@/lib/dates";
import { isNotFound, routeId } from "@/lib/page-query";
import { platformTimezone } from "@/lib/services/common";
import { getSubscriptionDetail } from "@/lib/services/subscriptions";
import { formatMoney, titleCase } from "@/lib/utils";

export const metadata: Metadata = { title: "Subscription" };

type Rec = Record<string, unknown>;
const s = (o: Rec | null | undefined, k: string): string | null => (o && typeof o[k] === "string" ? (o[k] as string) : null);

export default function Page(props: PageProps<"/super-admin/subscriptions/[id]">) {
  return (
    <Suspense fallback={<PageLoading label="Loading subscription…" />}>
      <SubscriptionPage params={props.params} />
    </Suspense>
  );
}

function terms(t: Rec | null): string {
  if (!t) return "—";
  const price = typeof t.priceAmount === "number" ? ` · ${formatMoney(t.priceAmount, (t.currency as string) ?? "GBP")}` : "";
  return `${t.planName ?? t.planId ?? "?"} · ${t.billingInterval === "year" ? "yearly" : "monthly"} · ${titleCase(String(t.status ?? ""))}${price}`;
}

async function SubscriptionPage({ params }: { params: Promise<{ id: string }> }) {
  await requireSuperAdminPage();
  const id = await routeId(params);
  let data: Awaited<ReturnType<typeof getSubscriptionDetail>>;
  let tz: string;
  try {
    [data, tz] = await Promise.all([getSubscriptionDetail(id), platformTimezone()]);
  } catch (error) {
    if (isNotFound(error)) notFound();
    console.error("[subscriptions/detail]", error instanceof Error ? error.message : error);
    return <ErrorState />;
  }
  const sub = data.subscription as Rec;
  const status = s(sub, "status") ?? "active";
  const api = `/api/super-admin/subscriptions/${id.toHexString()}`;
  const history = data.history as (Rec & { changedByName: string })[];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${data.organization.name}: ${s(sub, "planName")}`}
        description={
          <span className="flex items-center gap-2">
            <StatusBadge kind="subscription" status={status} />
            {data.organization.isSample ? <SampleBadge /> : null}
          </span>
        }
        actions={
          <ButtonLink href={`/super-admin/clients/${data.organization.id}`} variant="secondary" size="sm">
            Client page (change plan)
          </ButtonLink>
        }
      />
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader title="Terms" />
            <CardBody>
              <DetailList
                items={[
                  { label: "Plan", value: `${s(sub, "planName")} (${s(sub, "planId")})` },
                  { label: "Billing", value: s(sub, "billingInterval") === "year" ? "Yearly" : "Monthly" },
                  { label: "Price", value: typeof sub.priceAmount === "number" ? formatMoney(sub.priceAmount, s(sub, "currency") ?? "GBP") : "—" },
                  { label: "Current period", value: `${formatDay(s(sub, "currentPeriodStart") ?? "")} – ${formatDay(s(sub, "currentPeriodEnd") ?? "")}` },
                  { label: "Trial ends", value: s(sub, "trialEndsAt") ? formatDay(s(sub, "trialEndsAt")!) : "—" },
                  { label: "At period end", value: sub.cancelAtPeriodEnd ? "Cancels" : "Renews" },
                ]}
              />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="History" description="Every assignment, upgrade, downgrade, trial change and renewal." />
            <ol className="divide-y divide-line">
              {history.map((h) => (
                <li key={String(h.id)} className="px-5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{titleCase(s(h, "changeType") ?? "")}</span>
                    <span className="text-xs text-navy/55">
                      {formatDateTime(String(h.createdAt), tz)} · {h.changedByName}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-navy/70">
                    {h.from ? `${terms(h.from as Rec)} → ` : ""}
                    {terms(h.to as Rec)}
                  </p>
                  {s(h, "reason") ? <p className="mt-0.5 text-xs text-navy/55">Reason: {s(h, "reason")}</p> : null}
                </li>
              ))}
              {!history.length ? <li className="px-5 py-4 text-sm text-navy/60">No history recorded.</li> : null}
            </ol>
          </Card>
        </div>
        <div className="space-y-6">
          {status === "trialing" ? (
            <Card>
              <CardHeader title="Trial" />
              <CardBody className="space-y-4">
                <ApiForm action={api} extra={{ action: "extend_trial" }} successMessage="Trial extended.">
                  <FormField name="days" id="days" label="Extend by (days)">
                    <Input id="days" name="days:number" type="number" min={1} max={90} defaultValue={7} />
                  </FormField>
                  <SubmitButton size="sm" pendingLabel="Saving…">Extend trial</SubmitButton>
                </ApiForm>
                <ApiForm action={api} extra={{ action: "end_trial" }} successMessage="Trial ended; the subscription is now active." confirm="End the trial now and start paid billing?">
                  <SubmitButton size="sm" variant="secondary">End trial now</SubmitButton>
                </ApiForm>
              </CardBody>
            </Card>
          ) : null}
          <Card>
            <CardHeader title="Renewal" />
            <CardBody className="space-y-3">
              <ApiForm action={api} extra={{ action: "renew" }} successMessage="Renewed for another period." confirm="Renew now? This starts the next billing period.">
                <SubmitButton size="sm" variant="secondary" disabled={status === "canceled"}>
                  Renew for another period
                </SubmitButton>
              </ApiForm>
              <ApiForm action={api} extra={{ action: "cancel_at_period_end", value: !sub.cancelAtPeriodEnd }} successMessage="Saved." confirm={sub.cancelAtPeriodEnd ? "Keep this subscription renewing?" : "Cancel at the end of the current period?"}>
                <SubmitButton size="sm" variant={sub.cancelAtPeriodEnd ? "secondary" : "danger"} disabled={status === "canceled"}>
                  {sub.cancelAtPeriodEnd ? "Undo scheduled cancellation" : "Cancel at period end"}
                </SubmitButton>
              </ApiForm>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Set status" description="For billing corrections. Recorded in history and the audit log." />
            <CardBody>
              <ApiForm action={api} extra={{ action: "set_status" }} successMessage="Status updated." confirm="Change the subscription status?">
                <FormField name="status" id="setStatus" label="Status">
                  <Select id="setStatus" name="status" defaultValue={status} options={["trialing", "active", "past_due", "canceled"].map((v) => ({ value: v, label: titleCase(v) }))} />
                </FormField>
                <FormField name="reason" id="statusReason" label="Reason" optional>
                  <Input id="statusReason" name="reason" maxLength={500} />
                </FormField>
                <SubmitButton size="sm" pendingLabel="Saving…">Update status</SubmitButton>
              </ApiForm>
            </CardBody>
          </Card>
          <p className="text-center text-xs text-navy/55">
            To upgrade, downgrade or change the billing interval, use the <Link href={`/super-admin/clients/${data.organization.id}`} className="underline">client page</Link>.
          </p>
        </div>
      </div>
    </div>
  );
}
