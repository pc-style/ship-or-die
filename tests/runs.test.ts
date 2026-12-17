/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import type { ConvexHttpClient } from "convex/browser";
import express from "express";
import cookies from "cookie-parser";
import { once } from "node:events";
import { runApi } from "../runApi";
import { afterEach, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { period } from "../standings";

const modules = import.meta.glob("../convex/**/*.*s");
const serverKey = "run-test-key";
const host = { id: 1, login: "host" };
const player = { id: 2, login: "friend" };
const proof = {
  id: 7,
  number: 42,
  authorId: 2,
  repoId: 3,
  repo: "team/app",
  lines: 50,
  mergedAt: 2000,
};

async function lobby(mode: "race" | "survival" = "race") {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(1500);
  vi.stubEnv("SERVER_KEY", serverKey);
  const db = convexTest(schema, modules);
  const code = await db.mutation(api.runs.create, {
    host,
    serverKey,
    name: "Week",
    capacity: 2,
    days: 7,
    minimum: 50,
    mode,
  });
  return { db, args: { serverKey, code } };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

it("pages through older hosted runs without losing or repeating memberships", async () => {
  const { db, args } = await lobby();
  for (let i = 0; i < 10; i++) {
    vi.setSystemTime(2000 + i);
    await db.run((ctx) =>
      ctx.db.insert("runs", {
        code: `later${i}`,
        name: "Week",
        players: [host],
        mode: "race",
        start: null,
        days: 7,
        capacity: 2,
        offset: 0,
        minimum: 0,
        practice: false,
      }),
    );
  }
  await db.mutation(internal.runs.indexRuns, {});
  const auth = { serverKey, user: 1, session: null };
  const first = await db.query(api.runs.mine, auth);
  expect(first.more).toBe(true);
  expect(first.runs.map((r) => r.code)).toEqual(
    Array.from({ length: 10 }, (_, i) => `later${9 - i}`),
  );
  const last = await db.query(api.runs.mine, {
    ...auth,
    before: first.runs[9].created,
  });
  expect(last.more).toBe(false);
  expect(last.runs.map((r) => r.code)).toEqual([args.code]);
});

it("lists hosted and joined runs across migration, settlement and ties without leaking other invites", async () => {
  const { db, args } = await lobby();
  const mine = async (user: number) =>
    (await db.query(api.runs.mine, { serverKey, user, session: null })).runs;
  await db.run(async (ctx) => {
    const legacy = {
      name: "Before",
      players: [player],
      start: null,
      mode: "survival" as const,
      days: 7 as const,
      minimum: 0,
      capacity: 8 as const,
      offset: 0,
    };
    await ctx.db.insert("runs", { ...legacy, code: "before", practice: false });
    await ctx.db.insert("runs", {
      ...legacy,
      code: "practice",
      practice: true,
    });
  });
  expect(await mine(1)).toMatchObject([{ code: args.code, score: null }]);
  expect(await mine(2)).toMatchObject([{ code: "before", score: null }]);
  await db.mutation(api.runs.join, { ...args, code: "before", player: host });
  await db.mutation(internal.runs.indexRuns, {});
  await db.mutation(internal.runs.indexRuns, {});
  await db.mutation(api.runs.join, { ...args, player });
  await db.mutation(api.runs.join, { ...args, player });
  expect(await mine(3)).toEqual([]);
  expect(await mine(1)).toHaveLength(2);
  expect(await mine(2)).toHaveLength(2);
  await db.mutation(api.runs.start, { ...args, user: 1 });
  const score = async (user: number) =>
    (await mine(user)).find((r) => r.code === args.code)?.score;
  expect(await score(2)).toMatchObject({
    rank: 1,
    winners: ["friend", "host"],
  });
  vi.setSystemTime(3000);
  await db.mutation(api.runs.record, { ...args, user: 2, proof });
  expect(await score(1)).toMatchObject({ rank: 2, prs: 0 });
  vi.setSystemTime(2000 + 7 * period);
  expect(await score(2)).toMatchObject({
    finished: false,
    closing: Date.now(),
  });
  vi.setSystemTime(Date.now() + 600000);
  expect(await score(2)).toMatchObject({
    rank: 1,
    prs: 1,
    finished: true,
    winners: ["friend"],
  });
});

it("blocks pending and accepted connections in both directions until explicitly unblocked", async () => {
  const { db } = await lobby();
  const connect = (user: number, login: string) =>
    db.mutation(api.runs.connect, { serverKey, user, login, grant: "test" });
  const sessions = [null, await connect(1, "one"), await connect(2, "two")];
  const change = (
    user: number,
    action: "request" | "accept" | "block" | "unblock",
  ) =>
    db.mutation(api.runs.friendship, {
      serverKey,
      user,
      session: sessions[user]!,
      other: 3 - user,
      action,
    });
  const list = (user: number) =>
    db.query(api.runs.friends, { serverKey, user, target: 3 - user });
  await change(2, "request");
  await change(1, "block");
  await change(1, "block");
  expect(await list(1)).toMatchObject({
    people: [],
    blocked: [{ id: 2, login: "two" }],
  });
  expect(await list(2)).toMatchObject({
    people: [],
    blocked: [],
    unavailable: true,
  });
  vi.setSystemTime(Date.now() + 365 * period);
  await connect(2, "renamed");
  await expect(change(2, "request")).rejects.toThrow(/unavailable/);
  await expect(change(1, "request")).rejects.toThrow(/unavailable/);
  await expect(change(1, "accept")).rejects.toThrow();
  await change(1, "unblock");
  await change(2, "request");
  await change(1, "accept");
  await change(2, "block");
  expect((await list(1))?.people).toEqual([]);
  await change(1, "block");
  await change(2, "unblock");
  await expect(change(2, "request")).rejects.toThrow(/unavailable/);
  await db.mutation(api.runs.settings, {
    serverKey,
    user: 2,
    session: sessions[2]!,
    action: "delete",
  });
  await db.finishAllScheduledFunctions(() => vi.runAllTimers());
  expect((await list(1))?.blocked).toEqual([{ id: 2, login: "" }]);
  sessions[2] = await connect(2, "new-account");
  await expect(change(2, "request")).rejects.toThrow(/unavailable/);
});

it("deletes only the signed OAuth account and rejects its old cookie after rejoining", async ({
  onTestFinished,
}) => {
  const { db, args } = await lobby();
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("GITHUB_CLIENT_ID", "");
  const connect = () =>
    db.mutation(api.runs.connect, {
      serverKey,
      user: 1,
      login: "Host",
      grant: "test",
    });
  const session = await connect();
  await db.mutation(api.runs.connect, {
    serverKey,
    user: 2,
    login: player.login,
    grant: "other",
  });
  await db.mutation(api.runs.friendship, {
    serverKey,
    user: 2,
    other: 1,
    action: "request",
  });
  await db.mutation(api.runs.join, { ...args, player });
  await db.mutation(api.runs.start, { ...args, user: 1 });
  vi.setSystemTime(3000);
  await db.mutation(api.runs.record, { ...args, user: 2, proof });
  await db.mutation(api.runs.record, {
    ...args,
    user: 1,
    proof: { ...proof, authorId: 1, id: 8, number: 43 },
  });
  const solo = await db.mutation(api.runs.create, {
    serverKey,
    host,
    name: "Solo",
    mode: "race",
    capacity: 2,
    minimum: 1,
    days: 7,
  });
  await db.run(async (ctx) => {
    await ctx.db.insert("publicSnapshots", {
      login: "host",
      snapshot: "profile",
      leaseUntil: 0,
      freshUntil: 4000,
      expires: 5000,
    });
  });
  const app = express().use(express.json(), cookies(serverKey));
  app.get("/login/:kind", (req, res) => {
    res
      .cookie(
        "github",
        {
          kind: "github",
          player: host,
          expires: 10000,
          oauth: req.params.kind !== "gist",
          session: req.params.kind === "oauth" ? session : undefined,
        },
        { signed: true },
      )
      .end();
  });
  app.use("/api/runs", runApi(db as unknown as ConvexHttpClient, serverKey));
  const server = app.listen(0, "127.0.0.1");
  onTestFinished(() => {
    server.close();
  });
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing port");
  const root = `http://127.0.0.1:${address.port}`;
  const cookie = async (kind: string) =>
    (await fetch(`${root}/login/${kind}`)).headers
      .get("set-cookie")!
      .split(";")[0];
  const remove = (cookie: string, actor = 1) =>
    fetch(`${root}/api/runs/settings`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ action: "delete", actor }),
    });
  const oauth = await cookie("oauth");
  const gist = await cookie("gist");
  expect((await fetch(`${root}/api/runs/mine/live`)).status).toBe(401);
  const me = async (cookie: string) =>
    (await fetch(`${root}/api/runs/me`, { headers: { cookie } })).json();
  expect((await remove(oauth + "tampered")).status).toBe(401);
  expect((await remove(await cookie("legacy"))).status).toBe(401);
  expect((await remove(gist)).status).toBe(401);
  expect(await me(gist)).toMatchObject({ user: null, account: null });
  expect((await remove(oauth, 2)).status).toBe(400);
  await expect(
    db.mutation(api.runs.settings, {
      serverKey: "wrong",
      session,
      user: 1,
      action: "delete",
    }),
  ).rejects.toThrow(/authorized/);
  const success = await remove(oauth);
  expect(success.status).toBe(200);
  expect(success.headers.get("set-cookie")).toContain("github=;");
  expect(await me(oauth)).toMatchObject({ user: null, account: null });
  expect(await me(gist)).toMatchObject({ user: null, account: null });
  await expect(connect()).rejects.toThrow(/in progress/);
  await db.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1));
  await expect(
    db.query(api.runs.mine, { serverKey, user: 1, session }),
  ).rejects.toThrow(/disconnected/);
  expect(
    await db.run((ctx) =>
      ctx.db
        .query("runMembers")
        .withIndex("by_user_run", (q) => q.eq("user", 1))
        .collect(),
    ),
  ).toEqual([]);
  expect(await me(gist)).toMatchObject({
    user: host,
    account: { linked: false },
  });
  vi.stubEnv("APP_ORIGIN", "https://example.test");
  vi.stubEnv("GITHUB_CLIENT_ID", "client");
  vi.stubEnv("GITHUB_CLIENT_SECRET", "secret");
  expect(await me(gist)).toMatchObject({ user: null, account: null });
  for (const route of ["challenge", "verify"]) {
    expect(
      (await fetch(`${root}/api/runs/${route}`, { method: "POST" })).status,
    ).toBe(403);
  }
  expect(await db.query(api.runs.get, args)).toMatchObject({
    players: [player],
    events: [proof],
  });
  expect(await db.query(api.runs.get, { serverKey, code: solo })).toBeNull();
  expect(await db.run((ctx) => ctx.db.query("links").unique())).toMatchObject({
    user: 2,
    grant: "other",
  });
  expect(await db.run((ctx) => ctx.db.query("friendships").first())).toBeNull();
  expect(
    await db.run((ctx) => ctx.db.query("publicSnapshots").first()),
  ).toBeNull();
  expect(await connect()).not.toBe(session);
  expect((await remove(oauth)).status).toBe(401);
  for (const stale of [session, null]) {
    const actor = { serverKey, user: 1, session: stale };
    await expect(db.query(api.runs.account, actor)).rejects.toThrow(
      /disconnected/,
    );
    await expect(
      db.mutation(api.runs.start, { ...args, ...actor }),
    ).rejects.toThrow(/disconnected/);
    await expect(
      db.mutation(api.runs.record, { ...args, ...actor, proof }),
    ).rejects.toThrow(/disconnected/);
  }
  await expect(
    db.mutation(api.runs.settings, {
      serverKey,
      session,
      user: 1,
      action: "delete",
    }),
  ).rejects.toThrow();
});

