import { createHmac, timingSafeEqual } from "node:crypto";
import { deriveKey } from "./keys.mjs";

export const SESSION_COOKIE = "sh_admin";
export const PENDING_COOKIE = "sh_admin_pending";

const HOUR = 60 * 60 * 1000;
const SESSION_IDLE_MS = 12 * HOUR;
const SESSION_MAX_MS = 7 * 24 * HOUR;
const REFRESH_AFTER_MS = 30 * 60 * 1000;
const PENDING_MS = 10 * 60 * 1000;

export function sign(payload, purpose) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", deriveKey(purpose)).update(body).digest("base64url");
  return `${body}.${signature}`;
}

export function verify(token, purpose, now = Date.now()) {
  const [body, signature, extra] = String(token ?? "").split(".");
  if (!body || !signature || extra !== undefined) return null;
  const expected = createHmac("sha256", deriveKey(purpose)).update(body).digest();
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!payload || typeof payload.exp !== "number" || payload.exp <= now) return null;
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(header) {
  const cookies = {};
  for (const part of String(header ?? "").split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    if (name && !(name in cookies)) cookies[name] = part.slice(index + 1).trim();
  }
  return cookies;
}

export function setCookie(name, value, { maxAge, secure }) {
  return `${name}=${value}; Path=/admin; HttpOnly; SameSite=Lax; Max-Age=${Math.max(0, Math.floor(maxAge))}${secure ? "; Secure" : ""}`;
}

export function expireCookie(name, secure) {
  return `${name}=; Path=/admin; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`;
}

/** A session lasts 12 hours from the last activity and 7 days from sign-in at most. */
export function issueSession(user, now, startedAt = now) {
  const exp = Math.min(now + SESSION_IDLE_MS, startedAt + SESSION_MAX_MS);
  const token = sign({ uid: user.id, sv: user.sessionVersion, iat: startedAt, seen: now, exp }, "session");
  return { token, maxAge: (exp - now) / 1000 };
}

export function readSession(token, now) {
  const payload = verify(token, "session", now);
  if (!payload || typeof payload.uid !== "string") return null;
  return payload;
}

export function sessionNeedsRefresh(payload, now) {
  return now - payload.seen > REFRESH_AFTER_MS;
}

export function issuePending(user, now) {
  return {
    token: sign({ uid: user.id, sv: user.sessionVersion, exp: now + PENDING_MS }, "pending"),
    maxAge: PENDING_MS / 1000,
  };
}

export function readPending(token, now) {
  const payload = verify(token, "pending", now);
  if (!payload || typeof payload.uid !== "string") return null;
  return payload;
}
