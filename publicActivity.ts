import { z } from "zod";
import { day, health as islandHealth } from "./health.ts";

/** UTC calendar day, oldest first. Counts are lower bounds when `complete` is false. */
export type ActivityDay = {
  date: string; // YYYY-MM-DD (UTC)
  commits: number; // public default-branch commits by committer date, in their repos or repos they opened issues/PRs in
  opened: number; // public issues and pull requests opened
  merged: number; // the player's public pull requests merged
  total: number;
  complete: boolean;
};

export type Ship = {
  kind: "pull";
  repo: string; // owner/name
  number: number;
  title: string;
  url: string; // https://github.com/owner/name/pull/123
  mergedAt: number; // epoch ms
  external: boolean; // repo owned by someone else
  lines: number | null; // additions + deletions; null when not sized
  files: number | null;
  points: 1 | 2 | 3 | null; // null when not sized
  basis: string; // e.g. "412 lines changed in 9 files: 2 points"
};

export type Achievement = {
  id:
    | "first-ship"
    | "ship-10"
    | "streak-7"
    | "streak-30"
    | "active-45"
    | "repos-5"
    | "big-ship"
    | "open-source";
  title: string;
  earned: boolean;
  progress: number;
  target: number;
  rule: string;
};

export type Coverage = {
  source: "commits" | "issues";
  complete: boolean; // every matching public item in the window was read
  total: number | null; // GitHub's count for the 90-day query; null if it failed
  read: number;
  completeFrom: number | null; // start of a UTC day; calendar days from here on are complete. null = unknown
  error: null | "rate_limited" | "github_error" | "incomplete_search";
};

export type ActivityFound = {
  /** inactive: no public activity in the days read; `partial` says if some went unread. */
  status: "active" | "inactive";
  partial: boolean; // some coverage is incomplete
  checkedAt: number;
  user: { id: number; login: string; avatarUrl: string; url: string };
  window: { from: number; to: number; days: 90 };
  calendar: ActivityDay[]; // 90 entries
  landmarks: {
    repo: string;
    firstDay: number;
    commits: number;
    opened: number;
    merged: number;
  }[];
  totals: {
    activeDays: number;
    commits: number; // distinct commits counted; a lower bound when commit coverage is incomplete
    opened: number;
    merged: number;
    repos: number; // distinct public repos with activity read
  };
  /** UTC days. Today without activity yet does not break `current`. exact=false: streaks may be longer. */
  streak: {
    current: number;
    longest: number;
    lastActiveAt: number | null;
    exact: boolean;
  };
  /**
   * health.ts with a one-day cadence: activity on a UTC day keeps the island alive through the next UTC day.
   * stage null (all null): unread evidence could change it (island unknown).
   * stage 0 with deadline null: alive for certain, but unread activity could push the deadline later.
   * stage 3 with missed and deadline null: dead for certain, no activity in the days read.
   */
  health: {
    stage: 0 | 1 | 2 | 3 | null;
    missed: number | null;
    deadline: number | null;
  };
  achievements: Achievement[];
  ships: Ship[]; // newest first, at most 30
  scope: { points: number; sized: number; unsized: number; rule: string };
  coverage: Coverage[];
  notes: string[]; // plain-language caveats to show as-is
};

export type ActivityMissing = {
  status: "missing";
  login: string;
  checkedAt: number;
  reason: "invalid_login" | "not_found" | "not_a_person";
};

export type ActivityUnavailable = {
  status: "unavailable";
  login: string;
  checkedAt: number;
  reason: "rate_limited" | "github_error";
  retryAt: number | null;
};

export type Activity = ActivityFound | ActivityMissing | ActivityUnavailable;

const WINDOW_DAYS = 90;
const PAGE_SIZE = 100;
const SHIPS = 30;
const SIZED = 6; // newest ships get a size lookup
const SIZE_CONCURRENCY = 3;
const REQUEST_MS = 6000;
const BUDGET_MS = 12000; // whole call, wall clock
export const LOGIN = /^[a-z\d][a-z\d-]{0,38}$/i;
const SCOPE_RULE = `1 point under 50 changed lines, 2 under 500, 3 at 500 or more. Only the ${SIZED} newest ships are sized.`;

