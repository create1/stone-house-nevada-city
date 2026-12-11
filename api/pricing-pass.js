import crypto from "node:crypto";

// Links emailed by staff (f = 1) open the page and include one link for one other person.
// That second link (f = 0) opens the page and does not include another link to pass on.
const YEAR_MS = 1000 * 60 * 60 * 24 * 365;

function secret() {
  return process.env.PAMPHLET_DOWNLOAD_KEY || "";
}

function sign(payload) {
  const key = secret();
  if (!key) return null;
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", key).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function read(token, kind) {
  const key = secret();
  if (!key || typeof token !== "string") return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = crypto.createHmac("sha256", key).update(body).digest("base64url");
  const got = Buffer.from(sig);
  const want = Buffer.from(expected);
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!payload || payload.kind !== kind) return null;
    if (typeof payload.exp !== "number" || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export function newClientLink(origin, pamphletPath = "/wedding-pamphlet") {
  const exp = Date.now() + YEAR_MS;
  const token = sign({
    kind: "link",
    n: crypto.randomBytes(16).toString("base64url"),
    f: 1,
    exp,
  });
  return token ? `${origin}${pamphletPath}?p=${encodeURIComponent(token)}` : null;
}

export function verifyLink(token) {
  const payload = read(token, "link");
  if (!payload) return null;
  if (payload.f !== 0 && payload.f !== 1) return null;
  if (typeof payload.n !== "string" || payload.n.length < 8 || payload.n.length > 80) return null;
  return payload;
}

export function staffAccessToken() {
  return sign({ kind: "access", role: "staff", n: "", exp: Date.now() + YEAR_MS });
}

export function clientAccessToken(grant, exp) {
  return sign({ kind: "access", role: "client", n: grant, exp });
}

export function verifyAccess(token) {
  const payload = read(token, "access");
  if (!payload) return null;
  if (payload.role !== "staff" && payload.role !== "client") return null;
  if (payload.role === "client" && (typeof payload.n !== "string" || !payload.n)) return null;
  return payload;
}

export function requestOrigin(req) {
  const proto = req.headers["x-forwarded-proto"] || "https";
  const host = req.headers.host || "www.stonehouse.io";
  return `${proto}://${host}`;
}

export function readCookie(req, name) {
  const raw = req.headers.cookie || "";
  for (const part of raw.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    if (trimmed.slice(0, eq) !== name) continue;
    try {
      return decodeURIComponent(trimmed.slice(eq + 1));
    } catch {
      return "";
    }
  }
  return "";
}

