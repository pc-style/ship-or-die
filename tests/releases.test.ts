/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";
import { decodeSnapshot, encodeSnapshot, releaseApi } from "../releaseApi.ts";
import { convexReleases } from "../convexReleases.ts";
import saved from "../releaseSnapshot.ts";
import { vendors } from "../discoverFeeds.ts";
import reviewed, { audit } from "../reviewedFeeds.ts";
import { admitted, model, responseSchema } from "../releaseJudge.ts";
import {
  adopt,
  compare,
  evidence,
  group,
  leaderboard,
  lineupScope,
  loadData,
  parseFeed,
  ranking,
  refresh,
  report,
  snapshot,
  thresholds,
  type Data,
  type Launch,
  type Ranking,
  type Snapshot,
} from "../releases.ts";

const day = 86400000;
const at = (date: string) => Date.parse(date);
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it("keeps removed companies out of discovery, saved evidence and both rankings while retaining boat.dev", () => {
  const data = loadData();
  const state = snapshot(saved);
  const payload = report(data, state, state.checked);
  const sources = [
    ...vendors,
    ...reviewed.startups,
    ...audit,
    ...data.startups,
  ];
  const ids = new Set([
    ...sources.map((s) => s.id),
    ...saved.feeds.map((f) => f.startup),
    ...saved.records.map((r) => r.startup),
    ...Object.keys(payload.marks),
    ...payload.launches.map((l) => l.startup),
    ...ranking(data, payload).rows.map((r) => r.id),
  ]);
  for (const id of ["resend", "supabase", "cursor", "raycast", "bolt"])
    expect(ids.has(id), id).toBe(false);
  for (const board of Object.values(payload.boards))
    expect(board).toContainEqual(
      expect.objectContaining({ id: "boat", name: "boat.dev" }),
    );
  expect(payload.launches.some((l) => l.startup === "boat")).toBe(true);
});

it("includes the ship threshold and excludes the listing threshold", () => {
  const check = (ship: number, listing: number) =>
    admitted({
      model,
      answers: {
        shipped: { type: "noul", noul: ship },
        listing: { type: "noul", noul: listing },
      },
    });
  expect(check(0.8, 0.7099)).toBe(true);
  expect(check(0.7999, 0)).toBe(false);
  expect(check(1, 0.71)).toBe(false);
});

it("reads RSS and Atom entries and drops links off the startup's hosts", () => {
  const rss = `<rss><channel><title>Feed</title><link>https://acme.dev</link>
    <item><title><![CDATA[Realtime &amp; <b>Replay</b>]]></title><link>https://acme.dev/changelog/replay</link><pubDate>Fri, 11 Dec 2026 00:00:00 -0700</pubDate></item>
    <item><title>Phish</title><link>https://evil.dev/changelog/x</link><pubDate>Fri, 11 Dec 2026 00:00:00 GMT</pubDate></item>
    <item><title>Plain http</title><link>http://acme.dev/changelog/y</link><pubDate>Fri, 11 Dec 2026 00:00:00 GMT</pubDate></item>
    <item><title>No date</title><link>https://acme.dev/changelog/z</link><pubDate>soon</pubDate></item>
  </channel></rss>`;
  expect(parseFeed(rss, ["acme.dev"])).toEqual([
    {
      title: "Realtime & Replay",
      url: "https://acme.dev/changelog/replay",
      at: at("2026-12-11T07:00:00Z"),
    },
  ]);
  const atom = `<feed><link rel="self" href="https://acme.dev/atom"/>
    <entry><title>Board &#x2192; GA</title><link rel="replies" href="https://acme.dev/comments"/><link href="https://acme.dev/changelog/board?a=1&amp;b=2"/><updated>2026-12-14T00:00:00Z</updated><published>2026-12-13T17:18:00Z</published></entry>
  </feed>`;
  expect(parseFeed(atom, ["acme.dev"])).toEqual([
    {
      title: "Board → GA",
      url: "https://acme.dev/changelog/board?a=1&b=2",
      at: at("2026-12-13T17:18:00Z"),
    },
  ]);
});

const item = (
  channel: "changelog" | "blog",
  title: string,
  url: string,
  date: string,
) => ({ startup: "acme", channel, title, url, at: at(date) });
const post = (
  id: string,
  text: string,
  date: string,
  links: string[] = [],
) => ({
  startup: "acme",
  url: `https://x.com/acme/status/${id}`,
  at: at(date),
  text,
  links,
});

