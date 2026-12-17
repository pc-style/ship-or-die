import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import express from "express";
import cookieParser from "cookie-parser";
import { profileApi } from "../profileApi";
import { ConvexHttpClient } from "convex/browser";

const modules = import.meta.glob("../convex/**/*.*s");
const serverKey = "test-only";
const args = {
  serverKey,
  login: "Ada",
  visitor: "visitor",
  verified: false,
  authenticated: true,
};
beforeEach(() => {
  vi.stubEnv("SERVER_KEY", serverKey);
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("only grants a signed lookup cookie for the production host and lookup action", async () => {
  vi.stubEnv("TURNSTILE_SECRET_KEY", "testing");
  vi.stubEnv("APP_ORIGIN", "https://app.example");
  const request = fetch;
  const app = express().use(express.json(), cookieParser(serverKey));
  app.use(
    profileApi(new ConvexHttpClient("https://test.convex.cloud"), serverKey),
  );
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise((resolve) => server.once("listening", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw Error("missing address");
    const verify = async (hostname: string, action: string) => {
      vi.stubGlobal("fetch", async () =>
        Response.json({ success: true, hostname, action }),
      );
      return request(`http://127.0.0.1:${address.port}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: "dummy" }),
      });
    };
    expect((await verify("other.example", "profile_lookup")).status).toBe(403);
    expect((await verify("app.example", "other")).status).toBe(403);
    const ok = await verify("app.example", "profile_lookup");
    expect(ok.headers.get("set-cookie")).toMatch(
      /^lookup=s%3A.*HttpOnly; Secure/,
    );
  } finally {
    server.close();
  }
});

it("shares one refresh across instances, serves stale data and fences expired writers", async () => {
  const db = convexTest(schema, modules);
  const claim = () => db.mutation(api.profiles.claim, args);
  await expect(
    db.mutation(api.profiles.claim, { ...args, serverKey: "other" }),
  ).rejects.toThrow("Not authorized");
  const first = await claim();
  expect(
    await db.mutation(api.profiles.claim, {
      ...args,
      login: "ADA",
      visitor: "second",
    }),
  ).toMatchObject({ pending: true });
  const publish = {
    serverKey,
    ...first.lease!,
    snapshot: "preview",
    ttl: 60000,
    preview: true,
  };
  await db.mutation(api.profiles.publish, publish);
  expect(await claim()).toMatchObject({ snapshot: "preview", pending: true });
  await db.mutation(api.profiles.publish, {
    ...publish,
    preview: false,
    snapshot: "done",
  });
  expect(await claim()).toMatchObject({ snapshot: "done", pending: false });
  vi.setSystemTime(Date.now() + 60001);
  expect(await claim()).toMatchObject({
    snapshot: "done",
    stale: true,
    lease: expect.anything(),
  });
  expect(await db.mutation(api.profiles.publish, publish)).toBe(false);
  vi.setSystemTime(Date.now() + 3600001);
  await db.mutation(internal.profiles.cleanup, {});
  expect((await claim()).snapshot).toBeUndefined();
});

it("charges only uncached names, challenges bursts and enforces the verified ceiling", async () => {
  const db = convexTest(schema, modules);
  const claim = (login: string, verified = false) =>
    db.mutation(api.profiles.claim, { ...args, login, verified });
  for (let n = 0; n < 5; n++)
    expect((await claim(`user${n}`)).lease).toBeDefined();
  expect((await claim("User0")).pending).toBe(true);
  expect((await claim("six")).challenge).toBe(true);
  for (let n = 5; n < 7; n++)
    expect((await claim(`user${n}`, true)).lease).toBeDefined();
  expect(await claim("last", true)).toMatchObject({
    challenge: false,
    retryAt: Date.now() + 60000,
  });
  const blocked = await claim("last");
  expect(blocked.challenge).toBe(true);
  vi.setSystemTime(blocked.retryAt!);
  expect((await claim("last")).lease).toBeDefined();
});

it("reserves search capacity for linked users when public demand peaks", async () => {
  const db = convexTest(schema, modules);
  await db.run((ctx) =>
    ctx.db.insert("links", { login: "ada", user: 2, grant: "test" }),
  );
  const reserve = (user: number, visitor = "first", verified = false) =>
    db.mutation(api.profiles.reserveSearch, {
      serverKey,
      user,
      visitor,
      verified,
      authenticated: true,
    });
  for (let i = 0; i < 8; i++) expect(await reserve(1)).toBeNull();
  expect(await reserve(1)).toBe(Date.now() + 60000);
  const denied = await db.mutation(api.profiles.claim, {
    ...args,
    visitor: "first",
  });
  expect(denied.challenge).toBe(true);
  expect(denied.lease).toBeUndefined();
  expect(
    (await db.mutation(api.profiles.claim, { ...args, visitor: "second" }))
      .lease,
  ).toBeDefined();
  for (let i = 0; i < 8; i++)
    expect(await reserve(1, "first", true)).toBeNull();
  expect(await reserve(1, "first", true)).toBe(Date.now() + 60000);
  for (let i = 0; i < 8; i++) expect(await reserve(1, "second")).toBeNull();
  expect(await reserve(1, "third")).toBe(Date.now() + 60000);
  expect(await reserve(2)).toBeNull();
});

it("only refreshes linked badges and still serves cached public snapshots", async () => {
  const db = convexTest(schema, modules);
  const badge = (login: string) =>
    db.mutation(api.profiles.claim, { ...args, visitor: "badge", login });
  for (let i = 0; i < 12; i++)
    expect((await badge(`random${i}`)).lease).toBeUndefined();
  const first = await db.mutation(api.profiles.claim, args);
  await db.mutation(api.profiles.publish, {
    serverKey,
    ...first.lease!,
    snapshot: "cached",
    ttl: 1000,
    preview: false,
  });
  vi.setSystemTime(Date.now() + 1001);
  expect(await badge("ADA")).toEqual({ snapshot: "cached", stale: true });
  for (let i = 0; i < 4; i++) {
    const login = `player${i}`;
    await db.mutation(api.runs.connect, {
      serverKey,
      login,
      user: i + 1,
      grant: "test",
    });
    expect(
      (
        await db.mutation(api.profiles.claim, {
          ...args,
          login,
          visitor: "preview",
        })
      ).lease,
    ).toBeUndefined();
    expect(!!(await badge(login)).lease).toBe(i < 3);
  }
});

it("blocks new claims until the shared Core reserve resets", async () => {
  const db = convexTest(schema, modules);
  const until = Date.now() + 90000;
  await db.mutation(api.profiles.protectCore, { serverKey, until });
  expect(await db.mutation(api.profiles.claim, args)).toMatchObject({
    retryAt: until,
  });
  vi.setSystemTime(until);
  expect((await db.mutation(api.profiles.claim, args)).lease).toBeDefined();
});

it("keeps linked admissions open and never challenges a visitor for global failures", async () => {
  const db = convexTest(schema, modules);
  await db.mutation(api.runs.connect, {
    serverKey,
    user: 12,
    login: "Ada",
    grant: "test",
  });
  const claim = (login: string, visitor: string) =>
    db.mutation(api.profiles.claim, {
      ...args,
      authenticated: false,
      login,
      visitor,
    });
  for (let n = 0; n < 3; n++) await claim(`account${n}`, `visitor${n}`);
  for (let n = 0; n < 6; n++)
    expect(await claim(`another${n}`, "new")).toMatchObject({
      challenge: false,
    });
  expect((await claim("ADA", "new")).lease).toBeDefined();
});
