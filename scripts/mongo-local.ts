/**
 * A local MongoDB for development, with no install needed:
 *
 *   npm run db:local
 *
 * Runs a single-node replica set (so multi-document transactions work, like
 * Atlas) on 127.0.0.1:27017, keeping data in .data/mongodb between runs. Set
 * MONGODB_URI=mongodb://127.0.0.1:27017/?replicaSet=rs0 in .env.local. The
 * Phase 1 apps can use the same database (mongodb://127.0.0.1:27017 works too).
 */
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { MongoMemoryReplSet } from "mongodb-memory-server";

const port = Number(process.env.MONGO_LOCAL_PORT ?? 27017);
const dbPath = resolve(".data/mongodb");

async function main() {
  mkdirSync(dbPath, { recursive: true });
  const replSet = await MongoMemoryReplSet.create({
    replSet: { name: "rs0", count: 1, storageEngine: "wiredTiger", ip: "127.0.0.1" },
    instanceOpts: [{ port, dbPath }],
  });
  await replSet.waitUntilRunning();
  console.log(`MongoDB replica set rs0 is running at mongodb://127.0.0.1:${port}/?replicaSet=rs0 (data in ${dbPath})`);
  console.log("Press Ctrl+C to stop.");

  const stop = async () => {
    await replSet.stop({ doCleanup: false });
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

main().catch((error: unknown) => {
  console.error("db:local:", error instanceof Error ? error.message : error);
  process.exit(1);
});