const dayStart = (t: number) => Math.floor(t / day) * day;
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);
const shortDay = (t: number) =>
  new Date(t).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

type Failure = "rate_limited" | "github_error";
type Reply =
  | { ok: true; data: unknown }
  | { ok: false; error: Failure | "not_found"; retryAt: number | null };
type Get = (path: string, resource: "core" | "search") => Promise<Reply>;

// Leave Core quota for proof verification, including on authenticated deployments.
let reservedUntil = 0;
let coreReads = 0;
type Lookup = {
  onCap?: () => void;
  protectCore?: (until: number) => Promise<void>;
  resume?: Checkpoint;
  save?: (checkpoint: Checkpoint) => void;
  reserveSearch: (user: number) => Promise<number | null>;
  preview: (activity: ActivityFound) => Promise<void>;
};
function reader(lookup?: Lookup): Get & { retryAt: () => number | null } {
  const deadline = Date.now() + (lookup ? 45000 : BUDGET_MS);
  let userId: number;
  let searches = 0;
  const limited = new Map<string, number | null>();
  const get = async (
    path: string,
    resource: "core" | "search",
  ): Promise<Reply> => {
    if (limited.has(resource))
      return {
        ok: false,
        error: "rate_limited",
        retryAt: limited.get(resource)!,
      };
    if (lookup && resource === "search") {
      if (searches === 10) lookup.onCap?.();
      const retryAt =
        ++searches > 10
          ? Date.now() + 600000
          : await lookup.reserveSearch(userId);
      if (retryAt) {
        limited.set(resource, retryAt);
        return { ok: false, error: "rate_limited", retryAt };
      }
    }
    const left = deadline - Date.now();
    if (left < 500) return { ok: false, error: "github_error", retryAt: null };
    const token = process.env.GITHUB_PUBLIC_READ_TOKEN;
    const shared = resource === "core";
    if (
      shared &&
      (reservedUntil > Date.now() || coreReads >= (token ? 30 : 6))
    ) {
      const retryAt = Math.max(reservedUntil, Date.now() + 5000);
      limited.set(resource, retryAt);
      return { ok: false, error: "rate_limited", retryAt };
    }
    if (shared) coreReads++;
    let response: Response;
    try {
      response = await fetch(`https://api.github.com/${path}`, {
        redirect: "error",
        headers: {
          "User-Agent": "Ship-or-Die",
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal: AbortSignal.timeout(Math.min(REQUEST_MS, left)),
      });
      if (
        shared &&
        response.headers.has("x-ratelimit-remaining") &&
        Number(response.headers.get("x-ratelimit-remaining")) <=
          (token ? 1000 : 15) + coreReads - 1
      ) {
        reservedUntil =
          Number(response.headers.get("x-ratelimit-reset")) * 1000 ||
          Date.now() + 60000;
        await lookup?.protectCore?.(reservedUntil);
      }
      if (response.ok) {
        const data = await response.json();
        if (path.startsWith("users/")) userId = data.id;
        return { ok: true, data };
      }
    } catch {
      return { ok: false, error: "github_error", retryAt: null };
    } finally {
      if (shared) coreReads--;
    }
    if ([404, 410, 451].includes(response.status))
      return { ok: false, error: "not_found", retryAt: null };
    const headers = response.headers;
    if (resource === "search" && process.env.VERCEL)
      console.warn(
        "GitHub profile search failed",
        path.split("?")[0],
        response.status,
        headers.get("x-ratelimit-limit"),
      );
    const after = Number(headers.get("retry-after"));
    const reset = Number(headers.get("x-ratelimit-reset"));
    const body = await response.text().catch(() => "");
    if (
      response.status === 429 ||
      (response.status === 403 &&
        (headers.get("x-ratelimit-remaining") === "0" ||
          after > 0 ||
          /rate limit/i.test(body)))
    ) {
      const retryAt =
        after > 0 ? Date.now() + after * 1000 : reset > 0 ? reset * 1000 : null;
      limited.set(resource, retryAt);
      return { ok: false, error: "rate_limited", retryAt };
    }
    return { ok: false, error: "github_error", retryAt: null };
  };
  return Object.assign(get, {
    retryAt: () => {
      const times = [...limited.values()].filter(
        (t): t is number => t !== null,
      );
      return times.length ? Math.max(...times) : null;
    },
  });
}

const userSchema = z.object({
  id: z.number().int().positive(),
  login: z.string().min(1),
  type: z.string(),
  avatar_url: z.string(),
  html_url: z.string(),
});
const commitItem = z.object({
  sha: z.string(),
  author: z.object({ id: z.number() }).nullish(),
  commit: z.object({ committer: z.object({ date: z.string() }).nullish() }),
  repository: z.object({ full_name: z.string(), private: z.boolean() }),
});
const issueItem = z.object({
  number: z.number().int().positive(),
  title: z.string(),
  user: z.object({ id: z.number() }).nullish(),
  created_at: z.string(),
  updated_at: z.string(),
  repository_url: z.string(),
  pull_request: z.object({ merged_at: z.string().nullish() }).nullish(),
});
const pullSchema = z.object({
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
  changed_files: z.number().int().nonnegative(),
  merged_at: z.string().nullable(),
  base: z.object({ repo: z.object({ private: z.boolean() }) }),
});

type Cursor<T> = {
  items: T[];
  originalTotal?: number;
  total: number | null;
  upper: number;
  offset: number;
  page: number;
};
export type Checkpoint = {
  user: number;
  at: number;
  commits: Cursor<z.infer<typeof commitItem>>;
  issues: Cursor<z.infer<typeof issueItem>>;
  pulls?: Cursor<z.infer<typeof issueItem>>;
};
type Read<T> = { items: T[]; coverage: Coverage; cursor: Cursor<T> };

const stamp = (t: number) => new Date(t).toISOString().replace(/\.\d{3}/, "");

// Yield the first page before continuing, so a busy profile needn't wait for 90 days of history.
async function* readSearch<T>(
  get: Get,
  source: Coverage["source"],
  query: string,
  sort: string,
  item: z.ZodType<T>,
  time: (item: T) => number,
  from: number,
  to: number,
  expand: boolean,
  identity: (row: T) => string,
  resume?: Cursor<T>,
): AsyncGenerator<Read<T>, Read<T>> {
  const page = z.object({
    total_count: z.number().int().nonnegative(),
    incomplete_results: z.boolean(),
    items: z.array(item),
  });
  const items: T[] = resume?.items ?? [];
  let total: number | null = resume?.total ?? null;
  const ids = new Set(items.map(identity));
  let error: Coverage["error"] = null;
  let oldest = items.reduce((t, item) => Math.min(t, time(item)), Infinity);
  let upper = resume?.upper ?? Math.floor(to / 1000) * 1000;
  let offset = resume?.offset ?? 0;
  let n = resume?.page ?? 1;
  let retried = false;
  let originalTotal = resume?.originalTotal;
  function olderWindow() {
    const boundary = Math.floor(oldest / 1000) * 1000;
    if (
      !(boundary >= from && boundary < upper) ||
      !items[offset] ||
      time(items[offset]) < boundary + 1000
    )
      return false;
    while (
      items.length &&
      time(items[items.length - 1]) >= boundary &&
      time(items[items.length - 1]) < boundary + 1000
    )
      ids.delete(identity(items.pop()!));
    offset = items.length;
    upper = boundary;
    n = 0;
    return true;
  }
  function result(): Read<T> {
    const complete = error === null && total !== null && items.length === total;
    return {
      items,
      cursor: { items, total, upper, offset, page: n, originalTotal },
      coverage: {
        source,
        complete,
        total: originalTotal ?? total,
        read: items.length,
        error,
        completeFrom: complete
          ? from
          : Number.isFinite(oldest)
            ? Math.max(from, dayStart(oldest) + day)
            : null,
      },
    };
  }
  for (; items.length !== total && (expand || n <= 2); n++) {
    const range = `${stamp(from)}..${stamp(upper)}`;
    const reply = await get(
      `search/${source}?q=${encodeURIComponent(query + range)}&sort=${sort}&order=desc&per_page=${PAGE_SIZE}&page=${n}`,
      "search",
    );
    const parsed = reply.ok ? page.safeParse(reply.data) : null;
    if (!parsed?.success) {
      error =
        !reply.ok && reply.error === "rate_limited"
          ? "rate_limited"
          : "github_error";
      break;
    }
    // GitHub search times out on busy accounts now and then; the same page often completes on a second try.
    const drift = total !== null && parsed.data.total_count + offset !== total;
    if ((parsed.data.incomplete_results || drift) && !retried) {
      retried = true;
      n--;
      continue;
    }
    total ??= parsed.data.total_count + offset;
    if (drift) {
      if (
        expand &&
        source === "issues" &&
        !parsed.data.incomplete_results &&
        originalTotal === undefined &&
        parsed.data.total_count + offset < total &&
        olderWindow()
      ) {
        originalTotal = total;
        total = null;
        continue;
      }
      error = "incomplete_search";
      break;
    }
    const before = items.length;
    for (const row of parsed.data.items) {
      const key = identity(row);
      if (ids.has(key)) continue;
      ids.add(key);
      items.push(row);
    }
    if (
      parsed.data.incomplete_results ||
      items.length - before !== parsed.data.items.length
    ) {
      error = "incomplete_search";
      break;
    }
    for (const found of parsed.data.items)
      oldest = Math.min(oldest, time(found));
    if (items.length >= total || parsed.data.items.length < PAGE_SIZE) break;
    if (n === 1 && offset === 0 && expand) yield result();
    // GitHub exposes only the first 1,000 hits per query. Re-read the boundary
    // second in the older window so a tie across pages never drops events.
    if (n === 10 && !olderWindow()) {
      error = "incomplete_search";
      break;
    }
  }
  // An issue edited during pagination can leave the fixed time window entirely.
  if (originalTotal !== undefined) {
    if (error) return result();
    if (!error && items.length === total) {
      const moved = await get(
        `search/issues?q=${encodeURIComponent(query + ">" + stamp(to))}&sort=updated&order=desc&per_page=100&page=1`,
        "search",
      );
      if (!moved.ok) {
        error =
          moved.error === "rate_limited" ? "rate_limited" : "github_error";
        return result();
      }
      const extra = page.safeParse(moved.data);
      if (
        extra.success &&
        !extra.data.incomplete_results &&
        extra.data.items.length === extra.data.total_count
      ) {
        for (const row of extra.data.items) {
          if (
            ids.has(identity(row)) ||
            Date.parse((row as { created_at: string }).created_at) > to
          )
            continue;
          ids.add(identity(row));
          items.push(row);
        }
        if (items.length === originalTotal) {
          total = originalTotal;
          originalTotal = undefined;
          return result();
        }
      }
    }
    total = originalTotal;
    error = "incomplete_search";
  }
  return result();
}

async function pool<T, R>(
  items: T[],
  limit: number,
  run: (item: T) => Promise<R>,
) {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await run(items[i]);
      }
    }),
  );
  return results;
}

