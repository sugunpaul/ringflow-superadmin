import { mongo } from "mongoose";
import { addDays, ymdInTz, zonedDayStart } from "@/lib/dates";

/*
 * Copied from ringflow-admin/lib/db/sample-data.ts (Phase 1) so both apps
 * generate identical demo organizations. Only the imports differ: this copy
 * uses the MongoDB driver bundled with Mongoose. Keep the two in step.
 */

type Db = mongo.Db;
type OptionalId<T> = T & { _id?: mongo.ObjectId };
type ObjectId = mongo.ObjectId;
const ObjectId = mongo.ObjectId;

const TENANT_COLLECTIONS = {
  organization_members: "organization_members",
  organization_settings: "organization_settings",
  greeting_settings: "greeting_settings",
  call_provider_accounts: "call_provider_accounts",
  whatsapp_provider_accounts: "whatsapp_provider_accounts",
  phone_numbers: "phone_numbers",
  call_workflows: "call_workflows",
  calls: "calls",
  call_events: "call_events",
  enquiries: "enquiries",
  consent_records: "consent_records",
  whatsapp_templates: "whatsapp_templates",
  whatsapp_messages: "whatsapp_messages",
  subscriptions: "subscriptions",
  usage_records: "usage_records",
  invoices: "invoices",
  payments: "payments",
  support_tickets: "support_tickets",
  support_replies: "support_replies",
  notifications: "notifications",
  audit_logs: "audit_logs",
} as const;
type TenantEntity = keyof typeof TENANT_COLLECTIONS;
type TenantDocs = Record<TenantEntity, Record<string, unknown>>;

const organizationsCol = (db: Db) => db.collection<{ _id: ObjectId; name: string; slug: string; isSample: boolean; createdAt: Date; updatedAt: Date }>("organizations");

async function nextSequence(db: Db, name: string): Promise<number> {
  const r = await db.collection<{ _id: string; seq: number }>("counters").findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: "after" });
  return r?.seq ?? 1;
}
/**
 * Generates a complete SAMPLE DATA organization: settings, team, demo
 * integrations (never live), workflows, templates, ~6 weeks of calls with
 * events, consent, enquiries and WhatsApp messages, billing, support tickets
 * and notifications. Deterministic for a given seed. Used by `npm run seed:demo`
 * and the tenant isolation tests; never by the running app.
 */

export interface SampleMember {
  userId: ObjectId;
  fullName: string;
  jobTitle: string;
  role: "client_admin" | "client_staff";
  permissions: string[];
}

export interface SampleOrganizationInput {
  name: string;
  slug: string;
  seed: number;
  pronunciation: string;
  members: SampleMember[];
  settings: Record<string, unknown>; // snake_case keys, as in scripts/demo/organizations.ts
  phoneNumbers: { e164: string; label: string; is_primary: boolean }[];
  customers: string[];
  topics: string[];
  plan: {
    plan_id: "starter" | "professional" | "enterprise";
    plan_name: string;
    plan_price: number;
    call_minutes_allowance: number;
    whatsapp_message_allowance: number;
    team_member_limit: number;
  };
  /** Days of call history. Default 45. */
  days?: number;
}

/** Small seeded PRNG (mulberry32) so every run produces the same organization. */
function rng(seed: number) {
  let a = Math.floor(seed * 2 ** 32) >>> 0 || 1;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!,
    chance: (p: number) => next() < p,
  };
}

const camel = (k: string) => k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

type Insert<E extends TenantEntity> = OptionalId<Omit<TenantDocs[E], "organizationId">>;

