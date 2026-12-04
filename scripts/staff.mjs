/**
 * Staff account tools for the event platform.
 *
 *   npm run staff -- list
 *   STAFF_PASSWORD='a long passphrase' npm run staff -- add jane@example.com "Jane Doe" event_manager
 *   STAFF_PASSWORD='a long passphrase' npm run staff -- set-password jane@example.com
 *   npm run staff -- reset-mfa jane@example.com     (lost authenticator; they enroll again at next sign-in)
 *   npm run staff -- disable jane@example.com
 *   npm run staff -- enable jane@example.com
 *
 * Reads DATABASE_URL and AUTH_SECRET from the environment or .env.local.
 */
import { addStaffAccount } from "../platform/auth/accounts.mjs";
import { authConfigured } from "../platform/auth/keys.mjs";
import { checkPasswordStrength, hashPassword } from "../platform/auth/password.mjs";
import { ROLES } from "../platform/permissions.mjs";
import { appendAudit, findStaffByEmail, listStaff, storageStatus, updateStaff } from "../platform/store.mjs";

const [command, email, nameOrNothing, role] = process.argv.slice(2);

function fail(message) {
  console.error(message);
  process.exit(1);
}

async function must(emailAddress) {
  if (!emailAddress) fail("Give the staff member's email address.");
  const user = await findStaffByEmail(emailAddress);
  if (!user) fail(`No staff account for ${emailAddress}.`);
  return user;
}

if (!authConfigured()) fail("AUTH_SECRET is missing or shorter than 32 characters.");
if (storageStatus() === "none") fail("DATABASE_URL is not set.");
console.log(`Using ${storageStatus() === "postgres" ? "the database" : "the local file store"}.`);

if (command === "list") {
  for (const user of await listStaff()) {
    const state = [user.disabled ? "disabled" : "active", user.mfaEnabledAt ? "authenticator on" : "no authenticator yet"];
    console.log(`${user.email}  ${user.role}  ${user.name}  (${state.join(", ")})`);
  }
} else if (command === "add") {
  if (!ROLES.includes(role)) fail(`Role must be one of: ${ROLES.join(", ")}.`);
  const result = await addStaffAccount({ name: nameOrNothing, email, password: process.env.STAFF_PASSWORD ?? "", role });
  if (!result.ok) fail(result.errors.join(" "));
  console.log(`Added ${result.user.email} as ${role}. They set up their authenticator at first sign-in.`);
} else if (command === "set-password") {
  const user = await must(email);
  const password = process.env.STAFF_PASSWORD ?? "";
  const strength = checkPasswordStrength(password, user.email);
  if (!strength.ok) fail(strength.message);
  await updateStaff(user.id, {
    passwordHash: await hashPassword(password),
    sessionVersion: user.sessionVersion + 1,
    failedAttempts: 0,
    lockedUntil: null,
  });
  await appendAudit({ action: "password_reset_by_cli", objectType: "staff_user", objectId: user.id });
  console.log(`Password changed for ${user.email}. Their open sessions are signed out.`);
} else if (command === "reset-mfa") {
  const user = await must(email);
  await updateStaff(user.id, {
    mfaSecretEnc: null,
    mfaEnabledAt: null,
    mfaLastStep: 0,
    sessionVersion: user.sessionVersion + 1,
  });
  await appendAudit({ action: "mfa_reset_by_cli", objectType: "staff_user", objectId: user.id });
  console.log(`Authenticator cleared for ${user.email}. They enroll a new one at next sign-in.`);
} else if (command === "disable" || command === "enable") {
  const user = await must(email);
  await updateStaff(user.id, { disabled: command === "disable", sessionVersion: user.sessionVersion + 1 });
  await appendAudit({ action: `account_${command}d_by_cli`, objectType: "staff_user", objectId: user.id });
  console.log(`${user.email} is now ${command === "disable" ? "disabled" : "active"}.`);
} else {
  fail("Commands: list, add, set-password, reset-mfa, disable, enable. See the top of scripts/staff.mjs.");
}

process.exit(0);
