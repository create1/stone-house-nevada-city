import { openWithoutForm } from "./wedding-pamphlet.js";

// Short door to the wedding pricing page. Sets the same cookie as the form,
// then opens the page. Not linked from the site.
export default function handler(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.statusCode = 405;
    res.setHeader("Allow", "GET, HEAD");
    return res.end("Method Not Allowed");
  }
  return openWithoutForm(req, res);
}