it("purges multiple pages of runs, credits and references before unlocking sign-in", async () => {
  const { db } = await lobby();
  const session = await db.mutation(api.runs.connect, {
    serverKey,
    user: 1,
    login: host.login,
    grant: "grant",
  });
  await db.run(async (ctx) => {
    const { _id, _creationTime, ...run } = (await ctx.db
      .query("runs")
      .unique())!;
    for (let i = 0; i < 40; i++) {
      await ctx.db.insert("runs", { ...run, code: String(i) });
      await ctx.db.insert("links", {
        user: i + 2,
        login: `test${i}`,
        grant: "other",
        declined: [{ sender: 1, until: 5000 }],
      });
    }
    for (let i = 0; i < 105; i++)
      await ctx.db.insert("credits", {
        run: _id,
        pull: { ...proof, id: i, authorId: 1 },
      });
  });
  await db.mutation(api.runs.settings, {
    serverKey,
    user: 1,
    session,
    action: "delete",
  });
  expect(await db.run((ctx) => ctx.db.get(session))).toBeNull();
  await db.finishAllScheduledFunctions(() => vi.runAllTimers());
  await db.run(async (ctx) => {
    expect(await ctx.db.query("accountDeletions").first()).toBeNull();
    expect(await ctx.db.query("runs").first()).toBeNull();
    expect(await ctx.db.query("credits").first()).toBeNull();
    const links = await ctx.db.query("links").collect();
    expect(links).toHaveLength(40);
    expect(links.every((l) => l.declined?.length === 0)).toBe(true);
  });
});

