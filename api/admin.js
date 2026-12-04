import { handleAdminRequest } from "../platform/http.mjs";

function send(res, result) {
  res.statusCode = result.status;
  for (const [key, value] of Object.entries(result.headers || {})) res.setHeader(key, value);
  res.end(result.body || "");
}

export default async function handler(req, res) {
  const query = req.query || {};
  const path = Array.isArray(query.path) ? query.path.join("/") : String(query.path ?? "");
  const { path: _ignored, ...rest } = query;
  send(
    res,
    await handleAdminRequest({
      method: req.method,
      host: req.headers.host || "",
      path,
      query: Object.fromEntries(Object.entries(rest).map(([key, value]) => [key, Array.isArray(value) ? value[0] : String(value)])),
      body: req.body ?? "",
      headers: req.headers,
    }),
  );
}
