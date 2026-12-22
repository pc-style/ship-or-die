import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { personalActivity } from "../calendarStats";
import type { ActivityFound, Checkpoint } from "../publicActivity.ts";

let publicActivity: typeof import("../publicActivity.ts").publicActivity;
beforeEach(async () => {
  vi.resetModules();
  ({ publicActivity } = await import("../publicActivity.ts"));
});

const DAY = 86400000;
const now = Date.UTC(2026, 11, 15, 12); // Tue Dec 15 2026, 12:00 UTC
const today = Date.UTC(2026, 11, 15);
const from = today - 89 * DAY; // Sep 17
const iso = (t: number) => new Date(t).toISOString();
const ada = {
  id: 101,
  login: "Ada",
  type: "User",
  avatar_url: "https://avatars.githubusercontent.com/u/101",
  html_url: "https://github.com/Ada",
};

type Route = (url: URL) => Response | Promise<Response>;
/** Serves GitHub by path; search routes get the page number. Records every request. */
function github(routes: {
  user?: Route;
  commits?: (page: number, url: URL) => Response;
  issues?: (page: number, url: URL) => Response;
  pull?: Route;
}) {
  const fetch = vi.fn(async (input: string, _init?: RequestInit) => {
    const url = new URL(input);
    const page = Number(url.searchParams.get("page"));
    if (url.pathname.startsWith("/users/"))
      return (routes.user ?? (() => Response.json(ada)))(url);
    if (url.pathname === "/search/commits")
      return (routes.commits ?? (() => search([])))(page, url);
    if (url.pathname === "/search/issues")
      return (routes.issues ?? (() => search([])))(page, url);
    if (url.pathname.includes("/pulls/") && routes.pull)
      return routes.pull(url);
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
const search = (items: object[], total = items.length, incomplete = false) =>
  Response.json({ total_count: total, incomplete_results: incomplete, items });
const limited = () =>
  new Response('{"message":"API rate limit exceeded"}', {
    status: 403,
    headers: {
      "x-ratelimit-remaining": "0",
      "x-ratelimit-reset": "1797340000",
    },
  });

let sha = 0;
function commit(date: string, overrides: object = {}) {
  return {
    sha: `sha${++sha}`,
    author: { id: 101 },
    commit: { committer: { date } },
    repository: { full_name: "Ada/engine", private: false },
    ...overrides,
  };
}
function issue(
  number: number,
  created: number,
  merged?: number,
  repo = "Ada/engine",
) {
  return {
    number,
    title: `Change ${number}`,
    user: { id: 101 },
    created_at: iso(created),
    updated_at: iso(merged ?? created),
    repository_url: `https://api.github.com/repos/${repo}`,
    pull_request: merged === undefined ? null : { merged_at: iso(merged) },
  };
}
const found = async (login = "ada") => {
  const activity = await publicActivity(login, now);
  if (activity.status !== "active" && activity.status !== "inactive")
    expect.fail(`expected activity, got ${JSON.stringify(activity)}`);
  return activity as ActivityFound;
};
const dayOf = (a: ActivityFound, date: string) =>
  a.calendar.find((d) => d.date === date)!;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it("places landmarks on the first counted day and excludes private or unrelated copies", async () => {
  github({
    commits: () =>
      search([
        commit(iso(today)),
        commit(iso(from), {
          repository: { full_name: "Ada/private", private: true },
        }),
        commit(iso(from), {
          repository: { full_name: "Other/fork", private: false },
        }),
      ]),
    issues: () =>
      search([
        issue(1, from + 2 * DAY, today, "ada/Engine"),
        issue(2, today, undefined, "Ada/ui"),
      ]),
  });
  const activity = await found();
  expect(activity.landmarks).toEqual([
    { repo: "ada/Engine", firstDay: 2, opened: 1, merged: 1, commits: 1 },
    { repo: "Ada/ui", firstDay: 89, opened: 1, merged: 0, commits: 0 },
  ]);
});

it("uses GitHub's identity, UTC days and only public commits by that account, with no token", async () => {
  vi.stubEnv("GITHUB_PUBLIC_READ_TOKEN", "");
  const twice = commit("2026-12-10T09:00:00Z");
  const fetch = github({
    commits: () =>
      search([
        commit("2026-12-14T23:59:59Z"),
        // 05:00 at +07:00 is still Dec 13 in UTC.
        commit("2026-12-14T05:00:00.000+07:00"),
        twice,
        { ...twice, repository: { full_name: "Fork/engine", private: false } },
        commit("2026-12-12T10:00:00Z", {
          repository: { full_name: "Ada/secret", private: true },
        }),
        commit("2026-12-12T10:00:00Z", { author: { id: 999 } }),
        commit(iso(from - 1)),
      ]),
  });
  const a = await found("ADA");
  expect(a.user).toEqual({
    id: 101,
    login: "Ada",
    avatarUrl: "https://avatars.githubusercontent.com/u/101",
    url: "https://github.com/Ada",
  });
  expect(a.calendar).toHaveLength(90);
  expect(a.calendar[0].date).toBe("2026-09-17");
  expect(a.calendar[89].date).toBe("2026-12-15");
  expect(dayOf(a, "2026-12-14").commits).toBe(1);
  expect(dayOf(a, "2026-12-13").commits).toBe(1);
  expect(dayOf(a, "2026-12-12").total).toBe(0);
  expect(dayOf(a, "2026-12-10").commits).toBe(1);
  expect(a.totals).toMatchObject({ commits: 3, repos: 1, activeDays: 3 });
  expect(a.partial).toBe(false);
  for (const [, init] of fetch.mock.calls)
    expect(init?.headers).not.toHaveProperty("Authorization");
  const query = new URL(fetch.mock.calls[1][0]).searchParams.get("q");
  expect(query).toContain(
    "author:Ada is:public committer-date:2026-09-17T00:00:00Z..2026-12-15T12:00:00Z",
  );
});

it("ignores commits forged into strangers' repositories but keeps ones where the person works", async () => {
  github({
    commits: () =>
      search([
        commit(iso(today - DAY), {
          repository: { full_name: "Stranger/autopost", private: false },
        }),
        commit(iso(today - DAY), {
          repository: { full_name: "Stranger/autopost", private: false },
        }),
        commit(iso(today - 2 * DAY), {
          repository: { full_name: "XO/lint", private: false },
        }),
      ]),
    // An old issue in XO/lint, updated in the window, shows Ada works there.
    issues: () =>
      search([
        {
          ...issue(3, Date.UTC(2020, 0, 1), undefined, "XO/lint"),
          updated_at: iso(today - 5 * DAY),
        },
      ]),
  });
  const a = await found();
  expect(a.totals).toMatchObject({ commits: 1, repos: 1, opened: 0 });
  expect(dayOf(a, "2026-12-14").total).toBe(0);
  expect(dayOf(a, "2026-12-13").commits).toBe(1);
  // The forged commits from yesterday would have kept the island at stage 0.
  expect(a.health.stage).toBe(1);
  expect(a.notes.join(" ")).toContain(
    "Skipped 2 commits in other people's repositories",
  );
});

it("applies private counts to personal streaks, growth and health without changing the public snapshot", async () => {
  github({});
  const shared = await found();
  const personal = personalActivity(
    shared,
    {
      "2026-12-14": 2,
      "2026-12-15": 1,
      "2026-09-01": 4,
    },
    { "2026-12-13": 5 },
  );
  expect(personal).toMatchObject({
    status: "active",
    health: { stage: 0 },
    totals: { merged: 3, commits: 5, activeDays: 3 },
    streak: { current: 3, longest: 3 },
    ships: [],
    landmarks: [],
  });
  expect(personal.calendar.at(-2)).toMatchObject({ total: 2, merged: 2 });
  expect(
    personal.achievements.find((item) => item.id === "first-ship")?.earned,
  ).toBe(true);
  expect(shared.calendar.at(-2)?.total).toBe(0);
  expect(shared.health.stage).toBe(3);
});

it("calls a fully read account with no public activity inactive and its island dead", async () => {
  github({});
  const a = await found();
  expect(a.status).toBe("inactive");
  expect(a.partial).toBe(false);
  expect(a.calendar.every((d) => d.complete && d.total === 0)).toBe(true);
  expect(a.health).toEqual({ stage: 3, missed: null, deadline: null });
  expect(a.streak).toEqual({
    current: 0,
    longest: 0,
    lastActiveAt: null,
    exact: true,
  });
  expect(a.achievements.every((x) => !x.earned)).toBe(true);
});

it("keeps the island alive through the UTC day after activity and decays one stage per missed day", async () => {
  const cases = [
    [today + 1000, 0, today + 2 * DAY],
    [today - DAY + 1000, 0, today + DAY],
    [today - 2 * DAY + 1000, 1, today],
    [today - 3 * DAY + 1000, 2, today - DAY],
    [today - 6 * DAY + 1000, 3, today - 4 * DAY],
  ] as const;
  for (const [at, stage, deadline] of cases) {
    github({ commits: () => search([commit(iso(at))]) });
    const a = await found();
    expect(a.health.stage, iso(at)).toBe(stage);
    expect(a.health.deadline, iso(at)).toBe(deadline);
  }
});

it("counts a streak through yesterday while today is still empty", async () => {
  github({
    commits: () =>
      search([
        commit(iso(today - DAY + 5)),
        commit(iso(today - 2 * DAY + 5)),
        commit(iso(today - 3 * DAY + 5)),
        commit(iso(today - 10 * DAY + 5)),
        commit(iso(today - 11 * DAY + 5)),
        commit(iso(today - 12 * DAY + 5)),
        commit(iso(today - 13 * DAY + 5)),
      ]),
  });
  const a = await found();
  expect(a.streak).toMatchObject({ current: 3, longest: 4, exact: true });
  expect(a.streak.lastActiveAt).toBe(today - DAY + 5);
});

it("reads two pages of a busy account and marks only the days it fully covered", async () => {
  // 100 commits per day, newest first: page 1 covers Dec 15 and Dec 14, page 2 Dec 13 and Dec 12.
  const perDay = (t: number) =>
    Array.from({ length: 50 }, () => commit(iso(t)));
  const pages = [
    [...perDay(today + 1000), ...perDay(today - DAY + 1000)],
    [...perDay(today - 2 * DAY + 1000), ...perDay(today - 3 * DAY + 1000)],
    [...perDay(today - 4 * DAY + 1000), ...perDay(today - 5 * DAY + 1000)],
  ];
  const fetch = github({ commits: (page) => search(pages[page - 1], 9000) });
  const a = await found();
  expect(
    fetch.mock.calls.filter(([u]) => u.includes("search/commits")),
  ).toHaveLength(2);
  expect(a.status).toBe("active");
  expect(a.partial).toBe(true);
  const commits = a.coverage.find((c) => c.source === "commits")!;
  expect(commits).toMatchObject({
    complete: false,
    total: 9000,
    read: 200,
    error: null,
  });
  // Dec 12 could continue on page 3, so it is not complete.
  expect(commits.completeFrom).toBe(today - 2 * DAY);
  expect(dayOf(a, "2026-12-13").complete).toBe(true);
  expect(dayOf(a, "2026-12-12")).toMatchObject({
    commits: 50,
    complete: false,
  });
  expect(a.totals.commits).toBe(200);
  expect(a.health).toMatchObject({ stage: 0 });
  expect(a.streak.exact).toBe(false);
  expect(a.notes.join(" ")).toContain(
    "Days before Dec 13 may be missing some.",
  );
});

it("leaves the island unknown when the newest activity could not be read", async () => {
  github({
    commits: limited,
    issues: () => search([issue(7, today - 10 * DAY)]),
  });
  const a = await found();
  expect(a.status).toBe("active");
  expect(a.partial).toBe(true);
  expect(a.health).toEqual({ stage: null, missed: null, deadline: null });
  expect(a.calendar.every((d) => !d.complete)).toBe(true);
  expect(a.coverage.find((c) => c.source === "commits")).toMatchObject({
    error: "rate_limited",
    completeFrom: null,
    total: null,
  });
  expect(a.notes.join(" ")).toMatch(/request limit stopped the commits read/);
  expect(a.notes.join(" ")).toMatch(/Island health is unknown/);
});

it("calls a dead island dead even when older evidence went unread", async () => {
  // Old issues updated 9 days ago fill page 1; page 2 is unread, so anything there is older still.
  const old = Array.from({ length: 100 }, (_, i) => ({
    ...issue(i + 1, Date.UTC(2019, 0, 1)),
    updated_at: iso(today - 9 * DAY + 1000),
  }));
  github({ issues: (page) => (page === 1 ? search(old, 500) : limited()) });
  const a = await found();
  expect(a.status).toBe("inactive");
  expect(a.partial).toBe(true);
  expect(a.health).toEqual({ stage: 3, missed: null, deadline: null });

  // A last active day 9 days ago with every later day read is an exact count.
  const commits = Array.from({ length: 100 }, () =>
    commit(iso(today - 9 * DAY + 1000)),
  );
  github({
    commits: (page) => (page === 1 ? search(commits, 500) : limited()),
  });
  expect((await found()).health).toEqual({
    stage: 3,
    missed: 8,
    deadline: today - 7 * DAY,
  });
});

it("reports GitHub's limits as unavailable with the reset time when nothing was read", async () => {
  vi.useFakeTimers({ now });
  github({ user: () => limited() });
  expect(await publicActivity("ada", now)).toEqual({
    status: "unavailable",
    login: "ada",
    checkedAt: now,
    reason: "rate_limited",
    retryAt: 1797340000000,
  });
  vi.setSystemTime(1797340000001);
  github({
    commits: limited,
    issues: () => new Response(null, { status: 502 }),
  });
  expect(await publicActivity("ada", now)).toMatchObject({
    status: "unavailable",
    reason: "rate_limited",
    retryAt: 1797340000000,
  });
  github({
    issues: () =>
      new Response("{}", { status: 429, headers: { "retry-after": "30" } }),
  });
  const result = await publicActivity("ada", now);
  expect(result).toMatchObject({
    status: "unavailable",
    reason: "rate_limited",
  });
  expect((result as { retryAt: number }).retryAt).toBeGreaterThan(Date.now());
});

it("broadcasts the authenticated Core floor at 1,000 remaining", async () => {
  vi.useFakeTimers({ now });
  vi.stubEnv("GITHUB_PUBLIC_READ_TOKEN", "test-only");
  const protectCore = vi.fn(async () => {});
  github({
    user: () =>
      Response.json(ada, {
        headers: {
          "x-ratelimit-remaining": "1000",
          "x-ratelimit-reset": "1797340000",
        },
      }),
  });
  await publicActivity("ada", now, {
    protectCore,
    preview: async () => {},
    reserveSearch: async () => null,
  });
  expect(protectCore).toHaveBeenCalledWith(1797340000000);
  expect(await publicActivity("bob", now)).toMatchObject({
    reason: "rate_limited",
  });
});

it("reserves the last 15 anonymous requests across profiles until reset", async () => {
  vi.useFakeTimers({ now });
  vi.stubEnv("GITHUB_PUBLIC_READ_TOKEN", "");
  const fetch = github({
    user: () =>
      Response.json(ada, {
        headers: {
          "x-ratelimit-remaining": "15",
          "x-ratelimit-reset": "1797340000",
        },
      }),
  });
  await found();
  fetch.mockClear();
  expect(await publicActivity("bob", now)).toMatchObject({
    reason: "rate_limited",
    retryAt: 1797340000000,
  });
  expect(fetch).not.toHaveBeenCalled();
  vi.setSystemTime(1797340000001);
  await found();
  expect(fetch).toHaveBeenCalled();
});

it("stops asking for a search resource after GitHub limits it", async () => {
  const full = Array.from({ length: 100 }, () => commit(iso(today - DAY)));
  const fetch = github({ commits: () => search(full, 900), issues: limited });
  const original = fetch.getMockImplementation()!;
  fetch.mockImplementation(async (input, init) => {
    // Commits page 1 answers after issues has hit the limit.
    if (input.includes("search/commits"))
      await new Promise((r) => setTimeout(r, 20));
    return original(input, init);
  });
  const a = await found();
  expect(fetch.mock.calls.filter(([u]) => u.includes("search/"))).toHaveLength(
    2,
  );
  expect(a.coverage[0]).toMatchObject({ read: 100, error: "rate_limited" });
});

it("retries one incomplete search page, then reports it honestly", async () => {
  let calls = 0;
  github({
    commits: () => search([commit(iso(today - DAY))], 1, ++calls === 1),
  });
  const a = await found();
  expect(calls).toBe(2);
  expect(a.coverage[0]).toMatchObject({ complete: true, error: null });

  calls = 0;
  github({
    commits: () => (++calls, search([commit(iso(today - DAY))], 900, true)),
  });
  const b = await found();
  expect(calls).toBe(2);
  expect(b.coverage[0]).toMatchObject({
    complete: false,
    error: "incomplete_search",
    completeFrom: null,
  });
  expect(b.calendar[88].commits).toBe(1);
  // A commit read from yesterday proves the island alive; unread commits today could only extend the deadline.
  expect(b.health).toEqual({ stage: 0, missed: 0, deadline: null });

  github({ commits: () => search([commit(iso(today + 1000))], 900, true) });
  expect((await found()).health).toEqual({
    stage: 0,
    missed: 0,
    deadline: today + 2 * DAY,
  });
  github({ commits: () => search([commit(iso(today - 2 * DAY))], 900, true) });
  expect((await found()).health.stage).toBeNull();
});

it("lists merged public PRs as ships and sizes only the six newest, three at a time", async () => {
  const sizes = [49, 50, 499, 500, 10, 20, 30, 40];
  const pulls = sizes.map((_, i) =>
    issue(
      i + 1,
      today - 20 * DAY,
      today - i * DAY - 1000,
      i === 1 ? "Rust/core" : "Ada/engine",
    ),
  );
  pulls.push(issue(50, today - 200 * DAY, from - 1000)); // merged before the window
  pulls.push(issue(51, today - 3 * DAY)); // an issue
  let running = 0;
  let peak = 0;
  const sized: string[] = [];
  github({
    issues: () => search(pulls),
    pull: async (url) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 10));
      running--;
      const n = Number(url.pathname.split("/").pop());
      sized.push(url.pathname);
      return Response.json({
        additions: sizes[n - 1] - 1,
        deletions: 1,
        changed_files: 2,
        merged_at: iso(today),
        base: { repo: { private: false } },
      });
    },
  });
  const a = await found();
  expect(peak).toBeLessThanOrEqual(3);
  expect(sized).toHaveLength(6);
  expect(a.totals.merged).toBe(8);
  expect(a.totals.opened).toBe(9);
  expect(a.ships.map((s) => s.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(a.ships.map((s) => s.points)).toEqual([1, 2, 2, 3, 1, 1, null, null]);
  expect(a.ships[1]).toMatchObject({
    repo: "Rust/core",
    url: "https://github.com/Rust/core/pull/2",
    external: true,
    lines: 50,
    files: 2,
    basis: "50 lines changed in 2 files: 2 points",
  });
  expect(a.ships[0].external).toBe(false);
  expect(a.ships[6].basis).toMatch(/Not sized/);
  expect(a.scope).toMatchObject({ points: 10, sized: 6, unsized: 2 });
  const earned = a.achievements.filter((x) => x.earned).map((x) => x.id);
  expect(earned).toEqual(
    expect.arrayContaining(["first-ship", "big-ship", "open-source"]),
  );
  expect(earned).not.toContain("ship-10");
  expect(a.achievements.find((x) => x.id === "ship-10")).toMatchObject({
    progress: 8,
    target: 10,
  });
});

it("leaves ships unsized when GitHub limits size lookups or the PR is no longer public", async () => {
  github({
    issues: () =>
      search([
        issue(1, today - DAY, today - 1000),
        issue(2, today - DAY, today - 2000),
      ]),
    pull: (url) =>
      url.pathname.endsWith("/1")
        ? limited()
        : Response.json({
            additions: 900,
            deletions: 0,
            changed_files: 1,
            merged_at: iso(today),
            base: { repo: { private: true } },
          }),
  });
  const a = await found();
  expect(a.ships.map((s) => s.points)).toEqual([null, null]);
  expect(a.ships[0].basis).toMatch(/request limit/);
  expect(a.scope).toMatchObject({ points: 0, sized: 0, unsized: 2 });
  expect(a.achievements.find((x) => x.id === "big-ship")?.earned).toBe(false);
  expect(a.notes.join(" ")).toMatch(/not sized because GitHub's request limit/);
});

it("rejects missing logins, organizations and bots without guessing", async () => {
  const fetch = github({ user: () => new Response(null, { status: 404 }) });
  for (const login of [
    "",
    "-ada",
    "a".repeat(40),
    "ada/../x",
    "dependabot[bot]",
  ])
    expect(await publicActivity(login, now)).toMatchObject({
      status: "missing",
      reason: "invalid_login",
    });
  expect(fetch).not.toHaveBeenCalled();
  expect(await publicActivity("nobody", now)).toMatchObject({
    status: "missing",
    reason: "not_found",
  });
  github({
    user: () =>
      Response.json({ ...ada, login: "GitHub", type: "Organization" }),
  });
  expect(await publicActivity("github", now)).toMatchObject({
    status: "missing",
    login: "GitHub",
    reason: "not_a_person",
  });
});

it("stops calling GitHub once the call has used its time budget", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  const fetch = github({
    // Each search page takes 7 seconds and commits always has more.
    commits: () => {
      vi.setSystemTime(Date.now() + 7000);
      return search(
        Array.from({ length: 100 }, () => commit(iso(today - DAY))),
        9000,
      );
    },
    issues: () => {
      vi.setSystemTime(Date.now() + 7000);
      return search([], 0);
    },
  });
  const a = await found();
  // user + commits page 1 + issues page 1 run; commits page 2 starts after the 12s budget.
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(a.coverage[0]).toMatchObject({ error: "github_error", read: 100 });
});

it("streams a preview then crosses GitHub's 1,000-result boundary without losing tied timestamps", async () => {
  vi.stubEnv("GITHUB_PUBLIC_READ_TOKEN", "test-only");
  const commits = Array.from({ length: 1007 }, (_, i) =>
    commit(iso(now - Math.floor(i / 3) * 1000)),
  );
  const issues = Array.from({ length: 211 }, (_, i) =>
    issue(i + 1, now - i * 1000),
  );
  const fetch = github({
    commits: (page, url) => {
      const upper = Date.parse(url.searchParams.get("q")!.split("..")[1]);
      const rows = commits.filter(
        (c) => Date.parse(c.commit.committer.date) <= upper,
      );
      expect(page).toBeLessThanOrEqual(10);
      return search(rows.slice((page - 1) * 100, page * 100), rows.length);
    },
    issues: (page, url) =>
      url.searchParams.get("q")!.includes("is:pr ")
        ? search([])
        : search(issues.slice((page - 1) * 100, page * 100), issues.length),
  });
  const preview = vi.fn(async (activity: ActivityFound) => {
    expect(activity.partial).toBe(true);
    expect(activity.totals).toMatchObject({ commits: 100, opened: 100 });
  });
  const reserveSearch = vi.fn(async () => null);
  let resume: Checkpoint | undefined;
  const onCap = vi.fn();
  const partial = await publicActivity("ada", now, {
    onCap,
    preview,
    reserveSearch,
    save: (state) => {
      resume = state;
    },
  });
  expect(partial).toMatchObject({ partial: true });
  expect(reserveSearch).toHaveBeenCalledTimes(10);
  expect(onCap).toHaveBeenCalledOnce();
  const result = await publicActivity("ada", now + 601000, {
    preview,
    reserveSearch,
    resume,
  });
  expect(preview).toHaveBeenCalledOnce();
  expect(result).toMatchObject({
    partial: false,
    totals: { commits: 1007, opened: 211 },
  });
  expect(reserveSearch).toHaveBeenCalledTimes(15);
  for (const [url, init] of fetch.mock.calls) {
    expect(init?.headers).toHaveProperty("Authorization", "Bearer test-only");
    if (url.includes("/search/"))
      expect(new URL(url).searchParams.get("q")).toContain("is:public");
  }
});

it("resumes the unfinished source and doesn't mark an unconfirmed external commit dead", async () => {
  const issues = Array.from({ length: 100 }, (_, n) =>
    issue(n + 1, today - 9 * DAY),
  );
  const pages: number[] = [];
  const fetch = github({
    commits: () =>
      search([
        commit(iso(now), {
          repository: { full_name: "Team/tool", private: false },
        }),
      ]),
    issues: (n) => {
      pages.push(n);
      return n === 1
        ? search(issues, 101)
        : search([issue(101, today - 10 * DAY, undefined, "Team/tool")], 101);
    },
  });
  let budget = 2;
  let resume: Checkpoint | undefined;
  const opts = {
    preview: async () => {},
    reserveSearch: async () => (budget-- > 0 ? null : now + 60000),
    save: (value: Checkpoint) => {
      resume = value;
    },
  };
  const a = await publicActivity("ada", now, opts);
  expect(a).toMatchObject({ partial: true, health: { stage: null } });
  expect((a as ActivityFound).calendar.at(-1)?.complete).toBe(false);
  budget = 2;
  const b = await publicActivity("ada", now + 61000, { ...opts, resume });
  expect(b).toMatchObject({
    partial: false,
    health: { stage: 0 },
    totals: { commits: 1, opened: 101 },
  });
  expect(pages).toEqual([1, 2]);
  expect(
    fetch.mock.calls.filter(([url]) => url.includes("search/commits")),
  ).toHaveLength(1);
});

it("retries a drifting search total without mixing pages", async () => {
  const rows = Array.from({ length: 100 }, (_, n) => issue(n + 1, today));
  let attempts = 0;
  github({
    issues: (n) =>
      n === 1
        ? search(rows, 101)
        : ++attempts === 1
          ? search([issue(102, today)], 102)
          : search([issue(101, today)], 101),
  });
  expect((await found()).coverage[1]).toMatchObject({
    read: 101,
    complete: true,
  });
  expect(attempts).toBe(2);
});

it.each([true, false])(
  "requires catch-up after a capped restart (recovered: %s)",
  async (recovered) => {
    vi.stubEnv("GITHUB_PUBLIC_READ_TOKEN", "test-only");
    const rows = Array.from({ length: 600 }, (_, i) =>
      issue(i + 1, now - (i + 1) * 1000),
    );
    let catchups = 0;
    github({
      issues: (page, url) => {
        const q = url.searchParams.get("q")!;
        if (q.includes("is:pr ")) return search([]);
        if (q.includes("updated:>")) {
          catchups++;
          return search(
            recovered ? [{ ...rows[599], updated_at: iso(now + 1000) }] : [],
          );
        }
        const older = q.endsWith(iso(now - 100000).replace(".000", ""));
        const window = older
          ? rows.slice(99, 599)
          : rows.slice(0, page === 1 ? 600 : 599);
        return search(
          window.slice((page - 1) * 100, page * 100),
          window.length,
        );
      },
    });
    const opts = {
      preview: async () => {},
      reserveSearch: async () => null,
      onCap: vi.fn(),
    };
    let resume: Checkpoint | undefined;
    const initial = await publicActivity("ada", now, {
      ...opts,
      save: (state) => {
        resume = structuredClone(state);
      },
    });
    expect(initial).toMatchObject({ partial: true });
    expect(opts.onCap).toHaveBeenCalledOnce();
    expect(resume?.issues.originalTotal).toBe(600);
    expect(catchups).toBe(0);
    const result = await publicActivity("ada", now + 601000, {
      ...opts,
      resume,
    });
    expect(catchups).toBe(1);
    expect(result).toMatchObject({
      partial: !recovered,
      coverage: [
        { complete: true },
        { complete: recovered, total: 600, read: recovered ? 600 : 599 },
      ],
    });
  },
);

it.each([4, 5, 6])(
  "recovers moved issues with a first budget of %i",
  async (budget) => {
    const rows = Array.from({ length: 102 }, (_, i) =>
      issue(i + 1, now - (i + 1) * 1000),
    );
    const moved = { ...rows[101], updated_at: iso(now + 1000) };
    github({
      issues: (page, url) => {
        const q = url.searchParams.get("q")!;
        if (q.includes("updated:>"))
          return search([moved, issue(103, now + 1000)]);
        if (q.endsWith(iso(now - 100000).replace(".000", "")))
          return search(rows.slice(99, 101));
        return page === 1
          ? search(rows.slice(0, 100), 102)
          : search([rows[100]], 101);
      },
    });
    let resume: Checkpoint | undefined;
    const initial = await publicActivity("ada", now, {
      preview: async () => {},
      reserveSearch: async () => (budget-- > 0 ? null : now + 60000),
      save: (state) => {
        resume = structuredClone(state);
      },
    });
    if ("partial" in initial && initial.partial)
      expect(resume?.issues.originalTotal).toBe(102);
    const result = resume
      ? await publicActivity("ada", now + 61000, {
          resume,
          preview: async () => {},
          reserveSearch: async () => null,
        })
      : initial;
    expect(result).toMatchObject({ partial: false, totals: { opened: 102 } });
  },
);

it.each([true, false])(
  "counts an eligible SHA regardless of fork order: %s",
  async (forkFirst) => {
    const own = commit(iso(today));
    const fork = {
      ...own,
      repository: { full_name: "Other/fork", private: false },
    };
    github({ commits: () => search(forkFirst ? [fork, own] : [own, fork]) });
    expect(await found()).toMatchObject({
      status: "active",
      totals: { commits: 1 },
    });
  },
);

it("does not certify repeated issues", async () => {
  const rows = Array.from({ length: 100 }, (_, n) => issue(n + 1, today));
  github({
    issues: (n) => search(n === 1 ? rows : [rows[99]], 101),
  });
  expect((await found()).coverage[1]).toMatchObject({
    read: 100,
    complete: false,
    error: "incomplete_search",
  });
});

it("keeps 1,000 commits tied at the same second without claiming full coverage", async () => {
  github({
    commits: () =>
      search(
        Array.from({ length: 100 }, () => commit(iso(today))),
        1001,
      ),
  });
  let resume: Checkpoint | undefined;
  const options = { preview: async () => {}, reserveSearch: async () => null };
  await publicActivity("ada", now, {
    ...options,
    save: (state) => {
      resume = state;
    },
  });
  const result = await publicActivity("ada", now + 61000, {
    resume,
    preview: async () => {},
    reserveSearch: async () => null,
  });
  expect(result).toMatchObject({
    partial: true,
    totals: { commits: 1000, opened: 0 },
    coverage: [
      { complete: false, error: "incomplete_search" },
      { complete: true },
    ],
  });
});
