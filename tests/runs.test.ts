/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../convex/_generated/api";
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
  vi.useFakeTimers({ toFake: ["Date"] });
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
  expect(
    (await db.query(api.runs.account, { serverKey, user: host.id })).stats
      .merges,
  ).toBe(0);
  vi.setSystemTime(3000 + period);
  expect((await profile()).rank).toBeNull();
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
