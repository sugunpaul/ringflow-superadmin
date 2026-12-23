import { randomBytes, scrypt, type ScryptOptions } from "node:crypto";

/**
 * Demo CLIENT users sign in to the Phase 1 apps (ringflow-main, ringflow-admin),
 * which verify scrypt hashes in this exact format: scrypt$N$r$p$salt$hash
 * (base64url). Super Admins use bcrypt (lib/auth/crypto.ts) instead, so a
 * Super Admin password can't be used to sign in to a client workspace.
 */
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, keylen: 64, maxmem: 64 * 1024 * 1024 } as const;

function scryptAsync(password: string, salt: Buffer, keylen: number, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => scrypt(password, salt, keylen, options, (err, key) => (err ? reject(err) : resolve(key))));
}

export async function phase1PasswordHash(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, SCRYPT.keylen, SCRYPT);
  return ["scrypt", SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString("base64url"), key.toString("base64url")].join("$");
}
