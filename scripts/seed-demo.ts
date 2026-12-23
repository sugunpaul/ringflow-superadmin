/**
 * Creates the two demo organizations (Sunrise Hotel, Green Valley Resorts),
 * sample plans and sample leads. Everything is SAMPLE DATA. Idempotent.
 *
 *   npm run seed:demo             # create what's missing
 *   npm run seed:demo -- --reset  # delete and recreate the demo organizations
 *
 * Reads MONGODB_URI / MONGODB_DB from .env.local. Demo CLIENT logins (for the
 * Phase 1 workspace) use DEMO_USER_PASSWORD; on a local database (localhost) a
 * default is used when it isn't set. Refuses to run in production. It never
 * creates a Super Admin (use `npm run setup:super-admin`), and no demo
 * credential is ever shipped to the browser.
 */
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

/** Only ever used against a database on this machine; same default as Phase 1's seed. */
const LOCAL_DEMO_PASSWORD = "RingflowDemo2026!";

function fail(message: string): never {
  console.error(`seed:demo: ${message}`);
  process.exit(1);
}

const uri = process.env.MONGODB_URI;
const reset = process.argv.includes("--reset");
if (!uri) fail("set MONGODB_URI in .env.local (run `npm run db:local` for a local database)");
if (process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production") fail("refusing to seed demo data in production");

const isLocal = /^mongodb:\/\/(?:[^@/]*@)?(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:[/?]|$)/.test(uri);
const password = process.env.DEMO_USER_PASSWORD || (isLocal ? LOCAL_DEMO_PASSWORD : undefined);
if (!password) fail("set DEMO_USER_PASSWORD (12+ characters) for the demo logins; a default is only used for a local database");
if (password.length < 12 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) fail("DEMO_USER_PASSWORD needs 12+ characters with a letter and a number");

async function main() {
  // Imported after dotenv so the server env module sees MONGODB_URI.
  const { seedDemo } = await import("./demo/seed");
  const { disconnectDb } = await import("@/lib/db/connection");
  const { DEMO_ORGANIZATIONS } = await import("./demo/organizations");
  try {
    const result = await seedDemo({ password: password!, reset, log: (line) => console.log(line) });
    for (const org of DEMO_ORGANIZATIONS) {
      console.log(`  ${org.name}`);
      for (const user of org.users) console.log(`    ${user.role === "client_admin" ? "Client Admin" : "Staff       "}  ${user.email}`);
    }
    console.log(`Sample plans: ${result.plans}. New sample leads: ${result.leads}.`);
    console.log(process.env.DEMO_USER_PASSWORD ? "Demo client logins use the password in DEMO_USER_PASSWORD." : "Demo client logins use the local demo password (see scripts/seed-demo.ts).");
    console.log("Everything created is labelled SAMPLE DATA. Demo integrations are never live.");
  } finally {
    await disconnectDb();
  }
}

main().catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)));
