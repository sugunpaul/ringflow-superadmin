import { FormField } from "@/components/console/api-form";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/form";
import { CURRENCIES, PLAN_FEATURES } from "@/lib/constants";
import type { PlanRow } from "@/lib/services/plans";

/** Plan fields shared by the create and edit forms (inside an ApiForm). The code is only editable on create. */
export function PlanFields({ plan, idPrefix = "plan" }: { plan?: PlanRow; idPrefix?: string }) {
  const id = (k: string) => `${idPrefix}-${k}`;
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {!plan ? (
          <FormField name="code" id={id("code")} label="Plan code" hint="Permanent. Lowercase, e.g. growth">
            <Input id={id("code")} name="code" required pattern="[a-z0-9][a-z0-9_-]{1,39}" />
          </FormField>
        ) : null}
        <FormField name="name" id={id("name")} label="Name">
          <Input id={id("name")} name="name" required maxLength={80} defaultValue={plan?.name} />
        </FormField>
        <FormField name="currency" id={id("currency")} label="Currency">
          <Select id={id("currency")} name="currency" defaultValue={plan?.currency ?? "GBP"} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
        </FormField>
        <FormField name="monthlyPrice" id={id("monthlyPrice")} label="Monthly price">
          <Input id={id("monthlyPrice")} name="monthlyPrice:number" type="number" min={0} step="0.01" required defaultValue={plan?.monthlyPrice} />
        </FormField>
        <FormField name="yearlyPrice" id={id("yearlyPrice")} label="Yearly price">
          <Input id={id("yearlyPrice")} name="yearlyPrice:number" type="number" min={0} step="0.01" required defaultValue={plan?.yearlyPrice} />
        </FormField>
        <FormField name="trialDays" id={id("trialDays")} label="Trial days">
          <Input id={id("trialDays")} name="trialDays:number" type="number" min={0} max={90} defaultValue={plan?.trialDays ?? 14} />
        </FormField>
        <FormField name="includedCallMinutes" id={id("includedCallMinutes")} label="Included call minutes / month">
          <Input id={id("includedCallMinutes")} name="includedCallMinutes:number" type="number" min={0} required defaultValue={plan?.includedCallMinutes} />
        </FormField>
        <FormField name="whatsappMessageLimit" id={id("whatsappMessageLimit")} label="WhatsApp messages / month">
          <Input id={id("whatsappMessageLimit")} name="whatsappMessageLimit:number" type="number" min={0} required defaultValue={plan?.whatsappMessageLimit} />
        </FormField>
        <FormField name="phoneNumberLimit" id={id("phoneNumberLimit")} label="Phone numbers">
          <Input id={id("phoneNumberLimit")} name="phoneNumberLimit:number" type="number" min={1} required defaultValue={plan?.phoneNumberLimit ?? 1} />
        </FormField>
        <FormField name="teamMemberLimit" id={id("teamMemberLimit")} label="Team members">
          <Input id={id("teamMemberLimit")} name="teamMemberLimit:number" type="number" min={1} required defaultValue={plan?.teamMemberLimit ?? 5} />
        </FormField>
        <FormField name="overageCallMinuteRate" id={id("overageCallMinuteRate")} label="Overage per call minute">
          <Input id={id("overageCallMinuteRate")} name="overageCallMinuteRate:number" type="number" min={0} step="0.01" defaultValue={plan?.usageLimits.overageCallMinuteRate ?? 0} />
        </FormField>
        <FormField name="overageMessageRate" id={id("overageMessageRate")} label="Overage per message">
          <Input id={id("overageMessageRate")} name="overageMessageRate:number" type="number" min={0} step="0.01" defaultValue={plan?.usageLimits.overageMessageRate ?? 0} />
        </FormField>
        <FormField name="sortOrder" id={id("sortOrder")} label="Display order">
          <Input id={id("sortOrder")} name="sortOrder:number" type="number" min={0} max={1000} defaultValue={plan?.sortOrder ?? 0} />
        </FormField>
      </div>
      <FormField name="description" id={id("description")} label="Description" optional>
        <Textarea id={id("description")} name="description" maxLength={500} className="min-h-16" defaultValue={plan?.description} />
      </FormField>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Features</legend>
        <div className="grid gap-1 sm:grid-cols-2">
          {PLAN_FEATURES.map((f) => (
            <Checkbox key={f.key} id={id(`f-${f.key}`)} name="features[]" value={f.key} label={f.label} defaultChecked={plan?.features.includes(f.key)} />
          ))}
        </div>
      </fieldset>
      <fieldset className="grid gap-1 sm:grid-cols-3">
        <legend className="mb-2 text-sm font-medium">Options</legend>
        <Checkbox id={id("hardLimit")} name="hardLimit:bool" label="Hard usage limit" description="Block usage above the allowance instead of charging overage." defaultChecked={plan?.usageLimits.hardLimit} />
        <Checkbox id={id("isActive")} name="isActive:bool" label="Active" description="Can be assigned to clients." defaultChecked={plan?.isActive ?? true} />
        <Checkbox id={id("isPublic")} name="isPublic:bool" label="Public" description="Shown on the website pricing page." defaultChecked={plan?.isPublic ?? true} />
      </fieldset>
    </div>
  );
}
