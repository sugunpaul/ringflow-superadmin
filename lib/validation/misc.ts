import { z } from "zod";
import { TICKET_PRIORITIES, TICKET_STATUSES } from "@/lib/constants";
import { booleanish, objectIdString, optionalEnum, optionalYmd, pageParam, requiredText, searchText } from "@/lib/validation/common";

// --- Support ---------------------------------------------------------------------------------

export const ticketUpdateSchema = z
  .strictObject({
    status: z.enum(TICKET_STATUSES).optional(),
    priority: z.enum(TICKET_PRIORITIES).optional(),
    assignedTo: z.union([objectIdString, z.literal(""), z.null()]).optional().transform((v) => (v === undefined ? undefined : v || null)),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "Nothing to update.");

export const ticketReplySchema = z.strictObject({
  body: requiredText(5000, "Reply"),
  setStatus: z.enum(["awaiting_customer", "resolved", "in_progress"]).optional(),
  notifyClient: booleanish.default(true),
});

export const internalNoteSchema = z.strictObject({ body: requiredText(5000, "Note") });

export const listTicketsQuery = z.object({
  q: searchText,
  status: z.union([z.enum(TICKET_STATUSES), z.literal("pending")]).optional().catch(undefined),
  priority: optionalEnum(TICKET_PRIORITIES),
  org: objectIdString.optional().catch(undefined),
  assigned: z.union([objectIdString, z.literal("unassigned"), z.literal("me")]).optional().catch(undefined),
  page: pageParam,
});
export type ListTicketsQuery = z.output<typeof listTicketsQuery>;

// --- Notifications ------------------------------------------------------------------------------

export const broadcastSchema = z
  .strictObject({
    title: requiredText(160, "Title"),
    body: requiredText(1000, "Message"),
    audience: z.enum(["all_admins", "org_admins", "org_members"]),
    organizationId: z.union([objectIdString, z.literal("")]).optional().transform((v) => (v ? v : null)),
    link: z
      .string()
      .trim()
      .max(200)
      .optional()
      .transform((v) => (v ? v : null))
      .refine((v) => v === null || /^\/app\/[a-z0-9/_-]*$/i.test(v), "Links must point into the client workspace, like /app/billing."),
  })
  .refine((v) => v.audience === "all_admins" || v.organizationId, { path: ["organizationId"], message: "Choose an organization." });
export type BroadcastInput = z.output<typeof broadcastSchema>;

// --- Audit logs ----------------------------------------------------------------------------------

export const listAuditQuery = z.object({
  q: searchText,
  scope: optionalEnum(["platform", "organization"] as const),
  org: objectIdString.optional().catch(undefined),
  actor: optionalEnum(["super_admin", "client"] as const),
  from: optionalYmd,
  to: optionalYmd,
  page: pageParam,
});
export type ListAuditQuery = z.output<typeof listAuditQuery>;

// --- Analytics -----------------------------------------------------------------------------------

export const rangeQuery = z.object({
  range: optionalEnum(["today", "7d", "30d", "month", "custom", "90d", "12m"] as const),
  from: optionalYmd,
  to: optionalYmd,
  org: objectIdString.optional().catch(undefined),
  sample: optionalEnum(["exclude"] as const),
});
export type RangeQuery = z.output<typeof rangeQuery>;

export const searchQuery = z.object({ q: z.string().trim().min(2).max(100) });