it("counts one launch announced on the changelog, blog and X once", () => {
  const launches = group(
    [
      item(
        "changelog",
        "Realtime Replay is generally available",
        "https://acme.dev/changelog/replay",
        "2026-12-11T00:00:00Z",
      ),
      item(
        "blog",
        "Realtime Replay is now generally available",
        "https://acme.dev/blog/replay-ga",
        "2026-12-11T07:00:00Z",
      ),
      item(
        "changelog",
        "GPT-6.3 Astra now on AI Gateway",
        "https://acme.dev/changelog/astra",
        "2026-12-10T00:00:00Z",
      ),
      item(
        "changelog",
        "GPT-6.3 Astra Pro now on AI Gateway",
        "https://acme.dev/changelog/astra-pro",
        "2026-12-10T01:00:00Z",
      ),
    ],
    [
      post("1", "Replay is live", "2026-12-11T09:00:00Z", [
        "https://www.acme.dev/blog/replay-ga/?utm_source=x",
      ]),
      post(
        "2",
        "Introducing 𝚂𝚌𝚘𝚙𝚎𝚍 𝙼𝙲𝙿, for agents\nMore below",
        "2026-12-12T00:00:00Z",
      ),
      post("3", "Scoped MCP was a long road", "2026-12-25T00:00:00Z"),
    ],
    [
      {
        startup: "acme",
        title: "Scoped MCP",
        url: "https://acme.dev/mcp",
        post: post("4", "Meet Scoped MCP", "2026-12-12T00:00:00Z"),
      },
    ],
  );
  const by = (title: string) => launches.find((l) => l.title === title)!;
  expect(launches.map((l) => l.title).sort()).toEqual([
    "GPT-6.3 Astra Pro now on AI Gateway",
    "GPT-6.3 Astra now on AI Gateway",
    "Realtime Replay is generally available",
    "Scoped MCP",
  ]);
  expect(
    by("Realtime Replay is generally available").sources.map((s) => s.channel),
  ).toEqual(["changelog", "blog", "x"]);
  expect(by("Scoped MCP").sources.map((s) => s.url)).toEqual([
    "https://x.com/acme/status/4",
    "https://x.com/acme/status/2",
  ]);
  expect(by("GPT-6.3 Astra now on AI Gateway").sources).toHaveLength(1);
});

const launch = (
  startup: string,
  date: string,
  channels = ["changelog"],
  points: Launch["points"] = 1,
): Launch => ({
  id: `${startup}:${date}`,
  startup,
  title: date,
  url: `https://${startup}.dev/${date}`,
  at: new Date(at(date)).toISOString(),
  sources: channels.map((channel) => ({
    channel: channel as "changelog",
    url: `https://${startup}.dev/${channel}/${date}`,
    at: new Date(at(date)).toISOString(),
  })),
  points,
});

it("ranks steady weekly shipping over one busy week and flags short feeds", () => {
  const now = at("2026-12-15T00:00:00Z");
  const start = now - 28 * day;
  const startups = ["burst", "steady", "twin", "late"].map((id) => ({
    id,
    name: id,
    site: `https://${id}.dev`,
  }));
  const launches = [
    ...[1, 2, 3, 4, 5].map((h) =>
      launch("burst", `2026-12-14T0${h}:00:00Z`, ["changelog", "x"]),
    ),
    launch("steady", "2026-12-14T00:00:00Z"),
    launch("steady", "2026-11-20T00:00:00Z"),
    launch("twin", "2026-12-13T00:00:00Z"),
    launch("twin", "2026-11-19T00:00:00Z", ["changelog", "blog"]),
    launch("late", new Date(start).toISOString()),
    launch("late", new Date(start + 1).toISOString()),
  ];
  const cover = { since: now - 400 * day, live: true, asOf: now };
  const rows = leaderboard(
    startups,
    launches,
    {
      burst: cover,
      steady: cover,
      twin: cover,
      late: { ...cover, since: start + day },
    },
    now,
    4,
  );
  expect(
    rows.map((r) => [r.id, r.rank, r.activeWeeks, r.launches, r.points]),
  ).toEqual([
    ["steady", 1, 2, 2, 2],
    ["twin", 1, 2, 2, 2],
    ["burst", 3, 1, 5, 5],
    ["late", null, 1, 1, 1],
  ]);
  expect(rows.find((r) => r.id === "late")!.weeks).toEqual([1, 0, 0, 0]);
  expect(rows.find((r) => r.id === "burst")).toMatchObject({
    crossPosted: 5,
    medianGap: 0,
    weeks: [0, 0, 0, 5],
  });
  expect(rows.find((r) => r.id === "twin")).toMatchObject({
    crossPosted: 1,
    medianGap: 24,
  });
  expect(rows.map((r) => r.partial)).toEqual([false, false, false, true]);
});

