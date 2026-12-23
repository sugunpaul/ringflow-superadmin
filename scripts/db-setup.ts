/**
 * Creates the Super Admin collections, validators and indexes, and checks the
 * shared Phase 1 indexes. Idempotent. The app also does this on first
 * connection; run it explicitly after deploying to see the report.
 *
 *   npm run db:setup
 */
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

async function main() {
  if (!process.env.MONGODB_URI) throw new Error("set MONGODB_URI in .env.local");
  const { getNativeDb, disconnectDb } = await import("@/lib/db/connection");
  const { ensureSchema } = await import("@/lib/db/schema-setup");
  try {
    const report = await ensureSchema(await getNativeDb(), { log: true });
    console.log(`Collections checked: ${report.collections.length}. Indexes checked: ${report.indexes.length}.`);
    if (report.indexErrors.length) {
      console.warn(`${report.indexErrors.length} index(es) could not be built:`);
      for (const e of report.indexErrors) console.warn(`  ${e.collection}: ${e.error}`);
      process.exitCode = 2;
    }
  } finally {
    await disconnectDb();
  }
}

main().catch((error: unknown) => {
  console.error("db:setup:", error instanceof Error ? error.message : error);
  process.exit(1);
});
