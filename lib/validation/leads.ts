import { z } from "zod";
import { CONTACT_METHODS, LEAD_SOURCES, LEAD_STATUSES } from "@/lib/constants";
import { email, objectIdString, optionalEnum, optionalText, optionalYmd, pageParam, phone, requiredText, searchText, ymd } from "@/lib/validation/common";

const nullableYmd = z
  .union([ymd, z.literal("")])
  .nullable()
  .optional()
  .transform((v) => (v ? v : null));
const nullableId = z
  .union([objectIdString, z.literal("")])
  .nullable()
  .optional()
  .transform((v) => (v ? v : null));

export const createLeadSchema = z.strictObject({
  businessName: optionalText(200),
  contactPerson: requiredText(120, "Contact person"),
  email,
  phone,
  industry: optionalText(80),
  preferredContactMethod: z
    .union([z.enum(CONTACT_METHODS), z.literal("")])
    .optional()
    .transform((v) => (v ? v : null)),
  requirements: optionalText(4000),
  notes: optionalText(10000),
  status: z.enum(LEAD_STATUSES).default("new"),
  assignedTo: nullableId,
  followUpDate: nullableYmd,
});
export type CreateLeadInput = z.output<typeof createLeadSchema>;

export const updateLeadSchema = createLeadSchema
  .extend({ contactPerson: requiredText(120, "Contact person").optional(), email: email.optional(), status: z.enum(LEAD_STATUSES).optional() })
  .partial();
export type UpdateLeadInput = z.output<typeof updateLeadSchema>;

export const listLeadsQuery = z.object({
  q: searchText,
  status: optionalEnum(LEAD_STATUSES),
  source: optionalEnum(LEAD_SOURCES),
  assigned: z.union([objectIdString, z.literal("unassigned"), z.literal("me")]).optional().catch(undefined),
  followUp: optionalEnum(["overdue", "today", "upcoming"] as const),
  from: optionalYmd,
  to: optionalYmd,
  page: pageParam,
});
export type ListLeadsQuery = z.output<typeof listLeadsQuery>;