it("ranks equal active weeks by points, sharing ranks across launch counts", () => {
  const now = at("2026-12-15T00:00:00Z");
  const startups = ["busy", "few", "heavy", "many", "wide"].map((id) => ({
    id,
    name: id,
    site: `https://${id}.dev`,
  }));
  const launches = [
    launch("wide", "2026-12-14T00:00:00Z"),
    launch("wide", "2026-12-05T00:00:00Z"),
    launch("wide", "2026-11-28T00:00:00Z"),
    // One launch on three channels still scores its points once.
    launch("heavy", "2026-12-14T00:00:00Z", ["changelog", "blog", "x"], 5),
    launch("heavy", "2026-12-03T00:00:00Z", ["changelog"], 5),
    launch("few", "2026-12-13T00:00:00Z", ["changelog"], 3),
    launch("few", "2026-12-13T06:00:00Z"),
    launch("few", "2026-12-02T00:00:00Z"),
    ...[1, 2, 3, 4].map((h) => launch("many", `2026-12-14T0${h}:00:00Z`)),
    launch("many", "2026-12-04T00:00:00Z"),
    ...[10, 11, 12].map((d) => launch("busy", `2026-12-${d}T00:00:00Z`)),
    launch("busy", "2026-12-06T00:00:00Z"),
  ];
  const cover = { since: now - 400 * day, live: true, asOf: now };
  const rows = leaderboard(
    startups,
    launches,
    Object.fromEntries(startups.map((s) => [s.id, cover])),
    now,
    4,
  );
  expect(
    rows.map((r) => [r.id, r.rank, r.activeWeeks, r.points, r.launches]),
  ).toEqual([
    ["wide", 1, 3, 3, 3],
    ["heavy", 2, 2, 10, 2],
    ["few", 3, 2, 5, 3],
    ["many", 3, 2, 5, 5],
    ["busy", 5, 2, 4, 4],
  ]);
});

it("unranks unknown points and counts points only inside the window", () => {
  const now = at("2026-12-15T00:00:00Z");
  const start = now - 28 * day;
  const iso = (ms: number) => new Date(ms).toISOString();
  const startups = ["edge", "stale", "unknown"].map((id) => ({
    id,
    name: id,
    site: `https://${id}.dev`,
  }));
  const launches = [
    launch("edge", iso(start), ["changelog"], 5),
    launch("edge", iso(start + 1)),
    launch("edge", iso(now), ["changelog"], 3),
    launch("edge", iso(now + 1), ["changelog"], 5),
    launch("stale", iso(start), ["changelog"], null),
    launch("stale", "2026-12-10T00:00:00Z", ["changelog"], 3),
    launch("unknown", "2026-12-14T00:00:00Z", ["changelog"], 5),
    launch("unknown", "2026-12-04T00:00:00Z", ["changelog"], null),
    launch("unknown", "2026-12-05T00:00:00Z", ["changelog", "x"], null),
  ];
  const cover = { since: now - 400 * day, live: true, asOf: now };
  const coverage = {
    edge: cover,
    stale: cover,
    unknown: { ...cover, pending: [at("2026-11-20T00:00:00Z")] },
  };
  const short = leaderboard(startups, launches, coverage, now, 4);
  expect(
    short.map((r) => [
      r.id,
      r.rank,
      r.points,
      r.launches,
      r.partial,
      r.pendingWeeks,
    ]),
  ).toEqual([
    ["edge", 1, 4, 2, false, []],
    ["stale", 2, 3, 1, false, []],
    ["unknown", null, null, 3, true, [0, 2]],
  ]);
  expect(short.map((r) => r.weeks)).toEqual([
    [1, 0, 0, 1],
    [0, 0, 0, 1],
    [0, 0, 2, 1],
  ]);
  const long = leaderboard(startups, launches, coverage, now, 12);
  expect(
    long.map((r) => [r.id, r.rank, r.points, r.launches, r.pendingWeeks]),
  ).toEqual([
    ["edge", 1, 9, 3, []],
    ["stale", null, null, 2, [7]],
    ["unknown", null, null, 3, [8, 10]],
  ]);
});

