import assert from "node:assert/strict";
import test from "node:test";
import { checkPasswordStrength, hashPassword, verifyPassword } from "./auth/password.mjs";
import { issueSession, issuePending, parseCookies, readPending, readSession, sign, verify } from "./auth/session.mjs";
import {
  base32Decode,
  base32Encode,
  decryptSecret,
  encryptSecret,
  generateSecret,
  hotp,
  timeStep,
  verifyTotp,
} from "./auth/totp.mjs";

process.env.AUTH_SECRET = "test-secret-".padEnd(48, "x");

test("a password verifies only against its own hash", async () => {
  const hash = await hashPassword("correct horse battery staple");
  assert.match(hash, /^scrypt\$65536\$8\$1\$/);
  assert.equal(await verifyPassword("correct horse battery staple", hash), true);
  assert.equal(await verifyPassword("correct horse battery stapl", hash), false);
  assert.equal(await verifyPassword("anything", "not-a-hash"), false);
});

test("password rules ask for length and variety", () => {
  assert.equal(checkPasswordStrength("short").ok, false);
  assert.equal(checkPasswordStrength("aaaaaaaaaaaaaaaa").ok, false);
  assert.equal(checkPasswordStrength("owner@stonehouse.io".padEnd(12, "!"), "owner@stonehouse.io").ok, false);
  assert.equal(checkPasswordStrength("correct horse battery staple").ok, true);
});

test("session tokens reject tampering, expiry, and the wrong purpose", () => {
  const now = Date.now();
  const user = { id: "user-1", sessionVersion: 3 };
  const { token } = issueSession(user, now);
  assert.equal(readSession(token, now)?.uid, "user-1");
  assert.equal(readSession(token, now + 13 * 60 * 60 * 1000), null);

  const [body, signature] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ uid: "owner", sv: 1, exp: now + 1e9 })).toString("base64url");
  assert.equal(readSession(`${forged}.${signature}`, now), null);
  assert.equal(readSession(`${body}.${signature}x`, now), null);
  assert.equal(readSession("", now), null);

  const pending = issuePending(user, now).token;
  assert.equal(readSession(pending, now), null, "a pending token is not a session");
  assert.equal(readPending(token, now), null, "a session is not a pending token");
  assert.equal(readPending(pending, now)?.uid, "user-1");
  assert.equal(readPending(pending, now + 11 * 60 * 1000), null);
});

test("a session stops at seven days even if it is kept active", () => {
  const start = Date.now();
  const later = start + 6.9 * 24 * 60 * 60 * 1000;
  const refreshed = issueSession({ id: "u", sessionVersion: 1 }, later, start);
  assert.ok(refreshed.maxAge <= 0.1 * 24 * 60 * 60 + 1);
});

test("cookie parsing keeps the first value for a name", () => {
  assert.deepEqual(parseCookies("a=1; sh_admin=abc.def; a=2"), { a: "1", sh_admin: "abc.def" });
  assert.equal(verify("a.b.c", "session"), null);
  assert.ok(sign({ exp: Date.now() + 1000 }, "session").includes("."));
});

test("base32 round-trips", () => {
  const bytes = Buffer.from("12345678901234567890");
  assert.equal(base32Encode(bytes), "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  assert.deepEqual(base32Decode(base32Encode(bytes)), bytes);
  assert.equal(base32Decode(generateSecret()).length, 20);
});

test("one-time codes match the RFC 6238 test value", () => {
  const secret = Buffer.from("12345678901234567890");
  assert.equal(hotp(secret, Math.floor(59 / 30), 8), "94287082");
  assert.equal(hotp(secret, Math.floor(1111111109 / 30), 8), "07081804");
});

test("a code works once, tolerates one step of drift, and rejects replays", () => {
  const secretText = generateSecret();
  const secret = base32Decode(secretText);
  const now = Date.UTC(2026, 11, 4, 12, 0, 10);
  const step = timeStep(now);

  assert.equal(verifyTotp(secretText, hotp(secret, step), { now }), step);
  assert.equal(verifyTotp(secretText, hotp(secret, step - 1), { now }), step - 1);
  assert.equal(verifyTotp(secretText, hotp(secret, step + 3), { now }), null);
  assert.equal(verifyTotp(secretText, hotp(secret, step), { now, lastStep: step }), null);
  assert.equal(verifyTotp(secretText, "12345", { now }), null);
  assert.equal(verifyTotp(secretText, "abcdef", { now }), null);
  assert.equal(verifyTotp(secretText, ` ${hotp(secret, step).slice(0, 3)} ${hotp(secret, step).slice(3)} `, { now }), step);
});

test("stored authenticator secrets are encrypted and tamper-evident", () => {
  const secret = generateSecret();
  const stored = encryptSecret(secret);
  assert.equal(stored.includes(secret), false);
  assert.equal(decryptSecret(stored), secret);
  const parts = stored.split(".");
  parts[3] = Buffer.from("tampered").toString("base64url");
  assert.throws(() => decryptSecret(parts.join(".")));
});
