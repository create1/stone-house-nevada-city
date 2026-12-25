/** Shared request handling for the Book Now contract endpoints. */

async function readBody(req) {
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  if (req.body && typeof req.body === "object") return req.body;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

export function contractHandler(allowed, failure, run) {
  return async function handler(req, res) {
    const host = req.headers.host || "";
    if (!allowed(host)) return res.status(404).json({ error: "Not found." });
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });
    try {
      return res.status(200).json(await run(await readBody(req), host));
    } catch (error) {
      const status = error.status || 500;
      if (status === 500) console.error(failure, error.message);
      return res.status(status).json({ error: status === 500 ? failure : error.message });
    }
  };
}