const data: Data = {
  capturedAt: "2026-12-15T08:00:00.000Z",
  startups: [
    {
      id: "acme",
      name: "Acme",
      site: "https://acme.dev",
      x: "acme",
      hosts: ["acme.dev"],
      feeds: [
        { channel: "changelog", url: "https://acme.dev/changelog.xml" },
        { channel: "blog", url: "https://acme.dev/blog.xml" },
      ],
    },
  ],
  posts: [],
  curated: [],
};
it("judges evidence once and preserves verified launches through failed rechecks", async () => {
  const now = at(data.capturedAt);
  const accepted = {
    model,
    answers: {
      shipped: { type: "noul", noul: 0.98 },
      listing: { type: "noul", noul: 0.02 },
    },
  };
  const calls: string[] = [];
  let text = "You can now retry individual jobs.";
  let fail = false;
  let score = 1;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.startsWith("https://api.typesafe.ai/")) {
      const request = JSON.parse(String(init.body));
      expect(request.model).toBe(model);
      calls.push(request.state.excerpt);
      if (request.questions.impact)
        return Response.json({
          model,
          answers: {
            impact: {
              type: "score",
              score,
              confidence: 1,
              probabilities: { 0: 0, 1: 1, 2: 0 },
            },
          },
        });
      return fail
        ? new Response(null, { status: 503 })
        : Response.json(accepted);
    }
    if (url.endsWith("blog.xml") || !text)
      return new Response("", { status: 503 });
    return new Response(
      `<item><title>Jobs</title><link>https://acme.dev/jobs</link><pubDate>2026-12-11</pubDate><description><![CDATA[<style>.x{}</style>${text}]]></description></item>`,
    );
  });
  const first = await refresh(data, snapshot(null), now, "key");
  expect(report(data, first, now).launches.map((l) => l.title)).toEqual([
    "Jobs",
  ]);
  await refresh(data, snapshot(JSON.parse(JSON.stringify(first))), now, "key");
  expect(calls).toEqual([text, text]);
  expect(first.records[0].points).toBe(3);
  score = 9;
  const rescored = await refresh(
    data,
    snapshot({ ...first, impactPolicy: "old" }),
    now,
    "key",
  );
  expect(report(data, rescored, now).boards[4][0]).toMatchObject({
    launches: 1,
    points: null,
    rank: null,
  });
  expect(calls).toHaveLength(3);
  score = 1;
  text = "";
  const recovered = await refresh(data, snapshot(rescored), now + 1, "key");
  expect(recovered.records[0].points).toBe(3);
  expect(recovered.records[0].excerpt).toBe(
    "You can now retry individual jobs.",
  );
  expect(calls.at(-1)).toBe("You can now retry individual jobs.");
  text = "You can now cancel individual jobs.";
  fail = true;
  const changed = await refresh(data, first, now, "key");
  expect(calls).toHaveLength(5);
  expect(changed.records[0].points).toBe(3);
  expect(report(data, changed, now).boards[4][0]).toMatchObject({
    launches: 1,
    pendingWeeks: [3],
    rank: null,
  });
  const empty = await refresh(
    data,
    snapshot({ ...first, policy: "old" }),
    now,
    "key",
  );
  expect(report(data, empty, now).launches).toEqual([]);
  expect(
    responseSchema.safeParse({ ...accepted, model: "jev-latest" }).success,
  ).toBe(false);
  expect(
    responseSchema.safeParse({
      ...accepted,
      answers: { ...accepted.answers, shipped: { type: "noul", noul: 2 } },
    }).success,
  ).toBe(false);
});

it("reconciles edited sections and retractions without losing a failed feed", async () => {
  const now = at(data.capturedAt);
  const feed = {
    ...data,
    startups: [
      {
        ...data.startups[0],
        hosts: ["railway.com"],
        feeds: [data.startups[0].feeds[0]],
      },
    ],
  };
  let heading = "Webistes";
  const entry = (id: string, day: number) =>
    `<item><title>Weekly</title><link>https://railway.com/${id}</link><pubDate>2026-12-${day}</pubDate><description># ${id}\nWe launched ${id} for everyone.</description></item>`;
  vi.stubGlobal("fetch", async (url: string) => {
    if (url.startsWith("https://api.typesafe.ai/"))
      return Response.json({
        model,
        answers: {
          shipped: { type: "noul", noul: 0.99 },
          listing: { type: "noul", noul: 0.01 },
        },
      });
    if (!heading) return new Response(null, { status: 500 });
    return new Response(
      entry(heading, 14).replace(`/${heading}<`, "/digest<") +
        entry("Older", 10) +
        (heading === "Webistes" ? entry("Retracted", 12) : ""),
    );
  });
  const first = await refresh(feed, snapshot(null), now, "key");
  expect(first.records).toHaveLength(3);
  heading = "Websites";
  const edited = await refresh(feed, first, now + 1, "key");
  expect(edited.records.map((r) => r.title)).toEqual(["Websites", "Older"]);
  heading = "";
  const offline = await refresh(feed, edited, now + 2, "key");
  expect(offline.records).toEqual(edited.records);
  expect(report(feed, offline, now + 2).boards[4][0]).toMatchObject({
    live: false,
    partial: true,
    rank: null,
  });
});

it("matches blog previews to GA weeks later without moving the original date", () => {
  const launches = group(
    [
      item(
        "blog",
        "Review Agent (beta)",
        "https://acme.dev/blog/agent",
        "2026-10-01",
      ),
      item(
        "changelog",
        "Review Agent is now available",
        "https://acme.dev/change/agent",
        "2026-11-30",
      ),
    ],
    [],
    [],
  );
  expect(launches).toHaveLength(1);
  expect(launches[0].at).toBe("2026-10-01T00:00:00.000Z");
});

