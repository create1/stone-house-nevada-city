import fs from "node:fs";
import path from "node:path";
import {
  clientAccessToken,
  passBar,
  readCookie,
  requestOrigin,
  staffAccessToken,
  verifyAccess,
  verifyLink,
} from "./pricing-pass.js";

// Opened by the wedding form cookie, by the private staff ?k= link, or by a signed ?p= link.
// A staff link can create email links. An emailed link can be sent to one other person.
// That second link opens the page and does not include another link to pass on.
// The key and the pass are removed from the address so a copied bar does not travel.
const VIEW_COOKIE = "sh_pamphlet_wedding";
const ACCESS_COOKIE = "sh_pricing_access";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
const PAGE = path.join("pricing-per-protein.html");
const CLEAN_PATH = "/pricing";

function hasUnlockCookie(req) {
  const raw = req.headers.cookie || "";
  return new RegExp(`(?:^|;\\s*)${VIEW_COOKIE}=1(?:;|$)`).test(raw);
}

function pageUrl(req) {
  try {
    const host = req.headers.host || "www.stonehouse.io";
    const proto = req.headers["x-forwarded-proto"] || "https";
    return new URL(req.url, `${proto}://${host}`);
  } catch {
    return null;
  }
}

function matchingKey(req) {
  const envKey = process.env.PAMPHLET_DOWNLOAD_KEY;
  if (!envKey) return false;
  const url = pageUrl(req);
  return !!url && url.searchParams.get("k") === envKey;
}

function linkPass(req) {
  const url = pageUrl(req);
  if (!url) return null;
  return verifyLink(url.searchParams.get("p") || "");
}

function cleanUrl(req) {
  try {
    const url = new URL(req.url, "https://www.stonehouse.io");
    url.searchParams.delete("k");
    url.searchParams.delete("p");
    const query = url.searchParams.toString();
    return query ? `${CLEAN_PATH}?${query}` : CLEAN_PATH;
  } catch {
    return CLEAN_PATH;
  }
}

function cookie(name, value, req, httpOnly) {
  const secure = (req.headers["x-forwarded-proto"] || "https") === "https" ? "; Secure" : "";
  const locked = httpOnly ? "; HttpOnly" : "";
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax${locked}${secure}`;
}

function unlock(res, req, accessToken) {
  const cookies = [cookie(VIEW_COOKIE, "1", req, false)];
  if (accessToken) cookies.push(cookie(ACCESS_COOKIE, accessToken, req, true));
  res.statusCode = 302;
  res.setHeader("Set-Cookie", cookies);
  res.setHeader("Location", cleanUrl(req));
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  return res.end();
}

function findPage() {
  const candidates = [
    path.join(process.cwd(), PAGE),
    path.join(process.cwd(), "..", PAGE),
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
      /* continue */
    }
  }
  return null;
}

export default function handler(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.statusCode = 405;
    res.setHeader("Allow", "GET, HEAD");
    return res.end("Method Not Allowed");
  }

  if (matchingKey(req)) return unlock(res, req, staffAccessToken());

  const pass = linkPass(req);
  if (pass?.f === 1) return unlock(res, req, clientAccessToken(pass.n, pass.exp));
  if (pass?.f === 0) return unlock(res, req, null);

  const access = verifyAccess(readCookie(req, ACCESS_COOKIE));
  if (!hasUnlockCookie(req) && !access) {
    res.statusCode = 302;
    res.setHeader("Location", "/pricing-pamphlet");
    res.setHeader("Cache-Control", "no-store");
    return res.end();
  }

  return sendPage(req, res, { bar: passBar(access, requestOrigin(req)) });
}

export function sendPage(req, res, options = {}) {
  const filePath = findPage();
  if (!filePath) {
    res.statusCode = 404;
    res.setHeader("Cache-Control", "no-store");
    return res.end("Pamphlet not found");
  }

  let html = fs.readFileSync(filePath, "utf8");
  if (options.bar) html = html.replace(/<body([^>]*)>/i, `<body$1>\n${options.bar}`);

  res.statusCode = 200;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Vary", "Cookie");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  if (options.setViewCookie) res.setHeader("Set-Cookie", cookie(VIEW_COOKIE, "1", req, false));
  if (req.method === "HEAD") return res.end();
  return res.end(html);
}