export async function createSampleOrganization(db: Db, input: SampleOrganizationInput, now = new Date()): Promise<ObjectId> {
  const r = rng(input.seed);
  const orgId = new ObjectId();
  const tz = String(input.settings.timezone ?? "Europe/London");
  const today = ymdInTz(now, tz);
  const days = input.days ?? 45;
  const admin = input.members.find((m) => m.role === "client_admin");
  if (!admin) throw new Error(`${input.name} needs a Client Admin`);
  const staff = input.members.filter((m) => m.role === "client_staff");
  const callStaff = staff.filter((m) => m.permissions.some((p) => p.endsWith("_calls")));
  const enquiryStaff = staff.filter((m) => m.permissions.some((p) => p.endsWith("_enquiries")));

  const batches = new Map<TenantEntity, Record<string, unknown>[]>();
  const add = <E extends TenantEntity>(entity: E, doc: Insert<E>): ObjectId => {
    const _id = (doc._id as ObjectId | undefined) ?? new ObjectId();
    const list = batches.get(entity) ?? [];
    list.push({ ...doc, _id, organizationId: orgId });
    batches.set(entity, list);
    return _id;
  };
  const at = (ymd: string, hour: number) => new Date(zonedDayStart(ymd, tz).getTime() + hour * 3_600_000);
  const plusSeconds = (d: Date, s: number) => new Date(d.getTime() + s * 1000);

  // --- Organization, team, settings --------------------------------------------
  await organizationsCol(db).insertOne({ _id: orgId, name: input.name, slug: input.slug, isSample: true, createdAt: at(addDays(today, -days - 5), 9), updatedAt: now });

  for (const m of input.members) {
    add("organization_members", {
      userId: m.userId,
      role: m.role,
      status: "active",
      permissions: m.role === "client_admin" ? [] : m.permissions,
      jobTitle: m.jobTitle,
      invitedBy: m.role === "client_admin" ? null : admin.userId,
      lastActiveAt: new Date(now.getTime() - r.int(1, 72) * 3_600_000),
      createdAt: at(addDays(today, -days - 4), 10),
      updatedAt: now,
    });
  }

  add("organization_settings", {
    businessEmail: null,
    businessPhone: null,
    addressLine1: null,
    addressLine2: null,
    city: null,
    region: null,
    postalCode: null,
    country: null,
    website: null,
    ...(Object.fromEntries(Object.entries(input.settings).map(([k, v]) => [camel(k), v])) as object),
    timezone: tz,
    defaultLanguage: "en",
    notificationPreferences: { new_enquiry_email: true, missed_call_email: true, failed_message_alert: true, daily_summary_email: false },
    updatedBy: admin.userId,
    updatedAt: now,
  } as unknown as Insert<"organization_settings">);
  const opening = Number(String(input.settings.opening_time ?? "08:00").slice(0, 2));
  const closing = Number(String(input.settings.closing_time ?? "20:00").slice(0, 2));

  add("greeting_settings", {
    businessGreeting: `Thank you for calling ${input.name}.`,
    welcomeMessage: "If we miss your call, press 1 and we'll send you a WhatsApp message so you can tell us how we can help.",
    language: "en-GB",
    voiceGender: "female",
    voiceStyle: "warm",
    speakingRate: 1,
    namePronunciation: input.pronunciation,
    businessHoursGreeting: "Please hold while we connect you to the team.",
    afterHoursGreeting: `We're closed right now. Our team is available from ${String(input.settings.opening_time)} to ${String(input.settings.closing_time)}.`,
    holidayGreeting: "We're closed for the holiday. We'll be back soon.",
    fallbackMessage: "Sorry, we couldn't connect your call. We'll get back to you as soon as we can.",
    updatedBy: admin.userId,
    updatedAt: now,
  });

  // --- Integrations: demo only, never live -------------------------------------
  const created = at(addDays(today, -days - 3), 11);
  const callProvider = add("call_provider_accounts", {
    provider: "twilio",
    displayName: "Twilio voice (demo)",
    status: "demo_only",
    configComplete: false,
    health: "unknown",
    publicConfig: {},
    isDemo: true,
    lastCheckedAt: null,
    createdAt: created,
    updatedAt: created,
  });
  const primary = input.phoneNumbers.find((p) => p.is_primary) ?? input.phoneNumbers[0];
  add("whatsapp_provider_accounts", {
    provider: "meta_cloud_api",
    displayName: "WhatsApp Business (not connected)",
    status: "not_connected",
    configComplete: false,
    health: "unknown",
    publicConfig: {},
    isDemo: true,
    lastCheckedAt: null,
    businessDisplayName: input.name,
    senderNumber: primary?.e164 ?? null,
    createdAt: created,
    updatedAt: created,
  });
  const numbers = input.phoneNumbers.map((p) =>
    add("phone_numbers", {
      e164: p.e164,
      label: p.label,
      isPrimary: p.is_primary,
      status: "demo_only",
      callProviderAccountId: callProvider,
      isSample: true,
      createdAt: created,
      updatedAt: created,
    }),
  );

  // --- Templates and workflows ---------------------------------------------------
  const templateDefs = [
    {
      name: "missed_call_follow_up",
      category: "utility" as const,
      status: "approved" as const,
      header: "Sorry we missed you",
      body: `Hi {{1}}, thanks for calling ${input.name}. Sorry we missed you! Reply here and tell us how we can help, or we'll call you back soon.`,
      variables: ["customer_name"],
    },
    {
      name: "enquiry_received",
      category: "utility" as const,
      status: "approved" as const,
      header: null,
      body: `Hi {{1}}, we've received your enquiry about "{{2}}". A member of the ${input.name} team will be in touch shortly.`,
      variables: ["customer_name", "topic"],
    },
    {
      name: "callback_reminder",
      category: "utility" as const,
      status: "submitted" as const,
      header: null,
      body: "Hi {{1}}, just a reminder that we'll call you back on {{2}}. Reply STOP to opt out.",
      variables: ["customer_name", "callback_time"],
    },
    {
      name: "seasonal_offer",
      category: "marketing" as const,
      status: "draft" as const,
      header: "A little something for you",
      body: `Hi {{1}}, enjoy 10% off your next stay at ${input.name} when you book this month. Reply STOP to opt out.`,
      variables: ["customer_name"],
    },
  ];
  const templates = new Map(
    templateDefs.map((t) => [
      t.name,
      add("whatsapp_templates", { ...t, language: "en_GB", footer: "Sent by RingFlow · SAMPLE DATA", isSample: true, createdBy: admin.userId, createdAt: created, updatedAt: created }),
    ]),
  );
  const staffNames = (callStaff.length ? callStaff : staff).map((s) => s.fullName.split(" ")[0]);
  const workflowDefs = [
    {
      name: "Business hours: ring the team",
      description: "During opening hours, ring the front desk team. Missed callers get a WhatsApp follow-up and an enquiry.",
      isActive: true,
      priority: 10,
      config: {
        business_hours: { mode: "during_hours", use_business_settings: true },
        routing: { strategy: "ring_group", ring_timeout_seconds: 25, targets: staffNames.slice(0, 3) },
        missed_call: { send_whatsapp: true, template_name: "missed_call_follow_up", create_enquiry: true, notify_team: true },
        enquiry_collection: { enabled: true, ask_consent: true, fields: ["name", "reason"] },
        follow_up: { enabled: true, delay_minutes: 5, assign_to: "round_robin", reminder_hours: 24 },
      },
    },
    {
      name: "After hours: WhatsApp follow-up",
      description: "Outside opening hours, play the after-hours greeting and offer a WhatsApp follow-up.",
      isActive: true,
      priority: 20,
      config: {
        business_hours: { mode: "after_hours", use_business_settings: true },
        routing: { strategy: "voicemail", ring_timeout_seconds: 0, targets: [] },
        missed_call: { send_whatsapp: true, template_name: "missed_call_follow_up", create_enquiry: true, notify_team: false },
        enquiry_collection: { enabled: true, ask_consent: true, fields: ["name", "reason", "preferred_time"] },
        follow_up: { enabled: true, delay_minutes: 0, assign_to: "admin", reminder_hours: 12 },
      },
    },
    {
      name: "Holiday closure",
      description: "Switch on for bank holidays. Plays the holiday greeting at all times.",
      isActive: false,
      priority: 5,
      config: {
        business_hours: { mode: "always", use_business_settings: true },
        routing: { strategy: "voicemail", ring_timeout_seconds: 0, targets: [] },
        missed_call: { send_whatsapp: true, template_name: "missed_call_follow_up", create_enquiry: true, notify_team: false },
        enquiry_collection: { enabled: true, ask_consent: true, fields: ["name", "reason"] },
        follow_up: { enabled: false, delay_minutes: 60, assign_to: "unassigned", reminder_hours: 48 },
      },
    },
  ];
  const workflows = workflowDefs.map((w, i) =>
    add("call_workflows", { ...w, phoneNumberId: i === 2 ? null : (numbers[0] ?? null), isSample: true, createdBy: admin.userId, updatedBy: admin.userId, createdAt: created, updatedAt: created }),
  );

  // --- Calls, events, consent, enquiries, messages, usage --------------------------
  const callerNumber = () => `+4477009${String(r.int(0, 99999)).padStart(5, "0")}`;
  const customerNumbers = input.customers.map(() => callerNumber());
  let assignTurn = 0;
  const nextAssignee = (pool: SampleMember[]) => (pool.length ? pool[assignTurn++ % pool.length]!.userId : null);

  const callCount = 130 + r.int(0, 20);
  for (let i = 0; i < callCount; i++) {
    const dayOffset = Math.floor(Math.pow(r.next(), 1.3) * days); // more calls recently
    const ymd = addDays(today, -dayOffset);
    const afterHours = r.chance(0.18);
    const hour = afterHours ? r.pick([6, 7, 21, 22, 23].filter((h) => h < opening || h >= closing).concat([closing])) : r.int(opening, Math.max(opening, closing - 1));
    let startedAt = at(ymd, hour + r.next());
    if (startedAt > now) startedAt = new Date(now.getTime() - r.int(10, 600) * 60_000);

    const known = r.chance(0.55);
    const ci = r.int(0, input.customers.length - 1);
    const number = known ? customerNumbers[ci]! : callerNumber();
    const name = known ? input.customers[ci]! : null;
    const roll = r.next();
    const status: "answered" | "missed" | "busy" | "failed" = afterHours ? (roll < 0.85 ? "missed" : "busy") : roll < 0.62 ? "answered" : roll < 0.9 ? "missed" : roll < 0.96 ? "busy" : "failed";
    const answered = status === "answered";
    const ring = r.int(4, 24);
    const duration = answered ? r.int(35, 720) : 0;
    const answeredAt = answered ? plusSeconds(startedAt, ring) : null;
    const endedAt = plusSeconds(startedAt, ring + duration + 2);
    const assignedTo = answered || r.chance(0.6) ? nextAssignee(callStaff) : null;

    const callId = add("calls", {
      phoneNumberId: r.pick(numbers),
      workflowId: (afterHours ? workflows[1] : workflows[0]) ?? null,
      callerNumber: number,
      callerName: name,
      direction: "inbound",
      status,
      startedAt,
      answeredAt,
      endedAt,
      durationSeconds: duration,
      assignedTo,
      notes: answered && r.chance(0.3) ? `Asked about: ${r.pick(input.topics).toLowerCase()}.` : null,
      isSample: true,
      createdAt: startedAt,
      updatedAt: endedAt,
    });

    const events: [string, string, number][] = [
      ["call.received", "Call received", 0],
      ["greeting.played", afterHours ? "After-hours greeting played" : "Business greeting played", 1],
    ];
    if (answered) events.push(["call.answered", "Answered by the team", ring], ["call.completed", "Call ended", ring + duration]);
    else events.push([`call.${status}`, status === "missed" ? "No answer" : status === "busy" ? "Line busy" : "Call failed", ring]);
    for (const [eventType, label, offset] of events) add("call_events", { callId, eventType, label, occurredAt: plusSeconds(startedAt, offset) });

    if (answered) add("usage_records", { metric: "call_minutes", quantity: Math.ceil(duration / 60), recordedFor: ymd, sourceType: "call", sourceId: callId, isSample: true, createdAt: endedAt });
    if (status !== "missed" && !(answered && r.chance(0.3))) continue;

    // Missed callers are offered WhatsApp; answered callers sometimes become enquiries.
    let consent: "granted" | "declined" | null = null;
    if (status === "missed") {
      consent = r.chance(0.72) ? "granted" : "declined";
      add("consent_records", { callId, enquiryId: null, customerNumber: number, channel: "whatsapp", status: consent, capturedVia: "ivr_keypress", capturedAt: plusSeconds(endedAt, 3), isSample: true });
      add("call_events", { callId, eventType: "consent.captured", label: consent === "granted" ? "Caller agreed to WhatsApp follow-up" : "Caller declined WhatsApp follow-up", occurredAt: plusSeconds(endedAt, 3) });
    }
    const customerName = name ?? r.pick(input.customers);
    const topic = r.pick(input.topics);
    const ageDays = dayOffset;
    const enquiryStatus = ageDays < 2 ? r.pick(["new", "new", "contacted"] as const) : ageDays < 10 ? r.pick(["contacted", "in_progress", "converted", "new"] as const) : r.pick(["converted", "closed", "converted", "in_progress"] as const);
    const enquiryId = add("enquiries", {
      callId,
      customerName,
      phone: number,
      email: r.chance(0.35) ? `${customerName.toLowerCase().replace(/[^a-z]+/g, ".")}@example.com` : null,
      source: answered ? "answered_call" : "missed_call",
      status: enquiryStatus,
      assignedTo: r.chance(0.85) ? nextAssignee(enquiryStaff) : null,
      notes: topic,
      followUpDate: enquiryStatus === "converted" || enquiryStatus === "closed" ? null : addDays(today, r.int(-3, 5)),
      isSample: true,
      createdBy: null,
      createdAt: plusSeconds(endedAt, 10),
      updatedAt: plusSeconds(endedAt, 10 + r.int(60, 86_400)),
    });

    if (consent === "granted") {
      const sentAt = plusSeconds(endedAt, 30);
      const delivery = r.next();
      const msgStatus = delivery < 0.82 ? "delivered" : delivery < 0.94 ? "sent" : "failed";
      add("whatsapp_messages", {
        templateId: templates.get("missed_call_follow_up") ?? null,
        customerNumber: number,
        customerName,
        direction: "outbound",
        content: `Hi ${customerName.split(" ")[0]}, thanks for calling ${input.name}. Sorry we missed you! Reply here and tell us how we can help, or we'll call you back soon.`,
        status: msgStatus,
        failureReason: msgStatus === "failed" ? "Recipient is not on WhatsApp (demo)" : null,
        sentAt,
        deliveredAt: msgStatus === "delivered" ? plusSeconds(sentAt, r.int(2, 40)) : null,
        callId,
        enquiryId,
        isSample: true,
        createdAt: sentAt,
      });
      add("usage_records", { metric: "whatsapp_messages", quantity: 1, recordedFor: ymdInTz(sentAt, tz), sourceType: "whatsapp_message", sourceId: null, isSample: true, createdAt: sentAt });
      if (msgStatus === "delivered" && r.chance(0.55)) {
        const replyAt = plusSeconds(sentAt, r.int(120, 7200));
        add("whatsapp_messages", {
          templateId: null,
          customerNumber: number,
          customerName,
          direction: "inbound",
          content: `Hi, I was calling about: ${topic.toLowerCase()}. Can someone call me back?`,
          status: "delivered",
          failureReason: null,
          sentAt: replyAt,
          deliveredAt: replyAt,
          callId,
          enquiryId,
          isSample: true,
          createdAt: replyAt,
        });
      }
    }
  }

  // Enquiries from other channels.
  for (let i = 0; i < 14; i++) {
    const createdAt = new Date(now.getTime() - r.int(1, days * 24) * 3_600_000);
    const customerName = r.pick(input.customers);
    const source = r.pick(["whatsapp", "website", "website", "walk_in", "other"] as const);
    const st = r.pick(["new", "contacted", "in_progress", "converted", "closed"] as const);
    add("enquiries", {
      callId: null,
      customerName,
      phone: r.chance(0.7) ? callerNumber() : null,
      email: source === "website" ? `${customerName.toLowerCase().replace(/[^a-z]+/g, ".")}@example.com` : null,
      source,
      status: st,
      assignedTo: r.chance(0.8) ? nextAssignee(enquiryStaff) : null,
      notes: r.pick(input.topics),
      followUpDate: st === "converted" || st === "closed" ? null : addDays(today, r.int(-2, 7)),
      isSample: true,
      createdBy: source === "walk_in" ? admin.userId : null,
      createdAt,
      updatedAt: createdAt,
    });
  }

  // --- Billing ----------------------------------------------------------------------
  const monthStart = `${today.slice(0, 7)}-01`;
  const shiftMonth = (ymd: string, n: number) => {
    const [y = 1970, m = 1] = ymd.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    return d.toISOString().slice(0, 10);
  };
  add("subscriptions", {
    planId: input.plan.plan_id,
    planName: input.plan.plan_name,
    status: "active",
    billingInterval: "month",
    priceAmount: input.plan.plan_price,
    currency: "GBP",
    callMinutesAllowance: input.plan.call_minutes_allowance,
    whatsappMessageAllowance: input.plan.whatsapp_message_allowance,
    teamMemberLimit: input.plan.team_member_limit,
    currentPeriodStart: monthStart,
    currentPeriodEnd: shiftMonth(monthStart, 1),
    cancelAtPeriodEnd: false,
    isSample: true,
    createdAt: created,
    updatedAt: now,
  });
  const code = input.slug.split("-").map((w) => w[0]).join("").toUpperCase();
  for (let i = 3; i >= 1; i--) {
    const periodStart = shiftMonth(monthStart, -i);
    const periodEnd = shiftMonth(monthStart, -i + 1);
    const issuedAt = at(periodEnd, 9);
    const paidAt = new Date(issuedAt.getTime() + r.int(1, 5) * 86_400_000);
    const invoiceId = add("invoices", {
      invoiceNumber: `SAMPLE-${code}-${periodStart.slice(0, 7).replace("-", "")}-${orgId.toHexString().slice(-4).toUpperCase()}`,
      periodStart,
      periodEnd,
      amount: input.plan.plan_price,
      currency: "GBP",
      status: "paid",
      issuedAt,
      dueAt: new Date(issuedAt.getTime() + 14 * 86_400_000),
      paidAt,
      isSample: true,
    });
    add("payments", { invoiceId, amount: input.plan.plan_price, currency: "GBP", status: "succeeded", methodLabel: "Visa ending 4242 (sample)", paidAt, isSample: true });
  }

  // --- Support -------------------------------------------------------------------
  const ticketDefs = [
    {
      subject: "How do I connect our WhatsApp Business number?",
      description: "We'd like to start sending real WhatsApp follow-ups. What do you need from us to connect our number?",
      category: "integrations" as const,
      priority: "normal" as const,
      status: "awaiting_customer" as const,
      ago: 6,
      replies: [
        { type: "support" as const, name: "RingFlow Support", body: "Thanks for getting in touch! Live WhatsApp connections open in the next phase. We'll need your Meta Business Manager ID and the number you'd like to use. Could you send those over?" },
      ],
    },
    {
      subject: "Add a second admin to our account",
      description: "Our deputy manager needs admin access while I'm away next month.",
      category: "account" as const,
      priority: "low" as const,
      status: "resolved" as const,
      ago: 18,
      replies: [
        { type: "support" as const, name: "RingFlow Support", body: "You can do this yourself in Team Members: invite them and choose the Client Admin role." },
        { type: "customer" as const, name: admin.fullName, body: "Done, thank you!" },
      ],
    },
  ];
  for (const t of ticketDefs) {
    const createdAt = new Date(now.getTime() - t.ago * 86_400_000);
    const ticketId = new ObjectId();
    let last: Date | null = null;
    t.replies.forEach((reply, i) => {
      last = new Date(createdAt.getTime() + (i + 1) * 5 * 3_600_000);
      add("support_replies", { ticketId, authorId: reply.type === "customer" ? admin.userId : null, authorType: reply.type, authorName: reply.name, body: reply.body, isSample: true, createdAt: last });
    });
    add("support_tickets", {
      _id: ticketId,
      number: await nextSequence(db, "support_ticket_number"),
      subject: t.subject,
      description: t.description,
      category: t.category,
      priority: t.priority,
      status: t.status,
      createdBy: admin.userId,
      lastReplyAt: last,
      isSample: true,
      createdAt,
      updatedAt: last ?? createdAt,
    });
  }

  // --- Notifications and activity ------------------------------------------------------
  for (const m of input.members) {
    const items = [
      { category: "enquiry", title: "New enquiry from a missed call", body: "A caller asked for a WhatsApp follow-up.", link: "/app/enquiries", h: 2, read: false },
      { category: "call", title: "3 missed calls this morning", body: "Callers were sent a WhatsApp follow-up where they agreed to it.", link: "/app/calls?status=missed", h: 5, read: false },
      { category: "whatsapp", title: "A WhatsApp message failed", body: "The recipient isn't on WhatsApp (sample).", link: "/app/whatsapp?status=failed", h: 26, read: true },
      { category: "system", title: `Welcome to RingFlow, ${m.fullName.split(" ")[0]}`, body: "This workspace contains SAMPLE DATA so you can explore.", link: null, h: 24 * 7, read: true },
    ];
    for (const n of items) {
      const createdAt = new Date(now.getTime() - n.h * 3_600_000);
      add("notifications", { userId: m.userId, category: n.category, title: n.title, body: n.body, link: n.link, readAt: n.read ? createdAt : null, isSample: true, createdAt });
    }
  }
  const audit = (actorId: ObjectId, action: string, entityType: string, summary: string, hoursAgo: number) =>
    add("audit_logs", { actorId, action, entityType, entityId: null, summary, details: { sample: true }, createdAt: new Date(now.getTime() - hoursAgo * 3_600_000) });
  audit(admin.userId, "organization_settings.update", "organization_settings", "Updated business settings", 24 * 9);
  audit(admin.userId, "call_workflows.update", "call_workflows", "Updated workflow “Business hours: ring the team”", 24 * 6);
  for (const s of staff) {
    audit(admin.userId, "organization_members.insert", "organization_members", `Invited ${s.fullName}`, 24 * (days + 3));
    audit(s.userId, "enquiries.update", "enquiries", "Updated an enquiry", r.int(2, 96));
  }

  for (const [entity, docs] of batches) {
    if (docs.length) await db.collection(TENANT_COLLECTIONS[entity]).insertMany(docs);
  }
  return orgId;
}

/** Removes a sample organization and every tenant document it owns. Refuses non-sample organizations. */
export async function deleteSampleOrganization(db: Db, slug: string): Promise<boolean> {
  const org = await organizationsCol(db).findOne({ slug });
  if (!org) return false;
  if (!org.isSample) throw new Error(`${slug} is not a sample organization; refusing to delete it`);
  for (const name of Object.values(TENANT_COLLECTIONS)) await db.collection(name).deleteMany({ organizationId: org._id });
  await db.collection("integration_credentials").deleteMany({ organizationId: org._id });
  await organizationsCol(db).deleteOne({ _id: org._id });
  return true;
}
