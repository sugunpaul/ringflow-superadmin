import { Types } from "mongoose";

export type ObjectId = Types.ObjectId;
export const ObjectId = Types.ObjectId;

const OBJECT_ID = /^[0-9a-f]{24}$/i;

/** Strict check: exactly 24 hex characters (Mongoose's isValid also accepts any 12-character string). */
export function isObjectIdString(value: unknown): value is string {
  return typeof value === "string" && OBJECT_ID.test(value);
}

/** Parses an id from a URL, query string or JSON body. Anything malformed becomes null. */
export function parseObjectId(value: unknown): ObjectId | null {
  return isObjectIdString(value) ? new Types.ObjectId(value) : null;
}

/** For ids already validated (zod `objectIdString`): converts, and throws on anything malformed. */
export function toObjectId(value: string): ObjectId {
  const id = parseObjectId(value);
  if (!id) throw new TypeError("Malformed id");
  return id;
}

export const hex = (id: { toHexString(): string } | null | undefined): string | null => (id ? id.toHexString() : null);

type Plain = string | number | boolean | null | Plain[] | { [key: string]: Plain };

/**
 * Converts a lean MongoDB document into JSON-safe data for API responses and
 * Client Components: `_id` → `id`, ObjectId → hex string, Date → ISO string.
 * Field names keep their camelCase.
 */
export function serialize<T = Record<string, unknown>>(doc: unknown): T {
  return convert(doc) as T;
}

function convert(value: unknown): Plain {
  if (value === null || value === undefined) return null;
  if (value instanceof Types.ObjectId) return value.toHexString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(convert);
  if (typeof value === "object") {
    // Other BSON values (Decimal128, Long, ObjectId from another bson copy).
    const bson = value as { _bsontype?: string; toHexString?: () => string; toString(): string };
    if (bson._bsontype === "ObjectId" && bson.toHexString) return bson.toHexString();
    if (bson._bsontype) return Number(bson.toString());
    const out: Record<string, Plain> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k === "_id" ? "id" : k] = convert(v);
    }
    return out;
  }
  return value as Plain;
}