it("keeps friend requests private, reciprocal and tied to GitHub IDs", async () => {
  const { db } = await lobby();
  const list = (user: number) =>
    db.query(api.runs.friends, { serverKey, user });
  const change = (
    user: number,
    other: number,
    action: "request" | "accept" | "decline" | "remove" | "cancel",
  ) => db.mutation(api.runs.friendship, { serverKey, user, other, action });
  for (const user of [1, 2, 3])
    await db.mutation(api.runs.connect, {
      serverKey,
      user,
      login: `dev${user}`,
      grant: "secret",
    });
  await expect(
    db.query(api.runs.friends, { serverKey: "wrong", user: 1 }),
  ).rejects.toThrow();
  await expect(change(1, 1, "request")).rejects.toThrow();
  await expect(change(1, 4, "request")).rejects.toThrow();
  await change(1, 2, "request");
  expect((await list(3))?.people).toEqual([]);
  expect((await list(2))?.people).toEqual([
    { id: 1, login: "dev1", status: "incoming", village: null },
  ]);
  await expect(change(1, 2, "accept")).rejects.toThrow();
  await expect(change(2, 1, "request")).rejects.toThrow();
  await change(1, 2, "cancel");
  await change(1, 2, "request");
  await change(2, 1, "decline");
  await expect(change(1, 2, "request")).rejects.toThrow();
  vi.setSystemTime(Date.now() + 30 * period + 1000);
  await change(1, 2, "request");
  await change(2, 1, "accept");
  const appearance = {
    season: 7,
    roof: 6,
    flag: 5,
    sky: 3,
    sea: 4,
    horizon: 6,
    cliff: 7,
    path: 2,
    wall: 1,
    light: 0,
    sail: 7,
    hull: 4,
    grove: 5,
    garden: 6,
    pet: 7,
    aircraft: 1,
    particles: 2,
    ridge: 3,
    beach: 4,
    foam: 5,
    tide: 6,
    fish: 7,
    coral: 1,
    float: 2,
    tower: 3,
    cargo: 4,
    bunting: 5,
    palms: true,
    statue: false,
    dock: true,
  } as const;
  await db.mutation(api.runs.customize, { serverKey, user: 2, appearance });
  await expect(
    db.mutation(api.runs.customize, {
      serverKey,
      user: 2,
      appearance: { ...appearance, pet: 8 as never },
    }),
  ).rejects.toThrow();
  const score = { serverKey, user: 2, activeDays: 8, checked: Date.now() };
  const village = {
    days: 20,
    repos: 6,
    merges: 10,
    partial: false,
    weather: 1,
  };
  await db.mutation(api.runs.publicScore, score);
  await db.mutation(api.runs.publicScore, { ...score, village });
  await db.mutation(api.runs.publicScore, score);
  expect((await list(1))?.people[0].village).toEqual(village);
  expect((await list(1))?.people[0].appearance).toEqual(appearance);
  expect((await list(2))?.me.appearance).toEqual(appearance);
  expect(
    (await db.query(api.runs.profile, { serverKey, user: 2 })).appearance,
  ).toEqual(appearance);
  await db.mutation(api.runs.connect, {
    serverKey,
    user: 2,
    login: "renamed",
    grant: "secret2",
  });
  expect((await list(1))?.people).toMatchObject([
    { id: 2, login: "renamed", status: "friend" },
  ]);
  expect((await list(2))?.people[0].status).toBe("friend");
  await change(1, 2, "remove");
  expect((await list(2))?.people).toEqual([]);
  await change(2, 1, "request");
  await db.mutation(api.runs.settings, {
    serverKey,
    user: 2,
    action: "disconnect",
  });
  expect((await list(1))?.people).toEqual([]);
});

