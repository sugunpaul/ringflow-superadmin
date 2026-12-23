import "server-only";

import { connectDb } from "@/lib/db/connection";
import { PlatformSettings } from "@/lib/db/models";
import { serialize } from "@/lib/db/ids";
import type { PlatformSettingsInput } from "@/lib/validation/settings";
import { recordAudit, type Actor } from "@/lib/services/audit";

export interface PlatformSettingsValues {
  platform: { name: string; supportEmail: string | null; supportPhone: string | null; website: string | null; timezone: string };
  branding: { primaryColor: string; accentColor: string; logoUrl: string | null; emailFooter: string | null };
  defaults: { planCode: string | null; trialDays: number; currency: string; billingInterval: "month" | "year"; invoiceDueDays: number };
  notifications: { emailOnNewLead: boolean; emailOnNewTicket: boolean; emailOnFailedPayment: boolean; alertEmail: string | null };
  security: { sessionHours: number; idleTimeoutMinutes: number; maxLoginAttempts: number; passwordMinLength: number };
  config: { maintenanceMode: boolean; allowClientSignups: boolean };
  updatedAt: string | null;
}

const CACHE_MS = 30_000;
const cache = globalThis as unknown as { __rfPlatformSettings?: { at: number; value: PlatformSettingsValues } };

/** The settings document, created with defaults on first use. Cached per process for 30 seconds. */
export async function getPlatformSettings(): Promise<PlatformSettingsValues> {
  const hit = cache.__rfPlatformSettings;
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  await connectDb();
  const doc = await PlatformSettings.findOneAndUpdate({ key: "platform" }, { $setOnInsert: { key: "platform" } }, { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }).lean();
  const s = serialize<Record<string, unknown>>(doc);
  const value = {
    platform: s.platform,
    branding: s.branding,
    defaults: s.defaults,
    notifications: s.notifications,
    security: s.security,
    config: s.config,
    updatedAt: (s.updatedAt as string | null) ?? null,
  } as PlatformSettingsValues;
  cache.__rfPlatformSettings = { at: Date.now(), value };
  return value;
}

export function invalidatePlatformSettings() {
  cache.__rfPlatformSettings = undefined;
}

export async function updatePlatformSettings(actor: Actor, input: PlatformSettingsInput): Promise<PlatformSettingsValues> {
  await connectDb();
  const before = await getPlatformSettings();
  const set: Record<string, unknown> = { updatedBy: actor.userId };
  const changed: string[] = [];
  for (const [section, values] of Object.entries(input)) {
    for (const [key, value] of Object.entries(values as Record<string, unknown>)) {
      set[`${section}.${key}`] = value;
      const prev = (before as unknown as Record<string, Record<string, unknown>>)[section]?.[key];
      if (JSON.stringify(prev ?? null) !== JSON.stringify(value ?? null)) changed.push(`${section}.${key}`);
    }
  }
  await PlatformSettings.updateOne({ key: "platform" }, { $set: set }, { upsert: true });
  invalidatePlatformSettings();
  await recordAudit(actor, { action: "platform_settings.update", entityType: "platform_settings", summary: `Platform settings updated (${changed.length} change${changed.length === 1 ? "" : "s"})`, details: { changed } });
  return getPlatformSettings();
}