const points = (lines: number): 1 | 2 | 3 =>
  lines < 50 ? 1 : lines < 500 ? 2 : 3;

/**
 * The last 90 UTC days of a GitHub user's public activity: default-branch commits, issues and PRs opened, and PRs merged.
 * Never uses a user's token, so signed-in players see the same public evidence as everyone else. Never throws for GitHub states.
 */
export async function publicActivity(
  login: string,
  now = Date.now(),
  lookup?: Lookup,
): Promise<Activity> {
  const asked = String(login ?? "").trim();
  if (!LOGIN.test(asked) || /\[bot\]$/i.test(asked))
    return {
      status: "missing",
      login: asked,
      checkedAt: now,
      reason: "invalid_login",
    };
  const get = reader(lookup);
  const unavailable = (
    reason: Failure,
    retryAt: number | null,
  ): ActivityUnavailable => ({
    status: "unavailable",
    login: asked,
    checkedAt: now,
    reason,
    retryAt,
  });

  const found = await get(`users/${asked}`, "core");
  if (!found.ok)
    return found.error === "not_found"
      ? { status: "missing", login: asked, checkedAt: now, reason: "not_found" }
      : unavailable(found.error, found.retryAt);
  const parsedUser = userSchema.safeParse(found.data);
  if (!parsedUser.success) return unavailable("github_error", null);
  const profile = parsedUser.data;
  if (profile.type !== "User")
    return {
      status: "missing",
      login: profile.login,
      checkedAt: now,
      reason: "not_a_person",
    };
  const user = {
    id: profile.id,
    login: profile.login,
    avatarUrl: profile.avatar_url,
    url: `https://github.com/${profile.login}`,
  };

  const prior = lookup?.resume;
  const resume =
    prior &&
    prior.user === user.id &&
    dayStart(prior.at) === dayStart(now) &&
    now - prior.at < 60 * 60000
      ? prior
      : undefined;
  if (resume) now = resume.at;
  const today = dayStart(now);
  const from = today - (WINDOW_DAYS - 1) * day;
  // The upper bound matters: forged commits dated decades ahead would otherwise fill the newest pages.
  const committed = (c: z.infer<typeof commitItem>) =>
    Date.parse(c.commit.committer?.date ?? "");
  const commitPages = readSearch(
    get,
    "commits",
    `author:${user.login} is:public committer-date:`,
    "committer-date",
    commitItem,
    committed,
    from,
    now,
    !!lookup,
    (c) => `${c.repository.full_name.toLowerCase()}:${c.sha}`,
    resume?.commits,
  );
  // Sorting by update reaches every issue opened and PR merged since the oldest update read.
  // Fine-grained credentials can require an explicit issue type on GitHub Search.
  const split = !!process.env.GITHUB_PUBLIC_READ_TOKEN;
  const issuePages = (kind: string, cursor?: Checkpoint["issues"]) =>
    readSearch(
      get,
      "issues",
      `author:${user.login} is:public ${kind}updated:`,
      "updated",
      issueItem,
      (i) => Date.parse(i.updated_at),
      from,
      now,
      !!lookup,
      (i) => `${i.repository_url.toLowerCase()}#${i.number}`,
      cursor,
    );
  const tickets = issuePages(
    split ? "is:issue " : "",
    split === !!resume?.pulls ? resume?.issues : undefined,
  );
  const pulls = split ? issuePages("is:pr ", resume?.pulls) : undefined;
  const [firstCommits, firstIssues, firstPulls] = await Promise.all([
    commitPages.next(),
    tickets.next(),
    pulls?.next(),
  ]);
  if (
    lookup &&
    (!firstCommits.done ||
      !firstIssues.done ||
      (firstPulls && !firstPulls.done))
  ) {
    const preview = await summarize(
      firstCommits.value,
      firstIssues.value,
      firstPulls?.value,
      true,
    );
    if (preview.status === "active" || preview.status === "inactive")
      await lookup.preview(preview);
  }
  const [allCommits, allIssues, allPulls] = await Promise.all([
    firstCommits.done ? firstCommits : commitPages.next(),
    firstIssues.done ? firstIssues : tickets.next(),
    firstPulls?.done ? firstPulls : pulls?.next(),
  ]);
  const reads = [allCommits.value.coverage, allIssues.value.coverage];
  if (allPulls) reads.push(allPulls.value.coverage);
  if (
    lookup?.save &&
    reads.some((c) => !c.complete) &&
    reads.every(
      (c) =>
        c.complete || c.error === "rate_limited" || c.error === "github_error",
    ) &&
    !allCommits.value.items.some((c) => c.repository.private)
  ) {
    lookup.save({
      user: user.id,
      at: now,
      commits: allCommits.value.cursor,
      issues: allIssues.value.cursor,
      pulls: allPulls?.value.cursor,
    });
  }
  return summarize(allCommits.value, allIssues.value, allPulls?.value, false);
  async function summarize(
    commits: Read<z.infer<typeof commitItem>>,
    tickets: Read<z.infer<typeof issueItem>>,
    prs: Read<z.infer<typeof issueItem>> | undefined,
    preview: boolean,
  ): Promise<Activity> {
    const a = tickets.coverage,
      b = prs?.coverage;
    const issues =
      b && prs
        ? {
            items: [...tickets.items, ...prs.items],
            coverage: {
              source: "issues" as const,
              complete: a.complete && b.complete,
              read: a.read + b.read,
              total:
                a.total === null || b.total === null ? null : a.total + b.total,
              completeFrom:
                a.completeFrom === null || b.completeFrom === null
                  ? null
                  : Math.max(a.completeFrom, b.completeFrom),
              error: a.error ?? b.error,
            },
          }
        : tickets;
    const sources = [commits, issues];

    const counts = Array.from({ length: WINDOW_DAYS }, () => ({
      commits: 0,
      opened: 0,
      merged: 0,
    }));
    const inWindow = (t: number) => Number.isFinite(t) && t >= from && t <= now;
    const repos = new Map<string, ActivityFound["landmarks"][number]>();
    const bump = (
      t: number,
      field: "commits" | "opened" | "merged",
      repo: string,
    ) => {
      const index = (dayStart(t) - from) / day;
      counts[index][field]++;
      const key = repo.toLowerCase();
      const entry = repos.get(key) ?? {
        repo,
        firstDay: index,
        commits: 0,
        opened: 0,
        merged: 0,
      };
      entry.firstDay = Math.min(entry.firstDay, index);
      entry[field]++;
      repos.set(key, entry);
    };
    let lastActiveAt: number | null = null;
    const seen = (t: number) => (lastActiveAt = Math.max(lastActiveAt ?? t, t));

    const ships: Ship[] = [];
    const pulls = new Set<string>();
    const worked = new Set<string>();
    let opened = 0;
    for (const issue of issues.items) {
      const repo =
        /^https:\/\/api\.github\.com\/repos\/([a-z\d-]{1,39}\/[\w.-]{1,100})$/i.exec(
          issue.repository_url,
        )?.[1];
      if (!repo || issue.user?.id !== user.id) continue;
      worked.add(repo.toLowerCase());
      const key = `${repo.toLowerCase()}#${issue.number}`;
      if (pulls.has(key)) continue;
      pulls.add(key);
      const created = Date.parse(issue.created_at);
      if (inWindow(created)) {
        bump(created, "opened", repo);
        seen(created);
        opened++;
      }
      const mergedAt = Date.parse(issue.pull_request?.merged_at ?? "");
      if (!inWindow(mergedAt)) continue;
      bump(mergedAt, "merged", repo);
      seen(mergedAt);
      ships.push({
        kind: "pull",
        repo,
        number: issue.number,
        title: issue.title,
        url: `https://github.com/${repo}/pull/${issue.number}`,
        mergedAt,
        external: repo.split("/")[0].toLowerCase() !== user.login.toLowerCase(),
        lines: null,
        files: null,
        points: null,
        basis: preview
          ? "Checking impact…"
          : `Not sized: only the ${SIZED} newest ships are sized.`,
      });
    }
    // Anyone can put a person's email on a commit, so commits count only in their own repositories
    // and ones where GitHub shows them opening an issue or pull request.
    const shas = new Set<string>();
    const rejected = new Map<string, number>();
    for (const c of commits.items) {
      const t = committed(c);
      const repo = c.repository.full_name.toLowerCase();
      if (
        c.repository.private ||
        c.author?.id !== user.id ||
        shas.has(c.sha) ||
        !inWindow(t)
      )
        continue;
      if (
        repo.split("/")[0] !== user.login.toLowerCase() &&
        !worked.has(repo)
      ) {
        rejected.set(c.sha, dayStart(t));
        continue;
      }
      rejected.delete(c.sha);
      shas.add(c.sha);
      bump(t, "commits", c.repository.full_name);
      seen(t);
    }

    const ignored = rejected.size;
    const unresolved = new Set(
      issues.coverage.complete ? [] : rejected.values(),
    );
    ships.sort((a, b) => b.mergedAt - a.mergedAt);
    const merged = ships.length;
    const external = ships.some((s) => s.external);
    ships.splice(SHIPS);

    let sizeLimited = false;
    await pool(
      ships.slice(0, preview ? 0 : SIZED),
      SIZE_CONCURRENCY,
      async (ship) => {
        const reply = await get(
          `repos/${ship.repo}/pulls/${ship.number}`,
          "core",
        );
        const pull = reply.ok ? pullSchema.safeParse(reply.data) : null;
        if (
          !pull?.success ||
          pull.data.base.repo.private ||
          !pull.data.merged_at
        ) {
          if (!reply.ok && reply.error === "rate_limited") sizeLimited = true;
          ship.basis =
            !reply.ok && reply.error === "rate_limited"
              ? "Not sized: GitHub's request limit was reached."
              : "Not sized: GitHub did not return its size.";
          return;
        }
        ship.lines = pull.data.additions + pull.data.deletions;
        ship.files = pull.data.changed_files;
        ship.points = points(ship.lines);
        const plural = (n: number, word: string) =>
          `${n} ${word}${n === 1 ? "" : "s"}`;
        ship.basis = `${plural(ship.lines, "line")} changed in ${plural(ship.files, "file")}: ${plural(ship.points, "point")}`;
      },
    );

    // A day is complete when every source covered it.
    const completeFrom = sources.every((s) => s.coverage.completeFrom !== null)
      ? Math.max(...sources.map((s) => s.coverage.completeFrom!))
      : null;
    const knownSince =
      completeFrom === null
        ? null
        : Math.max(completeFrom, ...Array.from(unresolved, (t) => t + day));
    const calendar: ActivityDay[] = counts.map((c, i) => {
      const start = from + i * day;
      return {
        date: isoDay(start),
        ...c,
        total: c.commits + c.opened + c.merged,
        complete:
          completeFrom !== null &&
          start >= completeFrom &&
          !unresolved.has(start),
      };
    });
    const partial = sources.some((s) => !s.coverage.complete);
    const activeDays = calendar.filter((d) => d.total > 0).length;

    // Nothing found and no day fully read: there is nothing honest to show.
    if (activeDays === 0 && completeFrom === null) {
      const failed = sources
        .map((s) => s.coverage.error)
        .filter((e) => e !== null);
      if (failed.length)
        return unavailable(
          failed.includes("rate_limited") ? "rate_limited" : "github_error",
          get.retryAt(),
        );
    }

    // Streaks: an empty today is still in progress, so the current streak may end yesterday.
    let exact = true;
    let i = WINDOW_DAYS - 1;
    if (calendar[i].total === 0) {
      if (!calendar[i].complete) exact = false;
      i--;
    }
    let current = 0;
    while (i >= 0 && calendar[i].total > 0) {
      current++;
      i--;
    }
    if (i < 0 || !calendar[i].complete) exact = false;
    let longest = 0;
    let run = 0;
    calendar.forEach((d, n) => {
      run = d.total > 0 ? run + 1 : 0;
      if (run > longest) longest = run;
      if (run > 0 && run === n + 1) exact = false; // may continue before the window
      if (!d.complete) exact = false;
    });

    // Island health. Unread items can only add activity, so the read activity gives the worst case.
    let health: ActivityFound["health"] = {
      stage: null,
      missed: null,
      deadline: null,
    };
    const lastDay = lastActiveAt === null ? null : dayStart(lastActiveAt);
    const read = lastDay === null ? null : islandHealth(lastDay + day, 1, now);
    if (
      read &&
      (lastDay === today ||
        (knownSince !== null && lastDay! + day >= knownSince))
    )
      // Nothing newer could exist, or every later day was read.
      health = {
        stage: read.stage as 0 | 1 | 2 | 3,
        missed: read.missed,
        deadline: read.deadline,
      };
    else if (read?.stage === 0)
      // Alive either way, but unread activity today could push the deadline later.
      health = { stage: 0, missed: 0, deadline: null };
    else if (
      knownSince !== null &&
      islandHealth(knownSince, 1, now).stage === 3
    )
      // Even activity on the newest unread day would leave it dead.
      health = { stage: 3, missed: null, deadline: null };

    const sized = ships.filter((s) => s.points !== null);
    const reached = (value: number, target: number) => ({
      earned: value >= target,
      progress: Math.min(value, target),
      target,
    });
    const achievements: Achievement[] = [
      {
        id: "first-ship",
        title: "First ship",
        rule: "Merge a public pull request.",
        ...reached(merged, 1),
      },
      {
        id: "ship-10",
        title: "Ten ships",
        rule: "Merge 10 public pull requests.",
        ...reached(merged, 10),
      },
      {
        id: "streak-7",
        title: "Week streak",
        rule: "Be active 7 UTC days in a row.",
        ...reached(longest, 7),
      },
      {
        id: "streak-30",
        title: "Month streak",
        rule: "Be active 30 UTC days in a row.",
        ...reached(longest, 30),
      },
      {
        id: "active-45",
        title: "Half the season",
        rule: "Be active on 45 of the 90 days.",
        ...reached(activeDays, 45),
      },
      {
        id: "repos-5",
        title: "Archipelago",
        rule: "Be active in 5 public repositories.",
        ...reached(repos.size, 5),
      },
      {
        id: "big-ship",
        title: "Big ship",
        rule: "Merge a pull request with 500 or more changed lines.",
        ...reached(sized.some((s) => s.points === 3) ? 1 : 0, 1),
      },
      {
        id: "open-source",
        title: "Open source",
        rule: "Merge a pull request into someone else's repository.",
        ...reached(external ? 1 : 0, 1),
      },
    ];

    const notes = [
      "Counts only public activity: commits on default branches, issues and pull requests opened, and pull requests merged. Days use UTC.",
    ];
    const label = { commits: "commits", issues: "issues and pull requests" };
    for (const { coverage: c } of sources) {
      if (c.error === "rate_limited")
        notes.push(
          `GitHub's request limit stopped the ${label[c.source]} read. Try again later.`,
        );
      else if (c.error === "github_error")
        notes.push(`GitHub did not return all ${label[c.source]}.`);
      else if (c.error === "incomplete_search")
        notes.push(`GitHub search returned incomplete ${label[c.source]}.`);
      if (!c.complete && c.completeFrom !== null && c.completeFrom > from)
        notes.push(
          `Read the newest ${c.read} ${label[c.source]}. Days before ${shortDay(c.completeFrom)} may be missing some.`,
        );
    }
    if (health.stage === null)
      notes.push(
        "Island health is unknown until GitHub returns the newest activity.",
      );
    if (!exact && completeFrom !== null)
      notes.push("Streaks may be longer than shown.");
    if (ignored)
      notes.push(
        `Skipped ${ignored} commit${ignored === 1 ? "" : "s"} in other people's repositories where ${user.login} has no issues or pull requests. Anyone can put a name on a commit.`,
      );
    if (sizeLimited)
      notes.push(
        "Some ships are not sized because GitHub's request limit was reached.",
      );

    return {
      status: activeDays > 0 ? "active" : "inactive",
      partial,
      checkedAt: now,
      user,
      window: { from, to: now, days: WINDOW_DAYS },
      calendar,
      landmarks: [...repos.values()]
        .sort(
          (a, b) =>
            b.merged - a.merged ||
            b.commits - a.commits ||
            b.opened - a.opened ||
            a.repo.localeCompare(b.repo),
        )
        .slice(0, 8),
      totals: {
        activeDays,
        // GitHub's commit total also counts copies in forks and mirrors.
        commits: shas.size,
        opened,
        merged,
        repos: repos.size,
      },
      streak: { current, longest, lastActiveAt, exact },
      health,
      achievements,
      ships,
      scope: {
        points: sized.reduce((sum, s) => sum + s.points!, 0),
        sized: sized.length,
        unsized: merged - sized.length,
        rule: SCOPE_RULE,
      },
      coverage: sources.map((s) => s.coverage),
      notes,
    };
  }
}