it("checks each decoration against credited merges and distinct UTC days", async () => {
  const { db, args } = await lobby();
  const user = player.id;
  await db.mutation(api.runs.connect, {
    serverKey,
    user,
    login: player.login,
    grant: "secret",
  });
  await db.mutation(api.runs.join, { ...args, player });
  await db.mutation(api.runs.start, { ...args, user: host.id });
  const save = (extras: {
    buoy?: boolean;
    kite?: boolean;
    galleon?: boolean;
  }) =>
    db.mutation(api.runs.customize, {
      serverKey,
      user,
      appearance: { season: 0, roof: 1, flag: 2, ...extras },
    });
  await expect(save({ buoy: true })).rejects.toThrow(/Buoy is locked/);
  for (let id = 1; id <= 10; id++) {
    const mergedAt = 3000 + (id === 10 ? period : 0) + id;
    vi.setSystemTime(mergedAt);
    await db.mutation(api.runs.record, {
      ...args,
      user,
      proof: { ...proof, id, number: id, mergedAt },
    });
    if (id === 1) await save({ buoy: true });
    if (id === 9)
      await expect(save({ galleon: true })).rejects.toThrow(
        /Galleon is locked/,
      );
  }
  await save({ galleon: true });
  await expect(save({ kite: true, galleon: true })).rejects.toThrow(
    /Kite is locked/,
  );
  const mergedAt = 3000 + 2 * period;
  vi.setSystemTime(mergedAt);
  await db.mutation(api.runs.record, {
    ...args,
    user,
    proof: { ...proof, id: 11, number: 11, mergedAt },
  });
  await save({ kite: true, buoy: true, galleon: true });
  expect(
    (await db.query(api.runs.profile, { serverKey, user })).appearance,
  ).toMatchObject({ kite: true, buoy: true, galleon: true });
});

