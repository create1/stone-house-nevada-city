import { handleBooking, readBooking, validSignature } from "../booking/cal-webhook.mjs";

/** Cal.com posts here when a tour or call is booked, moved or cancelled. */
export async function POST(request) {
  const raw = await request.text();
  const secret = process.env.CALCOM_WEBHOOK_SECRET;
  if (!validSignature(raw, request.headers.get("x-cal-signature-256"), secret)) {
    return Response.json({ ok: false }, { status: 401 });
  }
  let booking;
  try {
    booking = readBooking(JSON.parse(raw));
  } catch {
    return Response.json({ ok: false }, { status: 400 });
  }
  if (!booking) return Response.json({ ok: true, ignored: true });
  try {
    return Response.json({ ok: true, results: await handleBooking(booking) });
  } catch (error) {
    console.error("Cal.com booking follow-up failed:", error.message);
    return Response.json({ ok: false }, { status: 502 });
  }
}
