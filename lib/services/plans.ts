import "server-only";

import { conflict, notFound } from "@/lib/api/errors";
import { connectDb } from "@/lib/db/connection";
import { serialize, type ObjectId } from "@/lib/db/ids";
import { Subscription, SubscriptionPlan } from "@/lib/db/models";
import { recordAudit, type Actor } from "@/lib/services/audit";
import type { CreatePlanInput, UpdatePlanInput } from "@/lib/validation/billing";

export interface PlanRow {
  id: string;
  code: string;
  name: string;
  description: string;
  currency: string;
  monthlyPrice: number;
  yearlyPrice: number;
  includedCallMinutes: number;
  whatsappMessageLimit: number;
  phoneNumberLimit: number;
  teamMemberLimit: number;
  features: string[];
  usageLimits: { hardLimit: boolean; overageCallMinuteRate: number; overageMessageRate: number };
  trialDays: number;
  isActive: boolean;
  isPublic: boolean;
  sortOrder: number;
  isSample: boolean;
  subscribers?: number;
  createdAt: string;
  updatedAt: string;
}

export async function listPlans(opts: { activeOnly?: boolean } = {}): Promise<PlanRow[]> {
  await connectDb();
  const plans = await SubscriptionPlan.find(opts.activeOnly ? { isActive: true } : {}).sort({ sortOrder: 1, monthlyPrice: 1 }).lean();
  const counts = await Subscription.aggregate<{ _id: string; n: number }>([{ $match: { status: { $ne: "canceled" } } }, { $group: { _id: "$planId", n: { $sum: 1 } } }]);
  const byCode = new Map(counts.map((c) => [c._id, c.n]));
  return plans.map((p) => ({ ...serialize<PlanRow>(p), subscribers: byCode.get(p.code) ?? 0 }));
}

export async function getPlan(id: ObjectId): Promise<PlanRow> {
  await connectDb();
  const plan = await SubscriptionPlan.findById(id).lean();
  if (!plan) throw notFound("Plan");
  return serialize<PlanRow>(plan);
}

function toDoc(input: Partial<CreatePlanInput>) {
  const { hardLimit, overageCallMinuteRate, overageMessageRate, ...rest } = input;
  const doc: Record<string, unknown> = { ...rest };
  if (hardLimit !== undefined) doc["usageLimits.hardLimit"] = hardLimit;
  if (overageCallMinuteRate !== undefined) doc["usageLimits.overageCallMinuteRate"] = overageCallMinuteRate;
  if (overageMessageRate !== undefined) doc["usageLimits.overageMessageRate"] = overageMessageRate;
  return doc;
}

export async function createPlan(actor: Actor, input: CreatePlanInput): Promise<PlanRow> {
  await connectDb();
  if (await SubscriptionPlan.exists({ code: input.code })) throw conflict("A plan with that code already exists.");
  const { hardLimit, overageCallMinuteRate, overageMessageRate, ...rest } = input;
  const plan = await SubscriptionPlan.create({ ...rest, usageLimits: { hardLimit, overageCallMinuteRate, overageMessageRate }, createdBy: actor.userId, updatedBy: actor.userId });
  await recordAudit(actor, { action: "plan.created", entityType: "subscription_plans", entityId: plan._id, summary: `Plan created: ${plan.name} (${plan.code})`, details: { monthlyPrice: plan.monthlyPrice, yearlyPrice: plan.yearlyPrice, currency: plan.currency } });
  return serialize<PlanRow>(plan.toObject());
}

/** Edits the catalogue only. Existing subscriptions keep the terms they were assigned with. */
export async function updatePlan(actor: Actor, id: ObjectId, input: UpdatePlanInput): Promise<PlanRow> {
  await connectDb();
  const before = await SubscriptionPlan.findById(id).lean();
  if (!before) throw notFound("Plan");
  const updated = await SubscriptionPlan.findByIdAndUpdate(id, { $set: { ...toDoc(input), updatedBy: actor.userId } }, { returnDocument: "after" }).lean();
  const changed = Object.keys(input).filter((k) => JSON.stringify((before as Record<string, unknown>)[k] ?? (before.usageLimits as Record<string, unknown>)?.[k]) !== JSON.stringify((input as Record<string, unknown>)[k]));
  await recordAudit(actor, { action: "plan.updated", entityType: "subscription_plans", entityId: id, summary: `Plan updated: ${before.name}`, details: { changed } });
  return serialize<PlanRow>(updated);
}
