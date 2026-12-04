import { randomUUID } from "node:crypto";
import {
  appendAudit,
  claimMfaStep,
  createStaff,
  findStaffByEmail,
  findStaffById,
  initMfaSecret,
  updateStaff,
} from "../store.mjs";
import { burnPasswordCheck, checkPasswordStrength, hashPassword, verifyPassword, MAX_PASSWORD_LENGTH } from "./password.mjs";
import { decryptSecret, encryptSecret, generateSecret, verifyTotp } from "./totp.mjs";
import { ROLES } from "../permissions.mjs";

const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;

export function isLocked(user, now) {
  return Boolean(user.lockedUntil) && new Date(user.lockedUntil).getTime() > now;
}

async function registerFailure(user, now) {
  const failures = (user.failedAttempts ?? 0) + 1;
  if (failures >= MAX_FAILURES) {
    await updateStaff(user.id, { failedAttempts: 0, lockedUntil: new Date(now + LOCK_MS).toISOString() });
    await appendAudit({ actorId: user.id, action: "account_locked", objectType: "staff_user", objectId: user.id });
  } else {
    await updateStaff(user.id, { failedAttempts: failures });
  }
}

export function validateNewAccount({ name, email, password }) {
  const errors = [];
  const cleanName = String(name ?? "").trim();
  const cleanEmail = String(email ?? "").trim().toLowerCase();
  if (!cleanName || cleanName.length > 80) errors.push("Enter a name of 80 characters or fewer.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 254) {
    errors.push("Enter a valid email address.");
  }
  const strength = checkPasswordStrength(password, cleanEmail);
  if (!strength.ok) errors.push(strength.message);
  return { ok: errors.length === 0, errors, name: cleanName, email: cleanEmail };
}

export async function createFirstOwner({ name, email, password }) {
  const checked = validateNewAccount({ name, email, password });
  if (!checked.ok) return { ok: false, errors: checked.errors };
  const user = await createStaff(
    {
      id: randomUUID(),
      email: checked.email,
      name: checked.name,
      role: "owner",
      passwordHash: await hashPassword(password),
    },
    { onlyIfEmpty: true },
  );
  if (!user) return { ok: false, errors: ["Setup has already been completed."] };
  await appendAudit({ actorId: user.id, action: "owner_created", objectType: "staff_user", objectId: user.id });
  return { ok: true, user };
}

export async function addStaffAccount({ name, email, password, role }) {
  if (!ROLES.includes(role)) return { ok: false, errors: ["Unknown role."] };
  const checked = validateNewAccount({ name, email, password });
  if (!checked.ok) return { ok: false, errors: checked.errors };
  const user = await createStaff({
    id: randomUUID(),
    email: checked.email,
    name: checked.name,
    role,
    passwordHash: await hashPassword(password),
  });
  if (!user) return { ok: false, errors: ["An account with that email already exists."] };
  await appendAudit({ actorId: user.id, action: "staff_created", objectType: "staff_user", objectId: user.id, after: { role } });
  return { ok: true, user };
}

/** First sign-in step. Unknown, disabled, and locked accounts all look the same to the caller. */
export async function checkPassword(email, password, now) {
  const given = String(password ?? "");
  const user = given.length <= MAX_PASSWORD_LENGTH ? await findStaffByEmail(email) : null;
  if (!user || user.disabled || isLocked(user, now)) {
    await burnPasswordCheck(given);
    return { status: "invalid" };
  }
  if (!(await verifyPassword(given, user.passwordHash))) {
    await registerFailure(user, now);
    await appendAudit({ actorId: user.id, action: "login_failed", objectType: "staff_user", objectId: user.id });
    return { status: "invalid" };
  }
  return { status: "ok", user };
}

/** Returns the authenticator secret for enrollment, creating it the first time. */
export async function authenticatorSecretFor(user) {
  if (user.mfaEnabledAt) return null;
  const stored = await initMfaSecret(user.id, encryptSecret(generateSecret()));
  return stored ? decryptSecret(stored) : null;
}

async function checkCode(user, code, now) {
  const fresh = await findStaffById(user.id);
  if (!fresh || fresh.disabled || isLocked(fresh, now) || !fresh.mfaSecretEnc) return { status: "invalid" };
  const step = verifyTotp(decryptSecret(fresh.mfaSecretEnc), code, { now, lastStep: fresh.mfaLastStep });
  if (step === null || !(await claimMfaStep(fresh.id, step))) {
    await registerFailure(fresh, now);
    return { status: "invalid" };
  }
  return { status: "ok", user: fresh };
}

/** Sign-in step two for an account that already has an authenticator. */
export async function checkMfaCode(user, code, now) {
  const fresh = await findStaffById(user.id);
  if (!fresh?.mfaEnabledAt) return { status: "invalid" };
  return checkCode(fresh, code, now);
}

/** Confirms the first code and turns the authenticator on. */
export async function confirmMfaEnrollment(user, code, now) {
  const fresh = await findStaffById(user.id);
  if (!fresh || fresh.mfaEnabledAt) return { status: "invalid" };
  const result = await checkCode(fresh, code, now);
  if (result.status !== "ok") return result;
  await updateStaff(fresh.id, { mfaEnabledAt: new Date(now).toISOString() });
  await appendAudit({ actorId: fresh.id, action: "mfa_enrolled", objectType: "staff_user", objectId: fresh.id });
  return result;
}

export async function recordSignIn(user, now) {
  await updateStaff(user.id, { failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date(now).toISOString() });
  await appendAudit({ actorId: user.id, action: "login_success", objectType: "staff_user", objectId: user.id });
}
