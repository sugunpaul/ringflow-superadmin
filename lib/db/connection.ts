import "server-only";

import mongoose, { type ClientSession, type Connection, type mongo } from "mongoose";
import { serverEnv } from "@/lib/env.server";

/**
 * One Mongoose connection per server process, reused by every request.
 *
 * - The connection promise lives on globalThis so Next.js hot reloads and
 *   concurrent first requests share a single pool instead of opening new ones.
 * - On first connect it runs `ensureSchema` (collections, validators,
 *   indexes) once; a failure is not cached, so the next request retries.
 * - Production settings for MongoDB Atlas: bounded pool, retryable writes and
 *   reads, majority write concern, fast server selection failure.
 * - Mongoose never auto-creates collections or indexes: lib/db/schema-setup.ts
 *   owns them, because the collections are shared with Phase 1 and their
 *   index names must match exactly.
 */

export class DatabaseNotConfiguredError extends Error {
  constructor() {
    super("MONGODB_URI is not set");
    this.name = "DatabaseNotConfiguredError";
  }
}

interface State {
  conn: Connection;
  ready: Promise<Connection>;
  transactions?: Promise<boolean>;
}

const globalForMongoose = globalThis as unknown as { _ringflowSuperAdminDb?: State };

mongoose.set("autoIndex", false);
mongoose.set("autoCreate", false);
mongoose.set("strictQuery", false);

export function isDatabaseConfigured(): boolean {
  return Boolean(serverEnv.mongodbUri);
}

/** The ready connection. Collections, validators and indexes exist once this resolves. */
export function connectDb(): Promise<Connection> {
  const uri = serverEnv.mongodbUri;
  if (!uri) return Promise.reject(new DatabaseNotConfiguredError());
  const existing = globalForMongoose._ringflowSuperAdminDb;
  if (existing) return existing.ready;

  const conn = mongoose.connection;
  const ready = mongoose
    .connect(uri, {
      dbName: serverEnv.mongodbDb,
      appName: "ringflow-super-admin",
      maxPoolSize: serverEnv.mongodbMaxPool,
      minPoolSize: 0,
      serverSelectionTimeoutMS: 8000,
      socketTimeoutMS: 45_000,
      retryWrites: true,
      retryReads: true,
      writeConcern: { w: "majority" },
      autoIndex: false,
      autoCreate: false,
    })
    .then(async () => {
      const { ensureSchema } = await import("@/lib/db/schema-setup");
      await ensureSchema(nativeDb(conn));
      return conn;
    })
    .catch(async (error: unknown) => {
      globalForMongoose._ringflowSuperAdminDb = undefined;
      await mongoose.disconnect().catch(() => {});
      throw error;
    });
  globalForMongoose._ringflowSuperAdminDb = { conn, ready };
  return ready;
}

function nativeDb(conn: Connection): mongo.Db {
  const db = conn.db;
  if (!db) throw new Error("MongoDB connection has no database handle");
  return db;
}

/** The native driver Db (for aggregation pipelines across collections and the sample-data generator). */
export async function getNativeDb(): Promise<mongo.Db> {
  return nativeDb(await connectDb());
}

/** For scripts and tests: closes the shared connection so the process can exit. */
export async function disconnectDb(): Promise<void> {
  const current = globalForMongoose._ringflowSuperAdminDb;
  globalForMongoose._ringflowSuperAdminDb = undefined;
  if (current) await mongoose.disconnect();
}

/** Transactions need a replica set or sharded cluster (Atlas always is; a standalone local mongod is not). */
export async function supportsTransactions(): Promise<boolean> {
  const conn = await connectDb();
  const state = globalForMongoose._ringflowSuperAdminDb!;
  state.transactions ??= nativeDb(conn)
    .admin()
    .command({ hello: 1 })
    .then((hello) => Boolean(hello.setName) || hello.msg === "isdbgrid")
    .catch(() => false);
  return state.transactions;
}

/**
 * Runs `fn` in a MongoDB transaction when the deployment supports them, with
 * the driver's automatic retry of transient errors. On a standalone server it
 * runs without one (session = null) and says so once in the log.
 * Every write inside `fn` must pass `{ session }`.
 */
export async function withTransaction<T>(fn: (session: ClientSession | null) => Promise<T>): Promise<T> {
  const conn = await connectDb();
  if (!(await supportsTransactions())) {
    warnNoTransactions();
    return fn(null);
  }
  const session = await conn.startSession();
  try {
    let result: T | undefined;
    await session.withTransaction(
      async () => {
        result = await fn(session);
      },
      { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } },
    );
    return result as T;
  } finally {
    await session.endSession();
  }
}

let warned = false;
function warnNoTransactions() {
  if (warned || serverEnv.isTest) return;
  warned = true;
  console.warn("[db] MongoDB is a standalone server: multi-document writes run without transactions. Use a replica set (Atlas) in production.");
}
