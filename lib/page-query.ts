import "server-only";

import { notFound } from "next/navigation";
import type { z } from "zod";
import { isObjectIdString, toObjectId, type ObjectId } from "@/lib/db/ids";
import { queryObject } from "@/lib/validation/common";

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * Parses page search params with the same schema the API uses. Invalid input
 * never errors a page: it falls back to the schema's defaults.
 */
export async function pageQuery<S extends z.ZodType>(schema: S, searchParams: Promise<SearchParams>): Promise<z.output<S>> {
  const raw = queryObject(await searchParams);
  // Operator-looking keys are simply ignored by the (non-passthrough) schemas.
  const parsed = schema.safeParse(raw);
  return parsed.success ? parsed.data : schema.parse({});
}

/** Raw first values, for keeping filters in links. */
export async function rawQuery(searchParams: Promise<SearchParams>): Promise<Record<string, string>> {
  return queryObject(await searchParams);
}

/** A route [id] as an ObjectId, or the 404 page (malformed ids never reach the database). */
export async function routeId(params: Promise<{ id: string }>): Promise<ObjectId> {
  const { id } = await params;
  if (!isObjectIdString(id)) notFound();
  return toObjectId(id);
}

/** True when a service threw "not found" (404), so the page can show the 404 page. */
export function isNotFound(error: unknown): boolean {
  return (error as { status?: number } | null)?.status === 404;
}
