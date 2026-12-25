import { webOrigin } from "./web";

// The one look of every email Avadhi sends: a letter, words first. Tables and
// inline styles, because that is what mail clients render alike; every text
// passed in is escaped. The style block only adds to it (phones, dark mode), as
// some clients drop it. Outlook on Windows gets its widths from the [if mso]
// parts. The icon is a PNG on the web app, since Gmail shows no SVG.

export const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] as string);

export interface MailLink {
  label: string;
  url: string;
}

export interface MailContent {
  /** One line shown by mail clients beside the subject. */
  preview: string;
  /** A small coloured word above the title: what state this is about. */
  state: { label: string; tone: "down" | "up" | "warn" | "neutral" };
  title: string;
  lines: string[];
  /** A value with an address of its own is a link, in the colour of the text. */
  facts?: [label: string, value: string, url?: string][];
  /** The first is the one that matters. */
  buttons: MailLink[];
  note?: string;
  /** Why they got it, and where to go from here. */
  footer: { why: string; links: MailLink[] };
}

const WIDTH = 540;
const FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";
const WRAP = "overflow-wrap:anywhere;word-break:break-word;";
const INK = "#1c1917";
const TEXT = "#44403c";
const SOFT = "#67615c";
const TONE = { down: "#b91c1c", up: "#0f766e", warn: "#b45309", neutral: "#57534e" } as const;
const DOT = { down: "#dc2626", up: "#0d9488", warn: "#d97706", neutral: "#78716c" } as const;

const ABOUT = "Avadhi watches your sites and tells the right people.";
const MAKER = { label: "Built by BearerOP", url: "https://www.bearerop.in/?utm_source=avadhi" };
export const ABOUT_LINK = (): MailLink => ({ label: "About Avadhi", url: webOrigin() });

const STYLE = `
a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important;font:inherit!important}
@media (max-width:520px){.out{padding:28px 20px!important}.bw{display:block!important;margin:0 0 8px!important}.bw table{width:100%!important}}
@media (prefers-color-scheme:dark){.pg{background:#0c0c0c!important}.ink{color:#f5f5f4!important}.mid{color:#d0cbc6!important}.soft{color:#a8a29e!important}.ln{border-color:#2e2c2a!important}.b2{background:#1f1e1d!important;border-color:#3b3835!important}.b2 a{color:#f5f5f4!important}.t-down{color:#fca5a5!important}.t-up{color:#5eead4!important}.t-warn{color:#fcd34d!important}.t-neutral{color:#d0cbc6!important}}
`;

const table = (attributes: string, rows: string) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" ${attributes}>${rows}</table>`;
const outlook = (html: string) => `<!--[if mso]>${html}<![endif]-->`;
const icon = (size: number) => `<img src="${escapeHtml(webOrigin())}/mail-icon.png" width="${size}" height="${size}" alt="" style="display:block;border:0">`;
const small = (html: string) => `<p class="soft" style="${FONT}margin:0;font-size:12px;line-height:19px;color:${SOFT};${WRAP}">${html}</p>`;

function button({ label, url }: MailLink, first: boolean): string {
  const [fill, edge, ink] = first ? ["#0f766e", "#0f766e", "#ffffff"] : ["#ffffff", "#d6d3d1", INK];
  return table(
    "",
    `<tr><td class="${first ? "b1" : "b2"}" align="center" bgcolor="${fill}" style="border-radius:12px;background:${fill};border:1px solid ${edge};mso-padding-alt:12px 18px"><a href="${escapeHtml(url)}" style="${FONT}display:block;padding:12px 18px;font-size:14px;line-height:18px;font-weight:600;text-decoration:none;white-space:nowrap;color:${ink}">${escapeHtml(label)}</a></td></tr>`
  );
}

/** Each button is a block of its own, so they wrap even where the style block is dropped. */
const buttonRow = (buttons: MailLink[]) =>
  outlook('<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td>') +
  buttons.map((entry, i) => `<div class="bw" style="display:inline-block;vertical-align:top;margin:0 8px 8px 0">${button(entry, i === 0)}</div>`).join(outlook('</td><td width="8"></td><td>')) +
  outlook("</td></tr></table>");

function factRow([label, value, url]: [string, string, string?]): string {
  // A long address breaks after a slash rather than inside a word.
  const text = url ? `<a href="${escapeHtml(url)}" style="color:inherit;text-decoration:none">${escapeHtml(value).replaceAll("/", "/<wbr>")}</a>` : escapeHtml(value);
  return `<tr><td valign="top" width="84" class="soft" style="${FONT}width:84px;padding:4px 12px 4px 0;font-size:14px;line-height:21px;color:${SOFT}">${escapeHtml(label)}</td><td valign="top" class="ink" style="${FONT}padding:4px 0;font-size:14px;line-height:21px;color:${INK};${WRAP}">${text}</td></tr>`;
}

