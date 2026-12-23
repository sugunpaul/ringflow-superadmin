import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Check, Layers } from "lucide-react";
import { ApiForm, SubmitButton } from "@/components/console/api-form";
import { PlanFields } from "@/components/console/plan-fields";
import { Badge, SampleBadge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, ErrorState, PageLoading } from "@/components/ui/states";
import { requireSuperAdminPage } from "@/lib/auth/page";
import { PLAN_FEATURES } from "@/lib/constants";
import { listPlans, type PlanRow } from "@/lib/services/plans";
import { formatMoney, formatNumber } from "@/lib/utils";

export const metadata: Metadata = { title: "Plans & pricing" };

export default function Page() {
  return (
    <Suspense fallback={<PageLoading label="Loading plans…" />}>
      <Plans />
    </Suspense>
  );
}

async function Plans() {
  await requireSuperAdminPage();
  let plans: PlanRow[];
  try {
    plans = await listPlans();
  } catch (error) {
    console.error("[plans]", error instanceof Error ? error.message : error);
    return <ErrorState />;
  }
  return (
    <div className="space-y-6">
      <PageHeader title="Plans & pricing" description="Prices, usage limits and features. Changing a plan doesn't alter existing subscriptions until they are reassigned or renewed." />
      {plans.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {plans.map((p) => (
            <Card key={p.id} className={p.isActive ? "" : "opacity-75"}>
              <CardHeader
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    {p.name}
                    {p.isSample ? <SampleBadge /> : null}
                    {!p.isActive ? <Badge>Inactive</Badge> : null}
                    {p.isActive && !p.isPublic ? <Badge tone="info">Private</Badge> : null}
                  </span>
                }
                description={`${p.code} · ${formatNumber(p.subscribers ?? 0)} subscriber${p.subscribers === 1 ? "" : "s"}`}
                action={
                  <Link href={`/super-admin/plans/${p.id}`} className="text-xs font-semibold text-teal-700 hover:underline">
                    Edit
                  </Link>
                }
              />
              <CardBody className="space-y-4">
                <p>
                  <span className="font-display text-2xl font-bold">{formatMoney(p.monthlyPrice, p.currency)}</span>
                  <span className="text-sm text-navy/60"> / month</span>
                  <span className="block text-sm text-navy/60">{formatMoney(p.yearlyPrice, p.currency)} / year</span>
                </p>
                <ul className="space-y-1 text-sm">
                  <li>{formatNumber(p.includedCallMinutes)} call minutes</li>
                  <li>{formatNumber(p.whatsappMessageLimit)} WhatsApp messages</li>
                  <li>
                    {p.phoneNumberLimit} phone number{p.phoneNumberLimit === 1 ? "" : "s"} · {p.teamMemberLimit} team members
                  </li>
                  <li>{p.trialDays ? `${p.trialDays}-day trial` : "No trial"}</li>
                </ul>
                {p.features.length ? (
                  <ul className="space-y-1 border-t border-line pt-3 text-sm text-navy/75">
                    {p.features.map((f) => (
                      <li key={f} className="flex items-center gap-2">
                        <Check aria-hidden className="size-3.5 text-teal-700" />
                        {PLAN_FEATURES.find((x) => x.key === f)?.label ?? f}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </CardBody>
            </Card>
          ))}
        </div>
      ) : (
        <Card>
          <EmptyState icon={Layers} title="No plans yet" description="Create the first plan below." />
        </Card>
      )}
      <Card>
        <CardHeader title="Create a plan" />
        <CardBody>
          <ApiForm action="/api/super-admin/plans" successMessage="Plan created." resetOnSuccess>
            <PlanFields idPrefix="new" />
            <div className="flex justify-end">
              <SubmitButton pendingLabel="Creating…">Create plan</SubmitButton>
            </div>
          </ApiForm>
        </CardBody>
      </Card>
    </div>
  );
}
