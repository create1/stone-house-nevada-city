import { bookingApiAllowed } from "../../booking/availability.mjs";
import { signBookNowContract } from "../../booking/contract-db.mjs";

export default async function handler(req, res) {
  const host = req.headers.host || "";
  if (!bookingApiAllowed(host)) {
    return res.status(404).json({ error: "Not found." });
  }
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const result = await signBookNowContract(String(body.contractToken || ""), body.signatureName);
    return res.status(200).json({
      success: true,
      ...result,
      message: result.dateOnHold
        ? "Contract signed. The party with the hold has 24 hours to sign. If they don't, the date is yours. Nothing is due until we confirm your date and send your deposit link."
        : "Contract signed. Pay the deposit on the payment portal. The date is not reserved until the deposit is received.",
    });
  } catch (error) {
    const status = error.status || 500;
    return res.status(status).json({ error: status === 500 ? "Could not sign that contract." : error.message });
  }
}
