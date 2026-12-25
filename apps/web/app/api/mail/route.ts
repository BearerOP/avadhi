import { timingSafeEqual } from "node:crypto";
import nodemailer from "nodemailer";

// Sends one email on the API's behalf.
//
// The API's host may not allow outgoing SMTP (Render's free plan blocks it), so
// the API hands the message to this route over HTTPS and it goes out from here.
// Only a request that carries NOTIFY_SECRET is served, and the route stays
// closed while that secret is not set.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const sameSecret = (given: string, expected: string) => {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

// One plain address: no lists, no display names, no line breaks.
const isAddress = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= 254 &&
  /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value);

export async function POST(request: Request) {
  const secret = process.env.NOTIFY_SECRET || "";
  const given = request.headers.get("x-notify-secret") || "";
  if (!secret || !sameSecret(given, secret)) {
    return Response.json({ message: "Not allowed" }, { status: 401 });
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return Response.json({ message: "The body must be JSON" }, { status: 400 });
  }

  const { to, subject, text, html } = body ?? {};
  const valid =
    isAddress(to) &&
    typeof subject === "string" &&
    subject.trim() !== "" &&
    typeof text === "string" &&
    text.trim() !== "" &&
    (html === undefined || html === null || typeof html === "string");
  if (!valid) {
    return Response.json(
      { message: "Needs one address in to, a subject and a text" },
      { status: 400 },
    );
  }

  const user = process.env.SMTP_EMAIL;
  const pass = process.env.SMTP_PASSWORD;
  if (!user || !pass) {
    return Response.json({ message: "Mail is not set up" }, { status: 503 });
  }

  try {
    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user, pass },
    });
    const info = await transporter.sendMail({
      from: { name: "Avadhi", address: user },
      to,
      subject: subject.replace(/[\r\n]+/g, " ").slice(0, 200),
      text,
      ...(html && { html }),
    });
    return Response.json({ messageId: info.messageId });
  } catch (error: any) {
    console.error("Mail relay could not send:", error?.message);
    return Response.json({ message: "Mail could not be sent" }, { status: 502 });
  }
}