it("separates digest features, ignores code comments and merges GA into the first usable preview", () => {
  const url = "https://railway.com/changelog/digest";
  const parts = parseFeed(
    `<item><title>Weekly updates</title><link>${url}</link><pubDate>2026-12-11</pubDate><content:encoded><![CDATA[# RailQL generally available\nQuery your logs now.\n\x60\x60\x60\n# Example\n\x60\x60\x60\n# Websites\nHost static sites.\n# Fixes and improvements\n- We fixed broken exports. You can export again.]]></content:encoded></item>`,
    ["railway.com"],
  );
  expect(parts.map((p) => p.excerpt)).toEqual([
    "Query your logs now.",
    "Host static sites.",
    "We fixed broken exports. You can export again.",
  ]);
  const launches = group(
    [
      item(
        "changelog",
        "RailQL",
        "https://railway.com/changelog/preview",
        "2026-12-04",
      ),
      ...parts.map((p) => ({
        ...p,
        startup: "acme",
        channel: "changelog" as const,
      })),
    ],
    [],
    [],
  );
  expect(new Set(launches.map((l) => l.id)).size).toBe(3);
  expect(
    launches.filter((l) => l.sources.some((s) => s.url === url)),
  ).toHaveLength(3);
  expect(launches.at(-1)?.at).toBe("2026-12-04T00:00:00.000Z");
});

it("merges a standalone announcement with a later weekly digest", () => {
  const source = post("5", "Railway Sandboxes", "2026-12-11T00:00:00Z");
  const launches = group(
    [
      item(
        "changelog",
        "Railway Sandboxes, Postgres 19, faster builds",
        "https://acme.dev/changelog/digest",
        "2026-12-18T00:00:00Z",
      ),
    ],
    [source],
    [
      {
        startup: "acme",
        title: "Railway Sandboxes",
        url: "https://acme.dev/sandboxes",
        post: source,
      },
    ],
  );
  expect(launches).toHaveLength(1);
  expect(launches[0].sources).toHaveLength(2);
});

it("pages past request closures and counts each Convex product release once", async () => {
  const newest = {
    type: "productRelease",
    stamp: Date.now() - day,
    slug: "cli-2",
    title: "CLI 2",
  };
  const older = {
    ...newest,
    stamp: newest.stamp - 7 * day,
    slug: "cli-1",
    title: "CLI 1",
  };
  const cursors = [] as (string | null)[];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const { cursor } = JSON.parse(String(init.body)).args.paginationOpts;
    cursors.push(cursor);
    const page = cursor
      ? [newest, older]
      : [{ ...newest, type: "randomImprovement", slug: "request" }, newest];
    return Response.json({
      status: "success",
      value: { page, continueCursor: "next", isDone: !!cursor },
    });
  });
  const items = await convexReleases(AbortSignal.timeout(1000));
  expect(cursors).toEqual([null, "next"]);
  expect(items.map((i) => i.title)).toEqual(["CLI 2", "CLI 1"]);
});

it("keeps the saved board and dated evidence in sync across both windows", async () => {
  const data = loadData();
  const state = snapshot(saved);
  const result = report(data, state, state.checked);
  expect(new Set(result.launches.map((l: Launch) => l.id)).size).toBe(
    result.launches.length,
  );
  expect(result.launches.map((l: Launch) => l.title)).toContain("Boxes");
  expect(result.boards[4].find((r) => r.id === "boat")).toMatchObject({
    partial: true,
    rank: null,
  });
  expect(
    result.launches.find((l) => l.title === "VM network policies")?.url,
  ).toBe("https://x.com/boatdotdev/status/2126109177751777734");
  expect(
    result.launches.find((l) => l.title === "Railway Websites")?.points,
  ).toBe(5);
  expect(
    result.launches.find((l) => l.title.includes("When a CLI command fails"))
      ?.points,
  ).toBe(1);
  expect(JSON.stringify(result.launches)).not.toMatch(
    /security incident|certification|available on AI Gateway|usage-based billing|monthly Free plan credits/i,
  );
  for (const weeks of [4, 12] as const)
    for (const row of result.boards[weeks]) {
      const end = at(result.now);
      const own = result.launches.filter(
        (l: Launch) => l.startup === row.id && at(l.at) > end - weeks * 7 * day,
      );
      expect(row.launches).toBe(own.length);
      expect(row.points).toBe(own.reduce((n, l) => n + l.points!, 0));
      expect(row.weeks).toEqual(
        Array.from({ length: weeks }, (_, i) => {
          const until = end - (weeks - i - 1) * 7 * day;
          return own.filter(
            (l: Launch) => at(l.at) > until - 7 * day && at(l.at) <= until,
          ).length;
        }),
      );
    }
});

it("ships curated data that validates and links only official pages", () => {
  const curated = loadData();
  const ids = curated.startups.map((s) => s.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids.length).toBeGreaterThan(0);
  for (const s of curated.startups)
    for (const f of s.feeds) {
      expect(s.hosts).toContain(new URL(f.url).hostname);
    }
  for (const c of curated.curated)
    expect(curated.posts.find((p) => p.id === c.post)?.startup).toBe(c.startup);
});

