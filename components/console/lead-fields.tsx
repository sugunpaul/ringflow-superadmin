import { FormField } from "@/components/console/api-form";
import { Input, Select, Textarea } from "@/components/ui/form";
import { CONTACT_METHODS, INDUSTRIES, LEAD_STATUSES } from "@/lib/constants";
import { titleCase } from "@/lib/utils";

export const LEAD_STATUS_OPTIONS = LEAD_STATUSES.map((s) => ({ value: s, label: titleCase(s) }));

export interface LeadDefaults {
  businessName?: string | null;
  contactPerson?: string;
  email?: string;
  phone?: string | null;
  industry?: string | null;
  preferredContactMethod?: string | null;
  requirements?: string | null;
  notes?: string | null;
  status?: string;
  assignedTo?: string | null;
  followUpDate?: string | null;
}

/** Fields shared by the create and edit lead forms (inside an ApiForm). */
export function LeadFields({ lead = {}, owners }: { lead?: LeadDefaults; owners: { id: string; fullName: string }[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FormField name="contactPerson" id="contactPerson" label="Contact person">
        <Input id="contactPerson" required maxLength={120} defaultValue={lead.contactPerson ?? ""} />
      </FormField>
      <FormField name="businessName" id="businessName" label="Business name" optional>
        <Input id="businessName" maxLength={200} defaultValue={lead.businessName ?? ""} />
      </FormField>
      <FormField name="email" id="email" label="Email">
        <Input id="email" type="email" required defaultValue={lead.email ?? ""} />
      </FormField>
      <FormField name="phone" id="phone" label="Phone" optional>
        <Input id="phone" type="tel" defaultValue={lead.phone ?? ""} />
      </FormField>
      <FormField name="industry" id="industry" label="Industry" optional>
        <Select id="industry" placeholder="Not specified" defaultValue={lead.industry ?? ""} options={INDUSTRIES.map((i) => ({ value: i, label: i }))} />
      </FormField>
      <FormField name="preferredContactMethod" id="preferredContactMethod" label="Preferred contact" optional>
        <Select id="preferredContactMethod" placeholder="No preference" defaultValue={lead.preferredContactMethod ?? ""} options={CONTACT_METHODS.map((m) => ({ value: m, label: titleCase(m) }))} />
      </FormField>
      <FormField name="status" id="status" label="Status">
        <Select id="status" defaultValue={lead.status ?? "new"} options={LEAD_STATUS_OPTIONS} />
      </FormField>
      <FormField name="assignedTo" id="assignedTo" label="Sales rep" optional>
        <Select id="assignedTo" placeholder="Unassigned" defaultValue={lead.assignedTo ?? ""} options={owners.map((o) => ({ value: o.id, label: o.fullName }))} />
      </FormField>
      <FormField name="followUpDate" id="followUpDate" label="Follow-up date" optional>
        <Input id="followUpDate" type="date" defaultValue={lead.followUpDate ?? ""} />
      </FormField>
      <FormField name="requirements" id="requirements" label="Requirements" optional className="sm:col-span-2">
        <Textarea id="requirements" maxLength={4000} defaultValue={lead.requirements ?? ""} />
      </FormField>
      <FormField name="notes" id="notes" label="Notes" optional className="sm:col-span-2" hint="Internal. Never shown to the lead.">
        <Textarea id="notes" maxLength={10000} defaultValue={lead.notes ?? ""} />
      </FormField>
    </div>
  );
}
