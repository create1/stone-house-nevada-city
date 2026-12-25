import { cardHolds } from "../booking/card-holds.mjs";
import { handleAvailability } from "../booking/http.mjs";

function send(res, result) {
  res.statusCode = result.status;
  for (const [key, value] of Object.entries(result.headers || {})) res.setHeader(key, value);
  res.end(result.body || "");
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    send(res, {
      status: 405,
      headers: { "content-type": "application/json; charset=utf-8", allow: "GET" },
      body: JSON.stringify({ error: "Use GET." }),
    });
    return;
  }
  const host = req.headers.host || "";
  const from = typeof req.query?.from === "string" ? req.query.from : "";
  const to = typeof req.query?.to === "string" ? req.query.to : "";
  const result = await handleAvailability({ host, from, to });
  if (result.status === 200 && cardHolds()) result.body = JSON.stringify({ ...JSON.parse(result.body), cardHolds: true });
  send(res, result);
}