it("shows the judged excerpt behind each counted launch and why others were left out", () => {
  const data = loadData();
  const state = snapshot(saved);
  const result = report(data, state, state.checked);
  expect(JSON.stringify(result)).not.toContain('"excerpt"');
  expect(result.methodology).toMatchObject(thresholds);
  // The published thresholds are the ones admitted() applies.
  const verdict = (shipped: number, listing: number) => ({
    model: model as typeof model,
    answers: {
      shipped: { type: "noul" as const, noul: shipped },
      listing: { type: "noul" as const, noul: listing },
    },
  });
  const { shippedMin, listingBelow } = thresholds;
  expect(admitted(verdict(shippedMin, listingBelow - 0.0001))).toBe(true);
  expect(admitted(verdict(shippedMin - 0.0001, 0))).toBe(false);
  expect(admitted(verdict(1, listingBelow))).toBe(false);
  let counted = 0;
  let excluded = 0;
  for (const s of data.startups) {
    const proof = evidence(data, state, state.checked, s.id);
    const own = result.launches.filter((l) => l.startup === s.id);
    for (const e of proof.evidence) {
      const launch = own.find((l) => l.id === e.id)!;
      expect(launch.sources.map((x) => x.url)).toContain(e.url);
      expect(admitted(verdict(e.shipped, e.listing))).toBe(true);
      expect(e.model).toBe(model);
    }
    // Every launch with points was scored from saved evidence.
    expect(proof.evidence.map((e) => e.id).sort()).toEqual(
      own.map((l) => l.id).sort(),
    );
    for (const e of proof.excluded) {
      expect(admitted(verdict(e.shipped, e.listing))).toBe(false);
      expect(e.reason).toBe(e.shipped < shippedMin ? "unshipped" : "listing");
      expect(own.some((l) => l.url === e.url && l.title === e.title)).toBe(
        false,
      );
    }
    counted += proof.evidence.length;
    excluded += proof.excluded.length;
  }
  expect(counted).toBe(result.launches.length);
  expect(excluded).toBeGreaterThan(0);
  const railway = evidence(data, state, state.checked, "railway").evidence.find(
    (e) =>
      e.id === result.launches.find((l) => l.title === "Railway Websites")?.id,
  );
  expect(railway?.excerpt.length).toBeGreaterThan(40);
});

const accept = {
  model,
  answers: {
    shipped: { type: "noul", noul: 0.95 },
    listing: { type: "noul", noul: 0.05 },
  },
} as const;
function record(startup: string, feed: string, title: string, when: number) {
  return {
    startup,
    feed,
    url: `https://${startup}.dev/changelog/${encodeURIComponent(title)}`,
    at: when,
    title,
    digest: "d",
    verdict: accept,
    points: 3 as const,
    excerpt: `You can now use ${title}.`,
    pending: false,
  };
}

it("keeps newer startups when an older stored snapshot covers fewer feeds", () => {
  const base = loadData();
  const local = snapshot(saved);
  const now = local.checked;
  const feed = "https://newco.dev/changelog.xml";
  const expanded: Data = {
    ...base,
    startups: [
      ...base.startups,
      {
        id: "newco",
        name: "NewCo",
        site: "https://newco.dev",
        hosts: ["newco.dev"],
        feeds: [{ channel: "changelog", url: feed }],
      },
    ],
  };
  const withNew: Snapshot = {
    ...local,
    feeds: [
      ...local.feeds,
      {
        startup: "newco",
        channel: "changelog",
        url: feed,
        since: 0,
        asOf: now,
        live: true,
      },
    ],
    records: [...local.records, record("newco", feed, "Queues", now - day)],
  };
  // A compatible snapshot saved before the lineup grew, plus a dropped startup.
  const old: Snapshot = {
    ...local,
    feeds: [
      ...local.feeds,
      {
        startup: "gone",
        channel: "changelog",
        url: "https://gone.dev/rss",
        since: 0,
        asOf: now,
        live: true,
      },
    ],
    records: [
      ...local.records,
      record("gone", "https://gone.dev/rss", "Ghost", now - day),
    ],
  };
  const adopted = adopt(old, withNew, expanded);
  expect(adopted.records).toHaveLength(withNew.records.length);
  for (const state of [adopted, adopt(old, local, base)]) {
    expect(state.feeds.some((f) => f.startup === "gone")).toBe(false);
    expect(state.records.some((r) => r.startup === "gone")).toBe(false);
  }
  const result = report(expanded, adopted, now);
  const row = result.boards[4].find((r) => r.id === "newco")!;
  expect(row).toMatchObject({ launches: 1, points: 3 });
  expect(result.boards[4].some((r) => r.id === "gone")).toBe(false);
  expect(result.launches.some((l) => l.startup === "gone")).toBe(false);
  expect(result.feeds.some((f) => f.startup === "gone")).toBe(false);
  // Without a gap the stored snapshot is used as is.
  expect(adopt(withNew, local, expanded)).toBe(withNew);
  // Startups already on the board keep identical rows.
  const before = report(base, local, now);
  for (const w of ["4", "12"] as const)
    for (const r of before.boards[w])
      expect(result.boards[w].find((x) => x.id === r.id)).toEqual(r);
});

