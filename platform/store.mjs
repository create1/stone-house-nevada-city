import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { database } from "./db.mjs";

export class StorageNotConfigured extends Error {
  constructor() {
    super("No database is connected.");
    this.name = "StorageNotConfigured";
  }
}

/**
 * postgres: DATABASE_URL is set.
 * file: local preview only, never on a host without a database.
 * none: hosted without a database. Reads return nothing and writes are refused.
 */
export function storageStatus() {
  if (process.env.DATABASE_URL) return "postgres";
  if (!process.env.VERCEL || process.env.PLATFORM_DATA_FILE) return "file";
  return "none";
}

function requireStorage() {
  const status = storageStatus();
  if (status === "none") throw new StorageNotConfigured();
  return status;
}

/* ───────────── file backend ───────────── */

let writeChain = Promise.resolve();

export function storeFile() {
  return process.env.PLATFORM_DATA_FILE || path.join(process.cwd(), "platform", "data", "events.json");
}

function queue(task) {
  const run = writeChain.then(task, task);
  writeChain = run.then(
    () => {},
    () => {},
  );
  return run;
}

async function readFileData() {
  try {
    const parsed = JSON.parse(await fs.readFile(storeFile(), "utf8"));
    return {
      events: Array.isArray(parsed.events) ? parsed.events : [],
      staff: Array.isArray(parsed.staff) ? parsed.staff : [],
      audit: Array.isArray(parsed.audit) ? parsed.audit : [],
    };
  } catch (error) {
    if (error.code === "ENOENT") return { events: [], staff: [], audit: [] };
    throw error;
  }
}

function mutateFile(change) {
  return queue(async () => {
    const data = await readFileData();
    const result = await change(data);
    const file = storeFile();
    await fs.mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(temp, JSON.stringify(data, null, 2), { mode: 0o600 });
    await fs.rename(temp, file);
    return result;
  });
}

/* ───────────── shared helpers ───────────── */

const STAFF_COLUMNS = {
  email: "email",
  name: "name",
  role: "role",
  passwordHash: "password_hash",
  mfaSecretEnc: "mfa_secret_enc",
  mfaEnabledAt: "mfa_enabled_at",
  mfaLastStep: "mfa_last_step",
  sessionVersion: "session_version",
  failedAttempts: "failed_attempts",
  lockedUntil: "locked_until",
  disabled: "disabled",
  lastLoginAt: "last_login_at",
};

function iso(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function rowToStaff(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    passwordHash: row.password_hash,
    mfaSecretEnc: row.mfa_secret_enc ?? null,
    mfaEnabledAt: iso(row.mfa_enabled_at),
    mfaLastStep: Number(row.mfa_last_step ?? 0),
    sessionVersion: Number(row.session_version ?? 1),
    failedAttempts: Number(row.failed_attempts ?? 0),
    lockedUntil: iso(row.locked_until),
    disabled: row.disabled === true,
    createdAt: iso(row.created_at),
    lastLoginAt: iso(row.last_login_at),
  };
}

function normalizeEmail(email) {
  return String(email ?? "").trim().toLowerCase();
}

/* ───────────── events ───────────── */

export async function listEvents() {
  const status = storageStatus();
  if (status === "none") return [];
  if (status === "file") return (await readFileData()).events;
  const db = await database();
  const rows = await db`select doc from event_docs order by updated_at`;
  return rows.map((row) => row.doc);
}

export async function saveEvent(event) {
  if (requireStorage() === "file") {
    return mutateFile((data) => {
      const index = data.events.findIndex((item) => item.id === event.id);
      if (index >= 0) data.events[index] = event;
      else data.events.push(event);
      return event;
    });
  }
  const db = await database();
  await db`
    insert into event_docs (id, slug, status, doc, created_at, updated_at)
    values (${event.id}, ${event.slug}, ${event.status}, ${db.json(event)}, ${event.createdAt}, ${event.updatedAt})
    on conflict (id) do update
      set slug = excluded.slug, status = excluded.status, doc = excluded.doc, updated_at = excluded.updated_at`;
  return event;
}

/* ───────────── staff ───────────── */

export async function countStaff() {
  if (requireStorage() === "file") return (await readFileData()).staff.length;
  const db = await database();
  const [row] = await db`select count(*)::int as count from staff_users`;
  return row.count;
}

export async function listStaff() {
  if (requireStorage() === "file") return (await readFileData()).staff;
  const db = await database();
  return (await db`select * from staff_users order by created_at`).map(rowToStaff);
}

export async function findStaffByEmail(email) {
  const key = normalizeEmail(email);
  if (requireStorage() === "file") {
    return (await readFileData()).staff.find((user) => user.email === key) ?? null;
  }
  const db = await database();
  const [row] = await db`select * from staff_users where lower(email) = ${key}`;
  return rowToStaff(row);
}

export async function findStaffById(id) {
  if (requireStorage() === "file") {
    return (await readFileData()).staff.find((user) => user.id === id) ?? null;
  }
  const db = await database();
  const [row] = await db`select * from staff_users where id::text = ${String(id)}`;
  return rowToStaff(row);
}

