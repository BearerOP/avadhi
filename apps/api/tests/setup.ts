import type { Server } from "node:http";

// The routes run for real against a throwaway Postgres, never the one in .env:
// TEST_DATABASE_URL has to be given and has to be on this machine.
const url = process.env.TEST_DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  throw new Error("Set TEST_DATABASE_URL to a local, migrated database to run these tests");
}
process.env.DATABASE_URL = url;
process.env.NODE_ENV = "test";
process.env.NOTIFY_SECRET = "test-secret";
process.env.SECRETS_KEY = "test-key-test-key-test-key-test-key";
process.env.ALLOW_PRIVATE_TARGETS = "1";
process.env.WEB_URL = "https://web.test";

export interface SentMail {
  to: string;
  subject: string;
  text: string;
  html: string;
}
/** Every email the API tried to send. */
export const mails: SentMail[] = [];
const relay = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(request) {
    mails.push((await request.json()) as SentMail);
    return Response.json({ messageId: "test" });
  },
});
process.env.MAIL_RELAY_URL = `http://127.0.0.1:${relay.port}/mail`;

const { prismaClient } = await import("store/client");
const { default: express } = await import("express");
const { default: cookieParser } = await import("cookie-parser");
const { default: v1 } = await import("../routes/v1/index");
export const db = prismaClient;

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use("/api/v1", v1);
const server: Server = await new Promise((resolve) => {
  const started = app.listen(0, "127.0.0.1", () => resolve(started));
});
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`;

export const RUN = `t${Date.now().toString(36)}`;

export interface Person {
  id: string;
  email: string;
  token: string;
}

export async function person(name: string): Promise<Person> {
  const email = `${name}.${RUN}@example.test`.toLowerCase();
  const user = await db.user.create({ data: { name, email } });
  const token = `${RUN}-${name}`;
  await db.session.create({ data: { userId: user.id, sessionToken: token, expires: new Date(Date.now() + 3_600_000) } });
  return { id: user.id, email, token };
}

export async function call(who: Person | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(who ? { cookie: `next-auth.session-token=${who.token}` } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json: any = await response.json().catch(() => null);
  return { status: response.status, data: json?.data, message: json?.message as string | undefined, field: json?.field as string | undefined };
}

export async function cleanUp() {
  await db.organization.deleteMany({ where: { members: { some: { user: { email: { endsWith: `.${RUN}@example.test` } } } } } });
  await db.user.deleteMany({ where: { email: { endsWith: `.${RUN}@example.test` } } });
}
