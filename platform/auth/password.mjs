import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);

const N = 65536;
const R = 8;
const P = 1;
const KEY_LENGTH = 64;
const MAX_MEMORY = 160 * 1024 * 1024;

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 200;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(String(password), salt, KEY_LENGTH, { N, r: R, p: P, maxmem: MAX_MEMORY });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

export async function verifyPassword(password, stored) {
  const parts = String(stored ?? "").split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltText, keyText] = parts;
  const salt = Buffer.from(saltText, "base64url");
  const expected = Buffer.from(keyText, "base64url");
  if (!expected.length) return false;
  const key = await scryptAsync(String(password), salt, expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: MAX_MEMORY,
  });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

let dummy;
/** Run a full hash check for unknown accounts so the response time does not reveal them. */
export async function burnPasswordCheck(password) {
  dummy ??= await hashPassword("not-a-real-password");
  await verifyPassword(String(password).slice(0, MAX_PASSWORD_LENGTH), dummy);
}

export function checkPasswordStrength(password, email = "") {
  const value = String(password ?? "");
  if (value.length < MIN_PASSWORD_LENGTH) {
    return { ok: false, message: `Use at least ${MIN_PASSWORD_LENGTH} characters.` };
  }
  if (value.length > MAX_PASSWORD_LENGTH) {
    return { ok: false, message: `Use ${MAX_PASSWORD_LENGTH} characters or fewer.` };
  }
  if (new Set(value).size < 5) {
    return { ok: false, message: "Use a password with more variety. A passphrase of several words works well." };
  }
  if (email && value.toLowerCase() === String(email).toLowerCase()) {
    return { ok: false, message: "The password cannot be your email address." };
  }
  return { ok: true, message: "" };
}
