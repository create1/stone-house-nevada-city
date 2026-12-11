import fs from "node:fs";
import path from "node:path";
import {
  clientAccessToken,
  staffAccessToken,
  verifyLink,
} from "./pricing-pass.js";

// The private and corporate events pamphlet. It opens after that form sets this
// cookie, or from the link in the email (?p= or ?k=). Anyone else goes back to the form.
const VIEW_COOKIE = "sh_pamphlet_events";
const ACCESS_COOKIE = "sh_pricing_access";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
const PAGE = path.join("event-pricing.html");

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
  res.setHeader("Location", "/event-pamphlet");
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

  if (!hasUnlockCookie(req)) {
    res.statusCode = 302;
    res.setHeader("Location", "/private-events");
    res.setHeader("Cache-Control", "no-store");
    return res.end();
  }

  return sendPage(req, res);
}

function sendPage(req, res) {
  const filePath = findPage();
  if (!filePath) {
    res.statusCode = 404;
    res.setHeader("Cache-Control", "no-store");
    return res.end("Pamphlet not found");
  }

  const html = fs.readFileSync(filePath, "utf8");
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Vary", "Cookie");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  if (req.method === "HEAD") return res.end();
  return res.end(html);
}