const footerLink = ({ label, url }: MailLink) =>
  `<a href="${escapeHtml(url)}" class="ink" style="${FONT}display:inline-block;padding:4px 0;font-size:12px;line-height:18px;font-weight:500;color:${INK};text-decoration:underline;text-decoration-color:#a8a29e;text-underline-offset:3px">${escapeHtml(label)}</a>`;

export function mailHtml({ preview, state, title, lines, facts, buttons, note, footer }: MailContent): string {
  const letter = `
<tr><td style="padding:0 0 32px">${table("", `<tr><td valign="middle" style="padding-right:9px">${icon(26)}</td><td valign="middle" class="ink" style="${FONT}font-size:16px;line-height:20px;font-weight:600;letter-spacing:-0.01em;color:${INK}">Avadhi</td></tr>`)}</td></tr>
<tr><td style="padding:0 0 10px">${table("", `<tr><td valign="middle" style="padding-right:8px">${table('aria-hidden="true"', `<tr><td width="8" height="8" bgcolor="${DOT[state.tone]}" style="width:8px;height:8px;border-radius:8px;background:${DOT[state.tone]};font-size:0;line-height:0"></td></tr>`)}</td><td class="t-${state.tone}" style="${FONT}font-size:14px;line-height:20px;font-weight:600;color:${TONE[state.tone]}">${escapeHtml(state.label)}</td></tr>`)}</td></tr>
<tr><td><h1 class="ink" style="${FONT}margin:0 0 12px;font-size:26px;line-height:33px;font-weight:600;letter-spacing:-0.02em;color:${INK};${WRAP}">${escapeHtml(title)}</h1>
${lines.map((line) => `<p class="mid" style="${FONT}margin:0 0 10px;font-size:16px;line-height:26px;color:${TEXT};${WRAP}">${escapeHtml(line)}</p>`).join("\n")}</td></tr>
${facts?.length ? `<tr><td style="padding:14px 0 0">${table('width="100%"', facts.map(factRow).join("\n"))}</td></tr>` : ""}
${buttons.length ? `<tr><td style="padding:24px 0 0">${buttonRow(buttons)}</td></tr>` : ""}
${note ? `<tr><td style="padding:8px 0 0"><p class="soft" style="${FONT}margin:0;font-size:13px;line-height:20px;color:${SOFT}">${escapeHtml(note)}</p></td></tr>` : ""}
<tr><td style="padding:40px 0 0"><div class="ln" style="border-top:1px solid #e7e5e4;font-size:0;line-height:0">&nbsp;</div></td></tr>
<tr><td style="padding:20px 0 0">${small(escapeHtml(footer.why))}
<div style="padding:6px 0 16px">${footer.links.map(footerLink).join("&nbsp;&nbsp;&nbsp; ")}</div>
${table("", `<tr><td valign="top" style="padding:2px 8px 0 0">${icon(16)}</td><td>${small(`${ABOUT} <a href="${MAKER.url}" class="soft" style="color:${SOFT};text-decoration:underline;text-underline-offset:3px">${MAKER.label}</a>`)}</td></tr>`)}</td></tr>`;

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escapeHtml(title)}</title><style>${STYLE}</style></head>
<body class="pg" style="margin:0;padding:0;background:#ffffff"><div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preview)}</div>
${table(
  'width="100%" class="pg" style="background:#ffffff"',
  `<tr><td align="center" class="out" style="padding:40px 32px">${outlook(`<table role="presentation" width="${WIDTH}" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td>`)}${table(`width="100%" style="max-width:${WIDTH}px;text-align:left"`, letter)}${outlook("</td></tr></table>")}</td></tr>`
)}
</body></html>`;
}

const textLink = ({ label, url }: MailLink) => `${label}: ${url}`;

export function mailText({ title, lines, facts, buttons, note, footer }: MailContent): string {
  return [
    title,
    "",
    ...lines,
    ...(facts?.length ? ["", ...facts.map(([label, value]) => `${label}: ${value}`)] : []),
    ...(buttons.length ? ["", ...buttons.map(textLink)] : []),
    ...(note ? ["", note] : []),
    "",
    // The line mail clients take a signature from.
    "-- ",
    footer.why,
    ...footer.links.map(textLink),
    "",
    ABOUT,
    textLink(MAKER),
  ].join("\n");
}