it("keeps public rank separate from lobbies, grants and competition credit", async () => {
  const { db, args } = await lobby();
  const profile = () =>
    db.query(api.runs.profile, { serverKey, user: host.id });
  const score = (user: number, activeDays: number) =>
    db.mutation(api.runs.publicScore, {
      serverKey,
      user,
      activeDays,
      checked: Date.now(),
    });
  await score(host.id, 40);
  expect(await profile()).toMatchObject({ rank: null, history: [] });
  expect(await db.run((ctx) => ctx.db.query("links").first())).toBeNull();
  for (const [user, days] of [
    [1, 10],
    [2, 11],
    [3, 10],
  ]) {
    await db.mutation(api.runs.connect, {
      user,
      login: `person${user}`,
      grant: "secret",
      serverKey,
    });
    await score(user, days);
  }
  await db.mutation(api.runs.join, { ...args, player });
  expect((await profile()).history).toEqual([]);
  await db.mutation(api.runs.start, { ...args, user: host.id });
  vi.setSystemTime(3000);
  await db.mutation(api.runs.record, { ...args, proof, user: player.id });
  expect(await profile()).toEqual({
    appearance: null,
    rank: 2,
    participants: 3,
    limited: false,
    history: [{ date: "1970-01-01", mode: "race", days: 7 }],
  });
  expect(await db.query(api.runs.leaderboard, { serverKey })).toEqual([
    { login: "person2", days: 11 },
    { login: "person1", days: 10 },
    { login: "person3", days: 10 },
  ]);
  expect(
    (await db.query(api.runs.account, { serverKey, user: host.id })).stats
      .merges,
  ).toBe(0);
  vi.setSystemTime(3000 + period);
  expect((await profile()).rank).toBeNull();
  expect(await db.query(api.runs.leaderboard, { serverKey })).toEqual([]);
  await db.mutation(api.runs.settings, {
    serverKey,
    user: host.id,
    action: "disconnect",
  });
  expect(await profile()).toEqual({
    appearance: null,
    rank: null,
    participants: 0,
    history: [],
    limited: false,
  });
  await expect(
    db.query(api.runs.profile, { serverKey: "", user: host.id }),
  ).rejects.toThrow(/authorized/);
});