it("reports movement only against a comparable ranking about a week old", () => {
  const data = loadData();
  const state = snapshot(saved);
  const current = ranking(data, report(data, state, state.checked));
  const ranked = current.rows.filter((r) => r.window === 4 && r.rank !== null);
  expect(ranked.length).toBeGreaterThan(1);
  const [first, second] = ranked;
  const prior = (days: number, patch: Partial<Ranking> = {}): Ranking => {
    const checked = current.checked - days * day;
    return {
      ...current,
      day: new Date(checked).toISOString().slice(0, 10),
      checked,
      // Swap the top two so movement is visible and asymmetric.
      rows: current.rows.map((r) =>
        r.window !== 4
          ? r
          : r.id === first.id
            ? { ...r, rank: second.rank }
            : r.id === second.id
              ? { ...r, rank: first.rank! + 2 }
              : r,
      ),
      ...patch,
    };
  };
  const moved = compare(current, [prior(7)]);
  expect(moved.movement[4][first.id]).toBe(second.rank! - first.rank!);
  expect(moved.movement[4][second.id]).toBe(first.rank! + 2 - second.rank!);
  expect(moved.previous?.day).toBe(prior(7).day);
  expect(moved.history).toHaveLength(1);
  for (const stale of [
    prior(7, { scope: "other lineup" }),
    prior(7, { policy: "old" }),
    prior(7, { impactPolicy: "old" }),
    prior(3),
    prior(9),
  ]) {
    const none = compare(current, [stale]);
    expect(none.previous).toBeNull();
    expect(none.movement).toEqual({ 4: {}, 12: {} });
  }
  // A startup that was partial last week gets no movement.
  const partial = prior(7);
  partial.rows = partial.rows.map((r) =>
    r.id === first.id ? { ...r, partial: true, rank: null } : r,
  );
  expect(compare(current, [partial]).movement[4]).toEqual({});
  expect(compare(current, []).history).toEqual([]);
  expect(current.scope).toBe(lineupScope(data));
  expect(lineupScope({ ...data, startups: data.startups.slice(1) })).not.toBe(
    current.scope,
  );
});

it("splits large snapshots under Convex's document limit and reads legacy JSON", () => {
  // Hex excerpts compress poorly, so this is close to the worst case for 3000 launches.
  let seed = 1;
  const noise = (n: number) =>
    Array.from({ length: n }, () => {
      seed = (seed * 48271) % 2147483647;
      return (seed % 16).toString(16);
    }).join("");
  const big: Snapshot = {
    ...snapshot(saved),
    records: Array.from({ length: 3000 }, (_, i) => ({
      ...record("vercel", "https://vercel.com/atom", `Feature ${i}`, 1e12 + i),
      excerpt: noise(1400),
    })),
  };
  const encoded = encodeSnapshot(big);
  expect(encoded.parts.length).toBeGreaterThan(1);
  expect(encoded.parts.length).toBeLessThanOrEqual(15);
  for (const p of encoded.parts)
    expect(p.byteLength).toBeLessThanOrEqual(900_000);
  expect(encoded.snapshot.length).toBeLessThan(100);
  expect(decodeSnapshot(encoded)).toEqual(big);
  expect(decodeSnapshot({ snapshot: JSON.stringify(saved) })).toEqual(saved);
  expect(decodeSnapshot({ snapshot: "{", parts: [] })).toBeNull();
});

const modules = import.meta.glob("../convex/**/*.*s");
const KEY = "server-key-for-tests";
function convex() {
  vi.stubEnv("SERVER_KEY", KEY);
  return convexTest(schema, modules);
}

it("saves snapshot parts atomically and replaces the previous parts", async () => {
  const t = convex();
  const first = encodeSnapshot(snapshot(saved));
  const save = (base: number, checked: number, enc = first) =>
    t.mutation(api.launches.save, { serverKey: KEY, base, checked, ...enc });
  expect(await save(0, 10)).toBe(true);
  expect(await save(0, 11)).toBe(false);
  expect(await save(10, 20)).toBe(true);
  const stored = (await t.query(api.launches.latest, { serverKey: KEY }))!;
  expect(stored.checked).toBe(20);
  expect(snapshot(decodeSnapshot(stored))).toEqual(snapshot(saved));
  expect(await t.query(api.launches.checked, { serverKey: KEY })).toBe(20);
  const parts = await t.run((ctx) =>
    ctx.db.query("launchSnapshotParts").collect(),
  );
  expect(new Set(parts.map((p) => p.checked))).toEqual(new Set([20]));
  await expect(
    t.query(api.launches.latest, { serverKey: "wrong" }),
  ).rejects.toThrow();
});

