import { createHmac, randomBytes } from "node:crypto";
import { isPrivateHost, privateAllowed } from "checker/guard";
import { Clock, request } from "checker/http";
import { open, seal } from "checker/secrets";
import { prismaClient, type Channel, type ChannelKind } from "store/client";
import { HttpError } from "./http";

// Slack, Discord and plain webhooks. Their addresses are typed in by users, so
// messages go out through the checker's client: only to public addresses, and
// never on to where a redirect points.

export const CHANNEL_KINDS: readonly ChannelKind[] = ["SLACK", "DISCORD", "WEBHOOK"];
const TIMEOUT_MS = 10_000;

const HOSTS: Partial<Record<ChannelKind, { test: RegExp; say: string }>> = {
  SLACK: { test: /^https:\/\/hooks\.slack\.com\/\S+$/, say: "A Slack webhook starts with https://hooks.slack.com/" },
  DISCORD: { test: /^https:\/\/(?:\w+\.)?discord(?:app)?\.com\/api\/webhooks\/\S+$/, say: "A Discord webhook starts with https://discord.com/api/webhooks/" },
};

export function readAddress(kind: ChannelKind, input: unknown): string {
  const refuse = (message: string) => new HttpError(400, message, "url");
  const raw = String(input ?? "").trim();
  if (!raw) throw refuse("Paste the webhook's address");
  if (raw.length > 1000) throw refuse("That address is too long");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw refuse("That is not a web address");
  }
  // Tests and development post to a server on this machine.
  if (privateAllowed() && isPrivateHost(url.hostname)) return url.toString();
  const rule = HOSTS[kind];
  if (rule && !rule.test.test(raw)) throw refuse(rule.say);
  if (url.protocol !== "https:") throw refuse("The address must start with https://");
  if (url.username || url.password) throw refuse("Leave the user name and password out of the address");
  if (isPrivateHost(url.hostname)) throw refuse("That address cannot be reached from the internet");
  return url.toString();
}

export const newSigningKey = () => `whsec_${randomBytes(24).toString("base64url")}`;

/** Both are tied to the channel's row; see checker/secrets. */
export const sealChannel = (id: string, address: string, secret: string | null) => ({ address: seal(address, id), secret: secret && seal(secret, id) });

/** Something said in a channel, before it takes the shape a service wants. */
export interface ChannelMessage {
  tone: "down" | "up" | "warn" | "neutral";
  title: string;
  lines: string[];
  links: { label: string; url: string }[];
  /** What a WEBHOOK receives instead of words. */
  event: Record<string, unknown>;
}

const COLOR = { down: "#dc2626", up: "#0d9488", warn: "#d97706", neutral: "#78716c" };
const slackText = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// Names are typed by users: none of it may format, link or mention.
const discordText = (text: string) => text.replace(/([\\*_~`|>[\]()#@])/g, "\\$1");

export function bodyFor(kind: ChannelKind, message: ChannelMessage): unknown {
  const { tone, title, lines, links, event } = message;
  if (kind === "SLACK") {
    return {
      attachments: [
        {
          color: COLOR[tone],
          fallback: slackText(title),
          mrkdwn_in: ["text"],
          text: [`*${slackText(title)}*`, ...lines.map(slackText), links.map((link) => `<${link.url}|${link.label}>`).join("   ")].filter(Boolean).join("\n"),
        },
      ],
    };
  }
  if (kind === "DISCORD") {
    return {
      allowed_mentions: { parse: [] },
      embeds: [
        {
          title: discordText(title).slice(0, 250),
          color: parseInt(COLOR[tone].slice(1), 16),
          description: [...lines.map(discordText), links.map((link) => `[${link.label}](${link.url})`).join("   ")].filter(Boolean).join("\n").slice(0, 4000),
        },
      ],
    };
  }
  return event;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const WAITS = process.env.NODE_ENV === "test" ? [1, 1] : [2_000, 10_000];

/** Tries up to three times. Null when it worked, else why it did not. */
export async function insist(attempt: () => Promise<{ problem: string; final?: boolean } | null>): Promise<string | null> {
  for (let round = 0; ; round++) {
    const failed = await attempt();
    if (!failed) return null;
    if (failed.final || round >= WAITS.length) return failed.problem;
    await pause(WAITS[round]!);
  }
}

type Stored = Pick<Channel, "id" | "kind" | "address" | "secret">;

async function postOnce(channel: Stored, body: string): Promise<{ problem: string; final?: boolean } | null> {
  let address: string;
  let secret: string | null;
  try {
    address = open(channel.address, channel.id);
    secret = channel.secret && open(channel.secret, channel.id);
  } catch {
    return { problem: "Its address can no longer be read. Add the channel again.", final: true };
  }
  const headers = [{ name: "Content-Type", value: "application/json" }];
  if (secret) {
    const at = Math.floor(Date.now() / 1000);
    headers.push({ name: "Avadhi-Signature", value: `t=${at},v1=${createHmac("sha256", secret).update(`${at}.${body}`).digest("hex")}` });
  }
  const clock = new Clock(TIMEOUT_MS);
  try {
    const { status } = await request({ url: address, method: "POST", headers, body, followRedirects: false, maxBytes: 4096 }, clock);
    if (status >= 200 && status < 300) return null;
    // Asked too often, or their trouble: worth another try. The rest is not.
    return { problem: `It answered HTTP ${status}`, final: status !== 429 && status < 500 };
  } catch (error: any) {
    return { problem: error?.code === "PRIVATE_ADDRESS" ? "Its address leads to a private network" : "It did not answer", final: error?.code === "PRIVATE_ADDRESS" };
  } finally {
    clock.stop();
  }
}

/** Posts a message and remembers on the channel whether that worked. */
export async function postTo(channelId: string, message: ChannelMessage): Promise<string | null> {
  const channel = await prismaClient.channel.findUnique({ where: { id: channelId } });
  if (!channel) return "The channel was removed";
  const body = JSON.stringify(bodyFor(channel.kind, message));
  const problem = await insist(() => postOnce(channel, body));
  if (problem !== channel.problem) await prismaClient.channel.updateMany({ where: { id: channel.id }, data: { problem } });
  return problem;
}
