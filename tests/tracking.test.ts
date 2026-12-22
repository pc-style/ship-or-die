/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import type { ConvexHttpClient } from "convex/browser";
import { afterEach, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import schema from "../convex/schema";
import { api } from "../convex/_generated/api";
import { authenticate, authorization, tracker, fingerprint } from "../tracking";
import { period, standings } from "../standings";

const modules = import.meta.glob("../convex/**/*.*s");
const start = Date.UTC(2026, 11, 15, 11);
const serverKey = "test-only-key";
const host = { id: 101, login: "captain" };
const owner = { serverKey, user: host.id };
const item = (id: number, at: number, privateRepo = false) => ({
  fullDatabaseId: String(id),
  merged: true,
  mergedAt: new Date(start + at).toISOString(),
  createdAt: new Date(start + at - 120000).toISOString(),
  changedFiles: 2,
  commits: { totalCount: 1 },
  reviews: { totalCount: 0 },
  mergedBy: { databaseId: 101 },
  author: { __typename: "User", databaseId: 101, login: "captain" },
  baseRefName: "main",
  additions: 47,
  deletions: 3,
  number: id,
  repository: {
    nameWithOwner: privateRepo ? "team/secret" : "team/public",
    databaseId: privateRepo ? 445566 : 44,
    visibility: privateRepo ? "PRIVATE" : "PUBLIC",
    defaultBranchRef: { name: "main" },
  },
});

async function setup() {
  vi.useFakeTimers({ toFake: ["Date"] });
  // Ranked clocks round up to the next whole GitHub second.
  vi.setSystemTime(start - 500);
  vi.stubEnv("SERVER_KEY", serverKey);
  vi.stubEnv("APP_ORIGIN", "https://example.com");
  vi.stubEnv("GITHUB_CLIENT_ID", "client");
  vi.stubEnv("GITHUB_CLIENT_SECRET", "secret");
  vi.stubEnv("TYPESAFE_API_KEY", "judge-key");
  const db = convexTest(schema, modules);
  const sync = tracker(db as unknown as ConvexHttpClient, serverKey);
  const { url, verifier } = authorization();
  const params = new URL(url).searchParams;
  expect(params.get("code_challenge")).toBe(
    createHash("sha256").update(verifier).digest("base64url"),
  );
  expect(params.get("redirect_uri")).toBe(
    "https://example.com/api/runs/github/callback",
  );
  expect(url).not.toContain("secret");
  const requests: {
    query: string;
    variables: { q: string; cursor: string | null };
  }[] = [];
  const nodes = [item(1001, 1000)];
  const hidden = [item(998877, 3000, true)];
  const commits: object[] = [];
  let viewer = 101;
  const renewed = vi.fn();
  const judge = vi.fn((_input: unknown) =>
    Response.json({
      model: "jev-1.14.0",
      answers: { fake: { type: "noul", noul: 0.02 } },
    }),
  );
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url === "https://api.typesafe.ai/v1/systemone") {
      expect((init.headers as Record<string, string>).Authorization).toBe(
        "Bearer judge-key",
      );
      return judge(JSON.parse(String(init.body)));
    }
    if (url.endsWith("/access_token")) {
      const body = JSON.parse(String(init.body));
      if (body.refresh_token) {
        renewed(body.refresh_token);
        return Response.json({
          access_token: "ghu_renewed",
          expires_in: 28800,
          refresh_token: "next",
        });
      }
      return Response.json({
        access_token: "ghu_initial",
        refresh_token: "rotate-test",
        expires_in: 60,
      });
    }
    if (url.endsWith("/user")) return Response.json({ ...host, type: "User" });
    if (
      !url.endsWith("/graphql") ||
      (init.headers as Record<string, string>).Authorization !==
        (String(init.body).includes("author:captain")
          ? "Bearer public-reader"
          : "Bearer ghu_renewed")
    )
      throw Error("Invalid request");
    const body = JSON.parse(String(init.body));
    if (body.query === "{viewer{id}}")
      return Response.json({ data: { viewer: { id: "U_101" } } });
    if (/repositories\(|node\(id/.test(body.query)) {
      // Two commits per page, so the third needs the follow-up query.
      const offset = Number(body.variables.cursor ?? 0);
      const repo = {
        id: "R_1",
        visibility: "PRIVATE",
        pushedAt: new Date(start + 9000).toISOString(),
        defaultBranchRef: {
          target: {
            history: {
              nodes: commits.slice(offset, offset + 2),
              pageInfo: {
                hasNextPage: offset + 2 < commits.length,
                endCursor: String(offset + 2),
              },
            },
          },
        },
      };
      return Response.json({
        data: body.variables.repo
          ? { node: repo }
          : {
              viewer: {
                databaseId: viewer,
                repositories: {
                  nodes: [repo, { ...repo, visibility: "INTERNAL" }],
                  pageInfo: { hasNextPage: false, endCursor: null },
                },
              },
            },
      });
    }
    requests.push(body);
    const list = body.variables.q.includes("is:private") ? hidden : nodes;
    const offset = Number(body.variables.cursor);
    return Response.json({
      data: {
        viewer: { databaseId: viewer },
        search: {
          issueCount: list.length,
          nodes: list.slice(offset, offset + 1),
          pageInfo: {
            hasNextPage: offset + 1 < list.length,
            endCursor: String(offset + 1),
          },
        },
      },
    });
  });
  const { grant, player } = await authenticate(
    serverKey,
    "test-code",
    verifier,
  );
  expect(player).toEqual(host);
  expect(grant).not.toContain("ghu_");
  await db.mutation(api.runs.connect, { ...owner, grant, login: host.login });
  async function run(mode: "race" | "survival" = "race") {
    const code = await db.mutation(api.runs.create, {
      serverKey,
      host,
      mode,
      name: "Test",
      minimum: 50,
      capacity: 2,
      days: 7,
    });
    await db.mutation(api.runs.join, {
      serverKey,
      code,
      player: { id: 202, login: "mate" },
    });
    await db.mutation(api.runs.start, { ...owner, code });
    return { serverKey, code };
  }
  return {
    db,
    sync,
    run,
    requests,
    nodes,
    hidden,
    commits,
    judge,
    renewed,
    changeViewer: () => {
      viewer = 202;
    },
  };
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("shares only recent public merges with watching friends outside ranked runs", async () => {
  const { db, sync, nodes, requests, renewed, changeViewer } = await setup();
  vi.stubEnv("GITHUB_PUBLIC_READ_TOKEN", "public-reader");
  changeViewer();
  const mate = { serverKey, user: 202 };
  await db.mutation(api.runs.connect, {
    ...mate,
    login: "mate",
    grant: "opaque",
  });
  await db.mutation(api.runs.settings, { ...owner, action: "enable" });
  await db.mutation(api.runs.friendship, {
    ...owner,
    other: 202,
    action: "request",
  });
  await db.mutation(api.runs.watchOcean, mate);
  expect((await sync()).active).toBe(0);
  await db.mutation(api.runs.friendship, {
    ...mate,
    other: 101,
    action: "accept",
  });
  await db.mutation(api.runs.watchOcean, mate);
  nodes.push(
    item(1001, 1000),
    { ...item(1002, 2000), baseRefName: "release" },
    item(1003, 3000, true),
    item(1004, 5000 - period),
    item(1005, 6000),
  );
  vi.setSystemTime(start + 5000);
  expect((await sync()).successful).toBe(1);
  const list = async () => (await db.query(api.runs.friends, mate))?.people;
  expect((await list())?.[0].ships?.map((s) => s.id)).toEqual([1002, 1001]);
  expect(renewed).not.toHaveBeenCalled();
  expect(requests.every((r) => r.variables.q.includes("is:public"))).toBe(true);
  expect((await db.query(api.runs.account, owner)).stats.merges).toBe(0);
  vi.stubGlobal("fetch", async () => new Response(null, { status: 503 }));
  expect(await sync()).toEqual({ active: 1, successful: 0 });
  expect((await list())?.[0].ships).toBeUndefined();
  expect((await db.query(api.runs.account, owner)).failed).toBe(false);
  vi.setSystemTime(start + 150000);
  expect((await sync()).active).toBe(0);
  await db.mutation(api.runs.friendship, {
    ...mate,
    other: 101,
    action: "remove",
  });
  expect(await list()).toEqual([]);
});

it("exchanges a single-use refresh token once across independent sync workers", async () => {
  const { db, run, renewed, sync } = await setup();
  const args = await run();
  vi.setSystemTime(start + 5000);
  const second = tracker(db as unknown as ConvexHttpClient, serverKey);
  await Promise.all([sync(), second(host.id)]);
  await second(host.id);
  expect(renewed).toHaveBeenCalledTimes(1);
  expect((await db.query(api.runs.get, args))?.events).toHaveLength(1);
  expect((await db.query(api.runs.account, owner)).failed).toBe(false);
});

it("refreshes, pages, filters, and credits each qualifying merge once across automatic and manual posts", async () => {
  const { db, run, sync, nodes, requests, renewed } = await setup();
  const a = await run();
  const b = await run();
  nodes.push(
    { ...item(1002, 1000), additions: 46 },
    { ...item(1003, 1000), baseRefName: "dev" },
    item(1004, -1),
    { ...item(1005, 1000), author: { ...item(1, 0).author, databaseId: 202 } },
    item(1006, 2000),
  );
  vi.setSystemTime(start + 10000);
  const manual = {
    ...owner,
    code: a.code,
    proof: {
      id: 1001,
      repo: "team/public",
      number: 1001,
      repoId: 44,
      authorId: 101,
      lines: 50,
      mergedAt: start + 1000,
    },
    fingerprint: fingerprint(serverKey, 1001),
  };
  await db.mutation(api.runs.record, manual);
  await sync();
  await sync();
  expect(renewed).toHaveBeenCalledExactlyOnceWith("rotate-test");
  expect(requests.every((r) => r.variables.q.includes("is:public"))).toBe(true);
  for (const args of [a, b]) {
    const result = await db.query(api.runs.get, args);
    expect(result?.events.map((e) => e.id)).toEqual([1001, 1006]);
    expect(result?.stats[0]).toEqual({ flag: 0 });
  }
  expect((await db.query(api.runs.account, owner)).stats).toEqual({
    merges: 2,
    days: 1,
    flag: 0,
  });
  await expect(
    db.mutation(api.runs.record, { ...manual, code: b.code }),
  ).rejects.toThrow(/already/);
});

it("counts private island days outside runs without publishing or repeatedly judging them", async () => {
  const { db, sync, judge, requests } = await setup();
  await db.mutation(api.runs.settings, { ...owner, action: "enable" });
  vi.setSystemTime(start + 600000);
  expect((await sync()).successful).toBe(1);
  await sync(host.id);
  expect(requests.every((r) => r.variables.q.includes("is:private"))).toBe(
    true,
  );
  expect(judge).toHaveBeenCalledTimes(1);
  expect(judge.mock.calls[0][0]).toMatchObject({
    state: {
      files: 2,
      minutesOpen: 2,
      commits: 1,
      reviews: 0,
      selfMerged: true,
      additions: 47,
      deletions: 3,
    },
  });
  expect(JSON.stringify(judge.mock.calls)).not.toMatch(
    /captain|secret|998877|445566|2026-|ghu_|fingerprint/,
  );
  expect((await db.query(api.runs.account, owner)).privateDays).toEqual({
    "2026-12-15": 1,
  });
  expect(await db.query(api.runs.profile, owner)).not.toHaveProperty(
    "privateDays",
  );
  await db.mutation(api.runs.settings, { ...owner, action: "disable" });
  expect((await sync(host.id)).active).toBe(0);
});

it("counts direct private commits on the island only, once, after opting in", async () => {
  const { db, sync, run, hidden, nodes, commits, judge } = await setup();
  hidden.length = nodes.length = 0;
  const race = await run();
  const commit = (oid: string, at: number, author = 101, puller?: number) => ({
    oid,
    committedDate: new Date(start + at).toISOString(),
    additions: 12,
    deletions: 4,
    changedFilesIfAvailable: 2,
    parents: { totalCount: 1 },
    author: { user: { databaseId: author } },
    associatedPullRequests: {
      nodes: puller ? [{ author: { databaseId: puller } }] : [],
    },
  });
  commits.push(
    commit("aaa1", 5000),
    commit("aaa2", 4000, 202),
    commit("aaa3", 3000, 101, 101),
    commit("aaa4", 3000, 101, 202),
    commit("aaa5", -86400000),
    commit("aaa6", 86400000 * 3),
    { ...commit("aaa7", 3000, 101, 202), parents: { totalCount: 2 } },
  );
  await db.mutation(api.runs.settings, { ...owner, action: "enable" });
  vi.setSystemTime(start + 600000);
  // One verdict of the pair fails, so only the other is kept until the retry.
  judge.mockReturnValueOnce(new Response(null, { status: 503 }));
  await sync(host.id);
  expect((await db.query(api.runs.account, owner)).failed).toBe(false);
  const days = async () =>
    (await db.query(api.runs.account, owner)).privateCommitDays;
  expect(await days()).toEqual({ "2026-12-15": 1 });
  expect((await sync(host.id)).successful).toBe(1);
  expect(await days()).toEqual({ "2026-12-15": 2 });
  await sync(host.id);
  expect(judge).toHaveBeenCalledTimes(3);
  expect(judge.mock.calls[0][0]).toMatchObject({
    state: { additions: 12, deletions: 4, files: 2 },
  });
  expect(JSON.stringify(judge.mock.calls)).not.toMatch(/aaa|2026-|R_1|U_101/);
  expect((await db.query(api.runs.get, race))?.events).toHaveLength(0);
  // Run syncs in between must not postpone the ten-minute commit scan.
  commits.push(commit("bbb1", 700000));
  vi.setSystemTime(start + 900000);
  await sync();
  expect(await days()).toEqual({ "2026-12-15": 2 });
  vi.setSystemTime(start + 1201000);
  await sync();
  expect(await days()).toEqual({ "2026-12-15": 3 });
  judge.mockReturnValueOnce(
    Response.json({
      model: "jev-1.14.0",
      answers: { fake: { type: "noul", noul: 0.95 } },
    }),
  );
  commits.push(commit("bbb2", 1200000));
  await sync(host.id);
  expect(await days()).toEqual({ "2026-12-15": 3 });
  // Without its PRs, a commit could be one their merge already counted.
  commits.push({ ...commit("ccc1", 1200000), associatedPullRequests: null });
  await sync(host.id);
  expect((await db.query(api.runs.account, owner)).failed).toBe(false);
  expect(await days()).toEqual({ "2026-12-15": 3 });
  commits.pop();
  commits.push({
    ...commit("ccc4", 1200000),
    associatedPullRequests: { nodes: [null] },
  });
  await sync(host.id);
  expect((await db.query(api.runs.account, owner)).failed).toBe(false);
  expect(await days()).toEqual({ "2026-12-15": 3 });
  commits.pop();
  // A manual sync scans commits even when it joins a run-only check.
  commits.push(commit("ccc2", 1200000));
  await Promise.all([sync(), sync(host.id)]);
  expect(await days()).toEqual({ "2026-12-15": 4 });
  // Two hosts polling together scan a due account once.
  commits.push(commit("ccc3", 1300000));
  vi.setSystemTime(start + 1900000);
  judge.mockClear();
  const other = tracker(db as unknown as ConvexHttpClient, serverKey);
  await Promise.all([sync(), other()]);
  expect(judge).toHaveBeenCalledTimes(1);
  expect(await days()).toEqual({ "2026-12-15": 5 });
  // Run work used up the time, so the scan stays due for the next poll.
  vi.setSystemTime(start + 2600000);
  hidden.push(item(77, 2000000, true));
  commits.push(commit("ddd1", 2000000));
  judge.mockImplementationOnce(() => {
    vi.setSystemTime(start + 2631000);
    return Response.json({
      model: "jev-1.14.0",
      answers: { fake: { type: "noul", noul: 0.02 } },
    });
  });
  await sync();
  expect(await days()).toEqual({ "2026-12-15": 5 });
  expect((await db.query(api.runs.account, owner)).failed).toBe(false);
  // It also moves behind accounts that were already due.
  const [late] = await db.run((ctx) => ctx.db.query("links").collect());
  expect(late.nextPrivateCheck).toBeGreaterThanOrEqual(start + 2631000);
  vi.setSystemTime(start + 2660000);
  await sync();
  expect(await days()).toEqual({ "2026-12-15": 6 });
  await db.mutation(api.runs.settings, { ...owner, action: "disconnect" });
  expect(
    await db.run((ctx) => ctx.db.query("privateCommits").collect()),
  ).toEqual([]);
});

it("excludes fake merges from both races and activity, retries outages and applies race minimums separately", async () => {
  const { db, sync, run, hidden, nodes, judge } = await setup();
  nodes.length = 0;
  const race = await run(),
    survival = await run("survival");
  await db.mutation(api.runs.settings, { ...owner, action: "enable" });
  vi.setSystemTime(start + 6000);
  judge.mockReturnValueOnce(new Response(null, { status: 503 }));
  expect((await sync()).successful).toBe(0);
  expect((await db.query(api.runs.account, owner)).privateDays).toEqual({});
  expect((await db.query(api.runs.get, race))?.events).toHaveLength(0);
  judge.mockReturnValueOnce(
    Response.json({
      model: "jev-1.14.0",
      answers: { fake: { type: "noul", noul: 0.9 } },
    }),
  );
  await sync();
  expect((await db.query(api.runs.account, owner)).privateDays).toEqual({});
  hidden.push({ ...item(42, 4000, true), additions: 1 }, item(43, 5000, true));
  await sync();
  await sync();
  expect(judge).toHaveBeenCalledTimes(4);
  expect((await db.query(api.runs.account, owner)).privateDays).toEqual({
    "2026-12-15": 2,
  });
  for (const args of [race, survival])
    expect((await db.query(api.runs.get, args))?.events).toHaveLength(1);
});

it("still awards private credit when public search fails", async () => {
  const { db, sync, run } = await setup();
  const args = await run();
  await db.mutation(api.runs.settings, { ...owner, action: "enable" });
  vi.setSystemTime(start + 5000);
  const original = fetch;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) =>
    url.endsWith("/graphql") && !String(init.body).includes("is:private")
      ? new Response(null, { status: 503 })
      : original(url, init),
  );
  await sync();
  const result = await db.query(api.runs.get, args);
  expect(result?.events.map((e) => e.id)).toEqual([-1]);
  expect(Object.keys(result!.stats[0])).toEqual(["flag"]);
  expect((await db.query(api.runs.account, owner)).failed).toBe(true);
});