it("keeps the better daily ranking and returns stored rankings", async () => {
  const t = convex();
  const data = loadData();
  const state = snapshot(saved);
  const today = ranking(data, report(data, state, state.checked));
  const worse = {
    ...today,
    checked: today.checked + 1,
    rows: today.rows.map((r) => ({ ...r, rank: null, partial: true })),
  };
  const record = (r: Ranking) =>
    t.mutation(api.launches.recordRanking, { serverKey: KEY, ranking: r });
  expect(await record(today)).toBe(true);
  expect(await record(worse)).toBe(false);
  await expect(record({ ...today, day: "2020-01-01" })).rejects.toThrow();
  const stored = await t.query(api.launches.rankings, {
    serverKey: KEY,
    since: "2000-01-01",
  });
  expect(stored).toEqual([today]);
});

it("limits suggestions per client, merges duplicates and keeps them server-only", async () => {
  const t = convex();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(at("2026-12-15T12:00:00Z"));
  const client = (n: number) => String(n).padStart(64, "0");
  const suggest = (who: number, url: string) =>
    t.mutation(api.launches.suggest, {
      serverKey: KEY,
      client: client(who),
      kind: "startup",
      name: "Acme",
      url,
      key: `startup:${url}`,
      note: "",
    });
  expect(await suggest(1, "a.dev")).toBe("created");
  expect(await suggest(2, "a.dev")).toBe("duplicate");
  expect(await suggest(2, "a.dev")).toBe("duplicate");
  for (const u of ["b", "c", "d", "e"])
    expect(await suggest(1, u)).toBe("created");
  expect(await suggest(1, "f")).toBe("limited");
  expect(await suggest(3, "f")).toBe("created");
  vi.setSystemTime(at("2026-12-15T13:00:01Z"));
  expect(await suggest(1, "g")).toBe("created");
  const list = await t.query(api.launches.suggestions, { serverKey: KEY });
  expect(list.find((s) => s.key === "startup:a.dev")?.votes).toBe(2);
  expect(JSON.stringify(list)).not.toContain(client(1));
  await expect(
    t.query(api.launches.suggestions, { serverKey: "" }),
  ).rejects.toThrow();
});

it("validates suggestions without fetching the submitted URL", async () => {
  const calls: unknown[] = [];
  const db = {
    query: async () => 0,
    mutation: async (_fn: unknown, args: Record<string, unknown>) => {
      calls.push(args);
      return calls.length > 2 ? "limited" : "created";
    },
  };
  const express = (await import("express")).default;
  const app = express();
  app.use(express.json());
  app.use("/api/releases", releaseApi(db as never, KEY));
  const server = app.listen(0);
  const port = (server.address() as { port: number }).port;
  const real = fetch;
  const outbound: string[] = [];
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    if (!String(url).startsWith(`http://127.0.0.1:${port}`))
      outbound.push(String(url));
    return real(url, init);
  });
  const post = async (body: object) => {
    const r = await fetch(`http://127.0.0.1:${port}/api/releases/suggestions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return [r.status, await r.json()];
  };
  try {
    const [startup] = loadData().startups;
    const own = `${startup.site}/changelog/missing`;
    expect(
      await post({
        kind: "release",
        startup: "t3code",
        url: "https://github.com/other/repo/releases/tag/v1.0.0",
        note: "Wrong repo",
      }),
    ).toMatchObject([400, {}]);
    expect(
      await post({
        kind: "release",
        startup: startup.id,
        url: "https://evil.dev/x",
        note: "x",
      }),
    ).toMatchObject([400, {}]);
    expect(
      await post({ kind: "release", startup: "nope", url: own, note: "x" }),
    ).toMatchObject([400, {}]);
    expect(
      await post({
        kind: "startup",
        name: "Local",
        url: "https://127.0.0.1/rss",
      }),
    ).toMatchObject([400, {}]);
    expect(
      await post({ kind: "startup", name: "Plain", url: "http://acme.dev" }),
    ).toMatchObject([400, {}]);
    expect(
      await post({ kind: "startup", name: "Known", url: startup.site }),
    ).toEqual([200, { status: "duplicate" }]);
    expect(
      await post({
        kind: "startup",
        name: "Bot",
        url: "https://bot.dev",
        website: "x",
      }),
    ).toEqual([200, { status: "created" }]);
    expect(calls).toHaveLength(0);
    expect(
      await post({
        kind: "release",
        startup: startup.id,
        url: own,
        date: "2026-12-14",
        note: "Queues",
      }),
    ).toEqual([200, { status: "created" }]);
    expect(calls[0]).toMatchObject({
      kind: "release",
      startup: startup.id,
      url: own,
      date: "2026-12-14",
      note: "Queues",
    });
    expect((calls[0] as { client: string }).client).toMatch(/^[a-f0-9]{64}$/);
    await post({
      kind: "startup",
      name: "Acme",
      url: "https://www.acme.dev/changelog",
    });
    expect(calls[1]).toMatchObject({ key: "startup:acme.dev" });
    expect(
      await post({ kind: "startup", name: "Acme", url: "https://acme.dev" }),
    ).toMatchObject([429, {}]);
    expect(outbound).toEqual([]);
  } finally {
    server.close();
  }
});
