import mongoose, { Schema } from "mongoose";

/** Validate updates too (updateOne / findOneAndUpdate), not only create/save. */
mongoose.set("runValidators", true);

export { Schema };
export const { ObjectId: OID, Mixed } = Schema.Types;

/**
 * Options shared by every model: no `__v`, keep empty objects (Phase 1 reads
 * `publicConfig: {}`), never auto-index. Used as `new Schema(def, opts(...))`:
 * calling `new Schema` directly with the literal definition is what lets
 * Mongoose infer the document types (a wrapper around the constructor loses them).
 */
export function opts<const O extends object = Record<never, never>>(collection: string, extra?: O) {
  return { collection, versionKey: false as const, minimize: false, strict: true, autoIndex: false, autoCreate: false, ...(extra as O) };
}

/**
 * Registers a model once per process and reuses it afterwards.
 *
 * Next.js evaluates this module more than once in one server process (route
 * handlers and the React Server Components layer are separate module graphs;
 * hot reloads re-evaluate too). Never replace an existing model here:
 * `deleteModel` also unregisters the model's collection from the connection,
 * so models already handed out by the first evaluation would stay "buffering"
 * forever once the connection opens (every query times out after 10 s).
 * Schema edits during development therefore need a dev-server restart.
 */
export function model<S extends Schema>(name: string, s: S) {
  const create = () => mongoose.model(name, s);
  return (mongoose.models[name] as ReturnType<typeof create> | undefined) ?? create();
}

/** Index on organizationId plus more keys, named exactly like Phase 1 (`organizationId_<keys>`). */
export function byOrg(s: Schema, ...more: [string, 1 | -1][]) {
  s.index(Object.fromEntries([["organizationId", 1], ...more]), { name: ["organizationId", ...more.map(([k]) => k)].join("_") });
}

export const timestamps = { timestamps: { createdAt: "createdAt", updatedAt: "updatedAt" } } as const;
export const createdOnly = { timestamps: { createdAt: "createdAt", updatedAt: false } } as const;

/** Tenant-owned documents always carry their organization (required, indexed). */
export const tenant = { organizationId: { type: OID, ref: "Organization", required: true } } as const;

export const trimmed = (max: number, required = false) => ({ type: String, trim: true, maxlength: max, required });
export const nullableString = (max: number) => ({ type: String, trim: true, maxlength: max, default: null });
