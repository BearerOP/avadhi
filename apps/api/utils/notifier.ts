import nodemailer from "nodemailer";

type Mail = { to: string; subject: string; text: string; html?: string };

// Some hosts do not allow outgoing SMTP at all: Render's free plan blocks ports
// 25, 465 and 587. With MAIL_RELAY_URL set, the message is handed over HTTPS to
// the web app's /api/mail route, which sends it. NOTIFY_SECRET proves to that
// route that the request is ours.
const sendThroughRelay = async (relayUrl: string, mail: Mail) => {
  const response = await fetch(relayUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-notify-secret": process.env.NOTIFY_SECRET || "",
    },
    body: JSON.stringify(mail),
    signal: AbortSignal.timeout(20_000),
  });

  if (!response.ok) {
    throw new Error(`Mail relay answered ${response.status}`);
  }
  return (await response.json()) as { messageId?: string };
};

const sendThroughSmtp = async (mail: Mail) => {
  const transporter = nodemailer.createTransport({
    service: "gmail",
    // Its own waits are minutes long, and a message is taken for lost before that.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    auth: {
      user: process.env.SMTP_EMAIL || "",
      pass: process.env.SMTP_PASSWORD || "",
    },
  });

  return transporter.sendMail({
    from: { name: "Avadhi", address: process.env.SMTP_EMAIL || "" },
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
    ...(mail.html && { html: mail.html }),
  });
};

// Resolves with the sent message's details, or null when it could not be sent.
export const sendMail = async (to: string, subject: string, text: string, html?: string) => {
  const mail: Mail = { to, subject, text, html };
  const relayUrl = process.env.MAIL_RELAY_URL;

  try {
    const info = relayUrl ? await sendThroughRelay(relayUrl, mail) : await sendThroughSmtp(mail);
    console.log("Email sent:", info.messageId);
    return info;
  } catch (error) {
    console.error("Email notification error:", error);
    return null;
  }
};
