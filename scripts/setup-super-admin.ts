/**
 * Creates a Super Admin. This server-side script is the ONLY way to create
 * one: there is no sign-up page and no API that grants platformRole.
 *
 *   SUPER_ADMIN_PASSWORD='…' npm run setup:super-admin -- --email ops@example.com --name "Ops Lead"
 *   (PowerShell: $env:SUPER_ADMIN_PASSWORD='…'; npm run setup:super-admin -- --email … --name …)
 *
 * Options:
 *   --email      required, a dedicated address (not an existing RingFlow user)
 *   --name       required, full name
 *   --verified   mark the email as verified now (otherwise a verification link
 *                is emailed, or printed when email isn't configured locally)
 *
 * The password is read from SUPER_ADMIN_PASSWORD, never from the command line
 * (which would leave it in shell history). Needs MONGODB_URI (.env.local).
 */
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

function fail(message: string): never {
  console.error(`setup:super-admin: ${message}`);
  process.exit(1);
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const email = arg("email")?.trim().toLowerCase();
const fullName = arg("name")?.trim();
const verified = process.argv.includes("--verified");
const password = process.env.SUPER_ADMIN_PASSWORD;

if (!process.env.MONGODB_URI) fail("set MONGODB_URI in .env.local");
if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail("pass --email with a valid address");
if (!fullName || fullName.length > 120) fail("pass --name with the person's full name");
if (!password) fail("set SUPER_ADMIN_PASSWORD in the environment (12+ characters with a letter and a number)");

async function main() {
  const { createSuperAdmin } = await import("@/lib/services/auth");
  const { disconnectDb } = await import("@/lib/db/connection");
  const { password: passwordSchema } = await import("@/lib/validation/auth");
  const check = passwordSchema.safeParse(password);
  if (!check.success) fail(check.error.issues[0]?.message ?? "the password doesn't meet the policy");
  try {
    const { userId, verificationLink } = await createSuperAdmin({ email: email!, fullName: fullName!, password: password!, verified });
    console.log(`Super Admin created: ${email} (${userId.toHexString()})`);
    if (verified) console.log("Email marked as verified. Sign in at /super-admin/login.");
    else if (verificationLink) console.log(`Verify the email address before signing in:\n  ${verificationLink}`);
    else console.log("A verification email was sent. Verify the address before signing in.");
  } finally {
    await disconnectDb();
  }
}

main().catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)));
