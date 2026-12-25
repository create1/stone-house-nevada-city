/** Scheduled every 10 minutes on the live site. Does nothing until HOLD_RULES_LIVE is "true". */
import { runHoldRules } from "../../booking/hold-line.mjs";

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: "Not allowed." });
  res.setHeader("Cache-Control", "no-store");
  try {
    return res.status(200).json(await runHoldRules(process.env.BOOK_NOW_HOST || "www.stonehouse.io"));
  } catch (error) {
    console.error("Hold rules failed:", error.message);
    return res.status(500).json({ error: "The hold rules did not run." });
  }
}