it("retires old lobbies without deleting them or letting anyone join", async () => {
  const { db, args } = await lobby();
  const id = await db.run(async (ctx) => {
    const run = (await ctx.db.query("runs").unique())!;
    await ctx.db.patch(run._id, { practice: true });
    return run._id;
  });
  expect(await db.query(api.runs.get, args)).toBeNull();
  await expect(db.mutation(api.runs.join, { ...args, player })).rejects.toThrow(
    /not found/,
  );
  expect((await db.run((ctx) => ctx.db.get(id)))?.players).toEqual([host]);
});

it("limits a duel to two verified accounts and gives the host one start", async () => {
  const { db, args } = await lobby();
  const start = (user: number) =>
    db.mutation(api.runs.start, { ...args, user });
  const join = (id: number) =>
    db.mutation(api.runs.join, { ...args, player: { ...player, id } });
  await expect(start(1)).rejects.toThrow(/Invite/);
  await expect(join(-2)).rejects.toThrow(/GitHub/);
  await join(2);
  await join(2);
  await expect(join(3)).rejects.toThrow(/taken/);
  await expect(start(2)).rejects.toThrow(/host/);
  await start(1);
  await expect(start(1)).rejects.toThrow(/already/);
  await expect(join(3)).rejects.toThrow(/started/);
  await expect(
    db.query(api.runs.get, { ...args, serverKey: "wrong" }),
  ).rejects.toThrow(/authorized/);
  expect((await db.query(api.runs.get, args))?.start).toBe(2000);
});

it("accepts only a participant's qualifying merge once, before the deadline", async () => {
  const { db, args } = await lobby();
  await db.mutation(api.runs.join, { ...args, player });
  await db.mutation(api.runs.start, { ...args, user: 1 });
  vi.setSystemTime(3000);
  const post = (change: Partial<typeof proof> = {}, user = 2) =>
    db.mutation(api.runs.record, {
      ...args,
      user,
      proof: { ...proof, ...change },
    });
  await expect(post({}, 3)).rejects.toThrow(/participants/);
  await expect(post({}, 1)).rejects.toThrow(/authored/);
  await expect(post({ lines: 49 })).rejects.toThrow(/50/);
  await expect(post({ mergedAt: 1000 })).rejects.toThrow(/inside/);
  await expect(post({ mergedAt: 4000 })).rejects.toThrow(/ahead/);
  await post();
  await expect(post({ id: 8 })).rejects.toThrow(/already/);
  await expect(post({ number: 43 })).rejects.toThrow(/already/);
  vi.setSystemTime(2000 + 7 * period + 600000);
  await expect(post({ id: 8, number: 43 })).rejects.toThrow(/over/);
  expect((await db.query(api.runs.get, args))?.events).toEqual([proof]);
});

it.each(["race", "survival"] as const)(
  "settles %s after ten minutes without extending the merge window",
  async (mode) => {
    const { db, args } = await lobby(mode);
    await db.mutation(api.runs.join, { ...args, player });
    await db.mutation(api.runs.start, { ...args, user: 1 });
    const deadline = 2000 + (mode === "race" ? 7 : 3) * period;
    vi.setSystemTime(deadline + 2000);
    const post = (mergedAt: number) =>
      db.mutation(api.runs.record, {
        ...args,
        user: 2,
        proof: { ...proof, mergedAt },
      });
    await expect(post(deadline)).rejects.toThrow(/deadline|inside/);
    await post(deadline - 1000);
    vi.setSystemTime(deadline + 600000);
    await expect(post(deadline - 2000)).rejects.toThrow(/over/);
    expect((await db.query(api.runs.get, args))?.events).toEqual([
      { ...proof, mergedAt: deadline - 1000 },
    ]);
  },
);
