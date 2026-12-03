import { requestOrigin, shareBar } from "./pricing-pass.js";
import { sendPage } from "./wedding-pamphlet.js";

// A stable address the staff can copy and send. Opening it does not ask for the form.
export default function handler(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.statusCode = 405;
    res.setHeader("Allow", "GET, HEAD");
    return res.end("Method Not Allowed");
  }

  return sendPage(req, res, {
    bar: shareBar(requestOrigin(req)),
    setViewCookie: true,
  });
}