it("only counts private merges after consent and exposes just the scoring day, even after disconnect", async () => {
  const { db, sync, run, requests, hidden, nodes } = await setup();
  nodes.length = 0;
  const args = await run();
  vi.setSystemTime(start + 2500);
  expect((await db.query(api.runs.account, owner)).privateEnabled).toBe(false);
  await db.mutation(api.runs.settings, { ...owner, action: "enable" });
  hidden.push(item(223344, 2000, true));
  hidden[0].additions = 827;
  vi.setSystemTime(start + 5000);
  await sync();
  const search = requests.find((r) => r.variables.q.includes("is:private"))!;
  expect(search.query).not.toMatch(/nameWithOwner|\bnumber\b|title|url|body/);
  const result = await db.query(api.runs.get, args);
  expect(result?.events).toEqual([
    {
      id: -1,
      authorId: 101,
      lines: 50,
      repo: "",
      repoId: 0,
      number: 0,
      mergedAt: start,
    },
  ]);
  expect(JSON.stringify(result)).not.toMatch(
    /secret|998877|445566|ghu_|fingerprint/,
  );
  const records = await db.run((ctx) => ctx.db.query("credits").collect());
  expect(JSON.stringify(records)).not.toMatch(/secret|998877|445566/);
  const [job] = await db.query(api.runs.tracking, {
    ...owner,
    now: Date.now(),
  });
  await db.mutation(api.runs.settings, { ...owner, action: "disable" });
  const hash = fingerprint(serverKey, 333);
  await expect(
    db.mutation(api.runs.record, {
      ...owner,
      code: args.code,
      autoLink: job._id,
      proof: { ...records[0].pull, id: hash },
      fingerprint: hash,
    }),
  ).rejects.toThrow(/disabled/);
  await db.mutation(api.runs.settings, { ...owner, action: "disconnect" });
  expect((await sync()).active).toBe(0);
  expect((await db.query(api.runs.account, owner)).stats.merges).toBe(1);
});

it("settles a late automatic Survival merge, preserving flags when health later dies", async () => {
  const { db, sync, run, nodes } = await setup();
  const args = await run("survival");
  const race = await run();
  nodes.splice(0, 1, item(2020, 3 * period - 1000), item(2021, 3 * period));
  vi.setSystemTime(start + 3 * period + 120000);
  await sync();
  expect((await db.query(api.runs.get, args))?.events.map((e) => e.id)).toEqual(
    [2020],
  );
  vi.setSystemTime(start + 7 * period + 601000);
  expect((await sync()).active).toBe(0);
  const data = (await db.query(api.runs.get, race))!;
  expect(
    standings({ ...data, start }, data.events, Date.now()).rows[0].stage,
  ).toBe(3);
  expect(data.stats[0].flag).toBe(0);
});

it("fails closed on a different GitHub viewer and reports sync failure", async () => {
  const { db, sync, run, changeViewer } = await setup();
  const args = await run();
  vi.setSystemTime(start + 5000);
  changeViewer();
  expect((await sync()).successful).toBe(0);
  expect((await db.query(api.runs.get, args))?.events).toEqual([]);
  expect((await db.query(api.runs.account, owner)).failed).toBe(true);
});
