import { hkdfSync } from "node:crypto";

export class AuthNotConfigured extends Error {
  constructor() {
    super("AUTH_SECRET is missing or shorter than 32 characters.");
    this.name = "AuthNotConfigured";
  }
}

export function authConfigured() {
  return String(process.env.AUTH_SECRET ?? "").length >= 32;
}

/** One secret in the environment; a separate key per purpose is derived from it. */
export function deriveKey(purpose) {
  if (!authConfigured()) throw new AuthNotConfigured();
  return Buffer.from(
    hkdfSync("sha256", process.env.AUTH_SECRET, "stone-house-event-platform", purpose, 32),
  );
}
