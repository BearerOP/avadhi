import { afterAll, beforeAll, expect, test } from "bun:test";
import { call, cleanUp, db, person, type Person } from "./setup";

let ann: Person;
beforeAll(async () => {
  ann = await person("session");
});
afterAll(cleanUp);

test("a session that is over is 401, one that cannot be looked up is 503", async () => {
  expect((await call(ann, "GET", "/org")).status).toBe(200);
  expect((await call(null, "GET", "/org")).status).toBe(401);
  expect((await call({ ...ann, token: "nobody" }, "GET", "/org")).status).toBe(401);

  await db.$executeRaw`ALTER TABLE "Session" RENAME TO "SessionAway"`;
  try {
    expect(await call(ann, "GET", "/org")).toMatchObject({ status: 503, message: "Session validation failed" });
  } finally {
    await db.$executeRaw`ALTER TABLE "SessionAway" RENAME TO "Session"`;
  }
  expect((await call(ann, "GET", "/org")).status).toBe(200);

  await db.session.update({ where: { sessionToken: ann.token }, data: { expires: new Date(0) } });
  expect(await call(ann, "GET", "/org")).toMatchObject({ status: 401, message: "Session expired" });
});
