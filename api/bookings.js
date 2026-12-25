import { handleBookingWrite } from "../booking/http.mjs";

function send(res, result) {
  res.statusCode = result.status;
  for (const [key, value] of Object.entries(result.headers || {})) res.setHeader(key, value);
  res.end(result.body || "");
}

async function readBody(req) {
  if (typeof req.body === "string") return req.body;
  if (req.body && typeof req.body === "object") return JSON.stringify(req.body);
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    send(res, {
      status: 405,
      headers: { "content-type": "application/json; charset=utf-8", allow: "POST" },
      body: JSON.stringify({ error: "Use POST." }),
    });
    return;
  }
  send(res, await handleBookingWrite({
    host: req.headers.host || "",
    body: await readBody(req),
  }));
}
