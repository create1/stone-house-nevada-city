import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { handleAvailability, handleBookingWrite } from "../booking/http.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.PORT || 8790);

const types = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".avif": "image/avif",
};

function send(res, result) {
  res.statusCode = result.status;
  for (const [key, value] of Object.entries(result.headers || {})) res.setHeader(key, value);
  res.end(result.body || "");
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function staticFile(pathname) {
  const relative = decodeURIComponent(pathname).replace(/^\/+/, "");
  const candidates = relative ? [relative, `${relative}.html`] : ["index.html"];
  for (const candidate of candidates) {
    if (candidate.includes("..")) continue;
    const full = path.resolve(root, candidate);
    if (!full.startsWith(root + path.sep) && full !== root) continue;
    if (fs.existsSync(full) && fs.statSync(full).isFile()) return full;
  }
  return null;
}

const server = http.createServer(async (req, res) => {
  try {
    const host = req.headers.host || "127.0.0.1";
    const url = new URL(req.url || "/", `http://${host}`);
    const rawPath = url.pathname || "/";
    const pathname = rawPath.replace(/\/+$/, "") || "/";

    if (pathname === "/api/availability" && req.method === "GET") {
      send(res, await handleAvailability({
        host,
        from: url.searchParams.get("from") || "",
        to: url.searchParams.get("to") || "",
      }));
      return;
    }
    if (pathname === "/api/bookings" && req.method === "POST") {
      send(res, await handleBookingWrite({ host, body: await readBody(req) }));
      return;
    }
    if (pathname === "/book-date") {
      const file = path.join(root, "book-date.html");
      res.setHeader("content-type", "text/html; charset=utf-8");
      fs.createReadStream(file).pipe(res);
      return;
    }
    if (pathname === "/package-builder" || pathname === "/inquire") {
      res.statusCode = 302;
      res.setHeader("location", "/book-now");
      res.end();
      return;
    }
    if (pathname === "/book-now") {
      const file = path.join(root, "book-now.html");
      res.setHeader("content-type", "text/html; charset=utf-8");
      fs.createReadStream(file).pipe(res);
      return;
    }
    if (pathname === "/book-now/pamphlet") {
      const file = path.join(root, "book-now-pamphlet.html");
      res.setHeader("content-type", "text/html; charset=utf-8");
      fs.createReadStream(file).pipe(res);
      return;
    }
    if ((pathname === "/api/wedding/quote" || pathname === "/api/wedding/checkout" || pathname === "/api/wedding/sign") && req.method === "POST") {
      const handler = pathname.endsWith("/checkout")
        ? (await import("../api/wedding/checkout.js")).default
        : pathname.endsWith("/sign")
          ? (await import("../api/wedding/sign.js")).default
          : (await import("../api/wedding/quote.js")).default;
      const body = await readBody(req);
      req.body = body ? JSON.parse(body) : {};
      const fakeRes = {
        statusCode: 200,
        headers: {},
        setHeader(key, value) { this.headers[key] = value; },
        status(code) { this.statusCode = code; return this; },
        json(payload) {
          res.statusCode = this.statusCode;
          res.setHeader("content-type", "application/json; charset=utf-8");
          res.end(JSON.stringify(payload));
        },
      };
      await handler(req, fakeRes);
      return;
    }

    const file = staticFile(pathname === "/" ? "/index.html" : rawPath.endsWith("/") ? `${pathname}/index.html` : pathname);
    if (!file) {
      res.statusCode = 404;
      res.end("Not found");
      return;
    }
    res.setHeader("content-type", types[path.extname(file).toLowerCase()] || "application/octet-stream");
    fs.createReadStream(file).pipe(res);
  } catch {
    res.statusCode = 500;
    res.end("Something went wrong.");
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Booking preview at http://127.0.0.1:${port}/book-date`);
});
