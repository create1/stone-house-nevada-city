import { newClientLink, readCookie, requestOrigin, verifyAccess } from "./pricing-pass.js";

const ACCESS_COOKIE = "sh_pricing_access";

export default function handler(req, res) {
  if (req.method !== "POST") {
    res.statusCode = 405;
    res.setHeader("Allow", "POST");
    res.setHeader("Cache-Control", "no-store");
    return res.end("Method Not Allowed");
  }

  const access = verifyAccess(readCookie(req, ACCESS_COOKIE));
  if (!access || access.role !== "staff") {
    res.statusCode = 401;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    return res.end(JSON.stringify({ ok: false }));
  }

  const url = newClientLink(requestOrigin(req));
  if (!url) {
    res.statusCode = 503;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    return res.end(JSON.stringify({ ok: false }));
  }

  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  return res.end(JSON.stringify({ ok: true, url }));
}