/**
 * Adds a staff account. With onlyIfEmpty it succeeds only when there are no
 * accounts yet, so the first-owner setup cannot create two owners.
 * Returns the account, or null when it was refused.
 */
export async function createStaff(staff, { onlyIfEmpty = false } = {}) {
  const record = {
    id: staff.id,
    email: normalizeEmail(staff.email),
    name: staff.name,
    role: staff.role,
    passwordHash: staff.passwordHash,
    mfaSecretEnc: staff.mfaSecretEnc ?? null,
    mfaEnabledAt: staff.mfaEnabledAt ?? null,
    mfaLastStep: 0,
    sessionVersion: 1,
    failedAttempts: 0,
    lockedUntil: null,
    disabled: false,
    createdAt: new Date().toISOString(),
    lastLoginAt: null,
  };

  if (requireStorage() === "file") {
    return mutateFile((data) => {
      if (onlyIfEmpty && data.staff.length > 0) return null;
      if (data.staff.some((user) => user.email === record.email)) return null;
      data.staff.push(record);
      return record;
    });
  }

  const db = await database();
  try {
    if (onlyIfEmpty) {
      const [row] = await db`
        insert into staff_users (id, email, name, role, password_hash, mfa_secret_enc, mfa_enabled_at)
        select ${record.id}::uuid, ${record.email}::text, ${record.name}::text, ${record.role}::text,
               ${record.passwordHash}::text, ${record.mfaSecretEnc}::text, ${record.mfaEnabledAt}::timestamptz
        where not exists (select 1 from staff_users)
        returning *`;
      return rowToStaff(row);
    }
    const [row] = await db`
      insert into staff_users (id, email, name, role, password_hash, mfa_secret_enc, mfa_enabled_at)
      values (${record.id}, ${record.email}, ${record.name}, ${record.role}, ${record.passwordHash},
              ${record.mfaSecretEnc}, ${record.mfaEnabledAt})
      returning *`;
    return rowToStaff(row);
  } catch (error) {
    if (error.code === "23505") return null;
    throw error;
  }
}

export async function updateStaff(id, patch) {
  const keys = Object.keys(patch).filter((key) => key in STAFF_COLUMNS);
  if (keys.length === 0) return;

  if (requireStorage() === "file") {
    await mutateFile((data) => {
      const user = data.staff.find((item) => item.id === id);
      if (user) for (const key of keys) user[key] = patch[key];
    });
    return;
  }

  const db = await database();
  const row = {};
  for (const key of keys) row[STAFF_COLUMNS[key]] = patch[key];
  await db`update staff_users set ${db(row, ...Object.keys(row))} where id::text = ${String(id)}`;
}

/** Stores the authenticator secret only if none exists yet; returns the stored value. */
export async function initMfaSecret(id, encrypted) {
  if (requireStorage() === "file") {
    return mutateFile((data) => {
      const user = data.staff.find((item) => item.id === id);
      if (!user) return null;
      if (!user.mfaSecretEnc && !user.mfaEnabledAt) user.mfaSecretEnc = encrypted;
      return user.mfaSecretEnc;
    });
  }
  const db = await database();
  await db`
    update staff_users set mfa_secret_enc = ${encrypted}
    where id::text = ${String(id)} and mfa_secret_enc is null and mfa_enabled_at is null`;
  const [row] = await db`select mfa_secret_enc from staff_users where id::text = ${String(id)}`;
  return row?.mfa_secret_enc ?? null;
}

/** Marks an authenticator time step as used. Returns false if it was already used. */
export async function claimMfaStep(id, step) {
  if (requireStorage() === "file") {
    return mutateFile((data) => {
      const user = data.staff.find((item) => item.id === id);
      if (!user || step <= (user.mfaLastStep ?? 0)) return false;
      user.mfaLastStep = step;
      return true;
    });
  }
  const db = await database();
  const rows = await db`
    update staff_users set mfa_last_step = ${step}
    where id::text = ${String(id)} and mfa_last_step < ${step}
    returning id`;
  return rows.length > 0;
}

/* ───────────── audit ───────────── */

export async function appendAudit({ actorId = null, action, objectType, objectId = null, before = null, after = null }) {
  const entry = {
    id: randomUUID(),
    actorId,
    action,
    objectType,
    objectId,
    before,
    after,
    createdAt: new Date().toISOString(),
  };
  if (requireStorage() === "file") {
    await mutateFile((data) => {
      data.audit.push(entry);
    });
    return entry;
  }
  const db = await database();
  await db`
    insert into audit_log (id, actor_id, action, object_type, object_id, before, after, created_at)
    values (${entry.id}, ${entry.actorId}, ${entry.action}, ${entry.objectType}, ${entry.objectId},
            ${entry.before === null ? null : db.json(entry.before)},
            ${entry.after === null ? null : db.json(entry.after)}, ${entry.createdAt})`;
  return entry;
}

export async function listAudit(limit = 50) {
  if (requireStorage() === "file") {
    return (await readFileData()).audit.slice(-limit).reverse();
  }
  const db = await database();
  return await db`select * from audit_log order by created_at desc limit ${limit}`;
}
