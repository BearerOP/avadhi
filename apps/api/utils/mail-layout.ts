// The one look of every email Avadhi sends. Tables and inline styles, because
// that is what mail clients render alike; every text passed in is escaped.

export const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] as string);

export interface MailButton {
  label: string;
  url: string;
  kind?: "primary" | "secondary";
}

export interface MailContent {
  /** One line shown by mail clients beside the subject. */
  preview: string;
  /** A small coloured word above the title: what state this is about. */
  state?: { label: string; tone: "down" | "up" | "warn" | "neutral" };
  title: string;
  lines: string[];
  facts?: [string, string][];
  buttons?: MailButton[];
  footnote?: string;
}

const TONE = { down: "#dc2626", up: "#0d9488", warn: "#b45309", neutral: "#57534e" } as const;
const FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";

const buttonHtml = ({ label, url, kind = "primary" }: MailButton) =>
  `<a href="${escapeHtml(url)}" style="${FONT}display:inline-block;margin:0 8px 8px 0;padding:11px 18px;border-radius:12px;font-size:14px;font-weight:600;line-height:18px;text-decoration:none;${
    kind === "primary" ? "background:#0d9488;border:1px solid #0d9488;color:#ffffff" : "background:#ffffff;border:1px solid #d6d3d1;color:#1c1917"
  }">${escapeHtml(label)}</a>`;

export function mailHtml(content: MailContent): string {
  const { preview, state, title, lines, facts, buttons, footnote } = content;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f5f5f4">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f4"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
<tr><td style="${FONT}padding:0 4px 14px;font-size:14px;font-weight:700;color:#0f766e">Avadhi</td></tr>
<tr><td style="${FONT}background:#ffffff;border:1px solid #e7e5e4;border-radius:16px;padding:28px;color:#1c1917">
${state ? `<p style="margin:0 0 8px;font-size:13px;font-weight:700;color:${TONE[state.tone]}">${escapeHtml(state.label)}</p>` : ""}
<h1 style="margin:0 0 10px;font-size:21px;line-height:28px;font-weight:700;overflow-wrap:anywhere">${escapeHtml(title)}</h1>
${lines.map((line) => `<p style="margin:0 0 10px;font-size:15px;line-height:23px;color:#44403c;overflow-wrap:anywhere">${escapeHtml(line)}</p>`).join("\n")}
${
  facts?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:14px 0 4px;border-top:1px solid #e7e5e4">${facts
        .map(
          ([label, value]) =>
            `<tr><td valign="top" style="${FONT}padding:9px 12px 9px 0;border-bottom:1px solid #e7e5e4;font-size:13px;line-height:19px;color:#78716c;white-space:nowrap">${escapeHtml(label)}</td><td valign="top" align="right" style="${FONT}padding:9px 0;border-bottom:1px solid #e7e5e4;font-size:13px;line-height:19px;color:#1c1917;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(value)}</td></tr>`
        )
        .join("")}</table>`
    : ""
}
${buttons?.length ? `<div style="margin:20px 0 0">${buttons.map(buttonHtml).join("")}</div>` : ""}
</td></tr>
${footnote ? `<tr><td style="${FONT}padding:14px 4px 0;font-size:12px;line-height:18px;color:#78716c">${escapeHtml(footnote)}</td></tr>` : ""}
</table></td></tr></table></body></html>`;
}

export function mailText({ title, lines, facts, buttons, footnote }: MailContent): string {
  return [
    title,
    "",
    ...lines,
    ...(facts?.length ? ["", ...facts.map(([label, value]) => `${label}: ${value}`)] : []),
    ...(buttons?.length ? ["", ...buttons.map((button) => `${button.label}: ${button.url}`)] : []),
    ...(footnote ? ["", footnote] : []),
  ].join("\n");
}
