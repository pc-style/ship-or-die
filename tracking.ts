import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from "node:crypto";
import { ConvexError } from "convex/values";
import type { ConvexHttpClient } from "convex/browser";
import type { FunctionReturnType } from "convex/server";
import { z } from "zod";
import { api } from "./convex/_generated/api.js";
import { commitLimit, period } from "./standings.ts";
import { fakeCommit, fakeMerge } from "./releaseJudge.ts";

export const configured = () =>
  Boolean(
    process.env.GITHUB_CLIENT_ID &&
    process.env.GITHUB_CLIENT_SECRET &&
    process.env.APP_ORIGIN,
  );
const callback = () =>
  new URL("/api/runs/github/callback", process.env.APP_ORIGIN).href;
export const fingerprint = (key: string, id: number) =>
  createHmac("sha256", key).update(`pull:${id}`).digest("hex");
const token = z.object({
  access_token: z.string().startsWith("ghu_"),
  refresh_token: z.string().optional(),
  expires_in: z.number().optional(),
});
type Grant = { access: string; refresh?: string; expires?: number };
type Job = FunctionReturnType<typeof api.runs.tracking>[number];

async function github(endpoint: string, body?: object, access?: string) {
  const response = await fetch(endpoint, {
    method: body ? "POST" : "GET",
    headers: {
      "User-Agent": "Ship-or-Die",
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(access ? { Authorization: `Bearer ${access}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("GitHub request failed");
  return response.json();
}
async function exchange(fields: Record<string, string>): Promise<Grant> {
  const data = token.parse(
    await github("https://github.com/login/oauth/access_token", {
      client_id: process.env.GITHUB_CLIENT_ID,
      client_secret: process.env.GITHUB_CLIENT_SECRET,
      ...fields,
    }),
  );
  return {
    access: data.access_token,
    refresh: data.refresh_token,
    expires: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined,
  };
}
function key(secret: string) {
  return createHmac("sha256", secret).update("github-grants-v1").digest();
}
function seal(secret: string, user: number, grant: Grant) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(secret), iv);
  cipher.setAAD(Buffer.from(String(user)));
  const data = Buffer.concat([
    cipher.update(JSON.stringify(grant)),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url");
}
function open(secret: string, job: Job): Grant {
  const buffer = Buffer.from(job.grant, "base64url");
  const cipher = createDecipheriv(
    "aes-256-gcm",
    key(secret),
    buffer.subarray(0, 12),
  );
  cipher.setAAD(Buffer.from(String(job.user)));
  cipher.setAuthTag(buffer.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([
      cipher.update(buffer.subarray(28)),
      cipher.final(),
    ]).toString(),
  );
}
export function authorization() {
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const params = new URLSearchParams({
    client_id: process.env.GITHUB_CLIENT_ID!,
    state,
    redirect_uri: callback(),
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  return {
    state,
    verifier,
    url: `https://github.com/login/oauth/authorize?${params}`,
  };
}
export async function authenticate(
  secret: string,
  code: string,
  verifier: string,
) {
  const grant = await exchange({
    code,
    code_verifier: verifier,
    redirect_uri: callback(),
  });
  const { id, login } = z
    .object({
      id: z.int().positive(),
      login: z.string().regex(/^[\w-]+$/),
      type: z.literal("User"),
    })
    .parse(
      await github("https://api.github.com/user", undefined, grant.access),
    );
  return { player: { id, login }, grant: seal(secret, id, grant) };
}

const count = z.object({ totalCount: z.int().nonnegative() });
const page = z.object({
  data: z.object({
    viewer: z.object({ databaseId: z.int() }),
    search: z.object({
      issueCount: z.number(),
      pageInfo: z.object({
        hasNextPage: z.boolean(),
        endCursor: z.string().nullable(),
      }),
      nodes: z.array(
        z
          .object({
            fullDatabaseId: z.coerce.number().int().positive(),
            merged: z.boolean(),
            mergedAt: z.string().nullable(),
            author: z
              .object({
                __typename: z.string(),
                databaseId: z.int().optional(),
                login: z.string(),
              })
              .nullable(),
            baseRefName: z.string(),
            additions: z.int().nonnegative(),
            deletions: z.int().nonnegative(),
            createdAt: z.iso.datetime().optional(),
            changedFiles: z.int().nonnegative().optional(),
            commits: count.optional(),
            reviews: count.optional(),
            mergedBy: z.object({ databaseId: z.int().optional() }).nullish(),
            number: z.int().optional(),
            repository: z.object({
              visibility: z.string(),
              defaultBranchRef: z.object({ name: z.string() }).nullable(),
              databaseId: z.int().optional(),
              nameWithOwner: z.string().optional(),
            }),
          })
          .nullable(),
      ),
    }),
  }),
});

// Separate searches so the private response never contains a name, number, title or URL.
export async function* merges(
  access: string,
  user: number,
  since: number,
  privateOnly: boolean,
  secret: string,
  publicAuthor?: string,
) {
  const query = `query($q:String!, $cursor:String){viewer{databaseId} search(type:ISSUE,query:$q,first:100,after:$cursor){issueCount pageInfo{hasNextPage endCursor} nodes{... on PullRequest{
    fullDatabaseId merged mergedAt author{__typename login ... on User{databaseId}} baseRefName additions deletions ${privateOnly ? "createdAt changedFiles commits{totalCount} reviews{totalCount} mergedBy{... on User{databaseId}}" : "number"}
    repository{visibility defaultBranchRef{name} ${privateOnly ? "" : "databaseId nameWithOwner"}}
  }}}}`;
  const q = `is:pr is:merged author:${publicAuthor ?? "@me"} is:${privateOnly ? "private" : "public"} merged:>=${new Date(since).toISOString().slice(0, 19)}Z sort:updated-desc`;
  let cursor: string | null = null;
  do {
    const raw = await github(
      "https://api.github.com/graphql",
      { query, variables: { q, cursor } },
      access,
    );
    const { viewer, search } = page.parse(raw).data;
    if (!publicAuthor && viewer.databaseId !== user)
      throw new Error("Account changed");
    for (const node of search.nodes) {
      if (
        !node?.merged ||
        !node.mergedAt ||
        node.author?.__typename !== "User" ||
        node.author.databaseId !== user ||
        /\[bot\]$/i.test(node.author.login)
      )
        continue;
      const repo = node.repository;
      const mergedAt = Date.parse(node.mergedAt);
      if (
        !Number.isFinite(mergedAt) ||
        mergedAt < since ||
        (!publicAuthor && repo.defaultBranchRef?.name !== node.baseRefName) ||
        repo.visibility !== (privateOnly ? "PRIVATE" : "PUBLIC")
      )
        continue;
      if (
        !privateOnly &&
        (!repo.databaseId || !repo.nameWithOwner || !node.number)
      )
        continue;
      const hash = fingerprint(secret, node.fullDatabaseId);
      yield {
        fingerprint: hash,
        evidence:
          privateOnly &&
          node.createdAt &&
          node.commits &&
          node.reviews &&
          node.changedFiles !== undefined
            ? {
                additions: node.additions,
                deletions: node.deletions,
                files: node.changedFiles,
                commits: node.commits.totalCount,
                reviews: node.reviews.totalCount,
                selfMerged: node.mergedBy?.databaseId === user,
                minutesOpen: Math.max(
                  0,
                  Math.floor((mergedAt - Date.parse(node.createdAt)) / 60000),
                ),
              }
            : undefined,
        proof: {
          id: privateOnly ? hash : node.fullDatabaseId,
          authorId: user,
          mergedAt,
          lines: node.additions + node.deletions,
          repoId: privateOnly ? 0 : repo.databaseId!,
          repo: privateOnly ? "" : repo.nameWithOwner!.toLowerCase(),
          number: privateOnly ? 0 : node.number!,
        },
      };
    }
    if (raw.errors?.length) throw new Error("Incomplete GitHub results");
    cursor = search.pageInfo.hasNextPage ? search.pageInfo.endCursor : null;
    if (!cursor && search.issueCount > 1000)
      throw new Error("GitHub search limit");
  } while (cursor);
}

const history = z.object({
  pageInfo: z.object({
    hasNextPage: z.boolean(),
    endCursor: z.string().nullable(),
  }),
  nodes: z.array(
    z
      .object({
        oid: z.string(),
        committedDate: z.string(),
        additions: z.int().nonnegative(),
        deletions: z.int().nonnegative(),
        changedFilesIfAvailable: z.int().nonnegative().nullable(),
        author: z
          .object({
            user: z.object({ databaseId: z.int().nullable() }).nullable(),
          })
          .nullable(),
        parents: z.object({ totalCount: z.int() }),
        associatedPullRequests: z
          .object({
            nodes: z.array(
              z
                .object({
                  author: z
                    .object({ databaseId: z.int().optional() })
                    .nullable(),
                })
                .nullable(),
            ),
          })
          .nullable(),
      })
      .nullable(),
  ),
});
const branch = z.object({
  id: z.string(),
  visibility: z.string(),
  pushedAt: z.string().nullable(),
  defaultBranchRef: z
    .object({ target: z.object({ history: history.optional() }).nullable() })
    .nullable(),
});
const repositories = z.object({
  data: z.object({
    viewer: z.object({
      databaseId: z.int(),
      repositories: z.object({
        pageInfo: history.shape.pageInfo,
        nodes: z.array(branch.nullable()),
      }),
    }),
  }),
});
const historyFields = `id visibility pushedAt defaultBranchRef{target{... on Commit{history(first:50,after:$cursor,since:$since,author:{id:$author}){pageInfo{hasNextPage endCursor} nodes{
  oid committedDate additions deletions changedFilesIfAvailable parents{totalCount} author{user{databaseId}} associatedPullRequests(first:5){nodes{author{... on User{databaseId}}}}
}}}}}`;

// Never asks GitHub for a repository name, commit message or URL.
async function* privateCommits(
  access: string,
  user: number,
  since: number,
  until: number,
) {
  const ask = async (query: string, variables: object) => {
    if (Date.now() >= until) throw new Error("Out of time");
    return github(
      "https://api.github.com/graphql",
      { query, variables },
      access,
    );
  };
  const { id: author } = z
    .object({ data: z.object({ viewer: z.object({ id: z.string() }) }) })
    .parse(await ask("{viewer{id}}", {})).data.viewer;
  const args = { author, since: new Date(since).toISOString() };
  let incomplete = false;
  let page: string | null = null;
  do {
    const raw = await ask(
      `query($author:ID!,$since:GitTimestamp!,$page:String,$cursor:String){viewer{databaseId repositories(first:20,after:$page,privacy:PRIVATE,affiliations:[OWNER,COLLABORATOR,ORGANIZATION_MEMBER],ownerAffiliations:[OWNER,COLLABORATOR,ORGANIZATION_MEMBER],orderBy:{field:PUSHED_AT,direction:DESC}){pageInfo{hasNextPage endCursor} nodes{${historyFields}}}}}`,
      { ...args, page },
    );
    if (raw.errors?.length) incomplete = true;
    const { viewer } = repositories.parse(raw).data;
    if (viewer.databaseId !== user) throw new Error("Account changed");
    const { nodes, pageInfo } = viewer.repositories;
    for (const repo of nodes) {
      if (repo?.visibility !== "PRIVATE") continue;
      let log = repo.defaultBranchRef?.target?.history;
      while (log) {
        for (const c of log.nodes) {
          const at = Date.parse(c?.committedDate ?? "");
          if (
            !c ||
            !(at >= since && at <= Date.now()) ||
            c.author?.user?.databaseId !== user ||
            // A merge commit carries the whole PR, often someone else's work.
            c.parents.totalCount > 1
          )
            continue;
          const pulls = c.associatedPullRequests?.nodes;
          // A deleted author is null too, so that alone needs a GitHub error.
          if (!pulls || pulls.some((p) => !p || (!p.author && incomplete))) {
            // Crediting it now could count their own PR twice.
            incomplete = true;
            continue;
          }
          // Their merged PR already counts.
          if (pulls.some((pull) => pull?.author?.databaseId === user)) continue;
          yield {
            oid: c.oid,
            at,
            evidence: {
              additions: c.additions,
              deletions: c.deletions,
              files: c.changedFilesIfAvailable ?? undefined,
            },
          };
        }
        if (!log.pageInfo.hasNextPage) break;
        const next = await ask(
          `query($repo:ID!,$author:ID!,$since:GitTimestamp!,$cursor:String){node(id:$repo){... on Repository{${historyFields}}}}`,
          { ...args, repo: repo.id, cursor: log.pageInfo.endCursor },
        );
        if (next.errors?.length) incomplete = true;
        log = z.object({ data: z.object({ node: branch }) }).parse(next).data
          .node.defaultBranchRef?.target?.history;
      }
    }
    // Repositories come newest push first, so the rest have nothing in the window.
    const last = nodes.findLast((repo) => repo?.pushedAt)?.pushedAt;
    page =
      pageInfo.hasNextPage && !(last && Date.parse(last) < since)
        ? pageInfo.endCursor
        : null;
  } while (page);
  if (incomplete) throw new Error("Incomplete GitHub results");
}

async function syncCommits(
  db: ConvexHttpClient,
  serverKey: string,
  job: Job,
  access: string,
  until: number,
) {
  const known = new Set(job.knownCommits);
  let batch: { fingerprint: string; at: number; evidence: Evidence }[] = [];
  type Evidence = Parameters<typeof fakeCommit>[0];
  async function flush() {
    const results = await Promise.allSettled(
      batch.map(async ({ evidence, ...commit }) => ({
        ...commit,
        fake: await fakeCommit(evidence),
      })),
    );
    batch = [];
    const items = results.flatMap((r) =>
      r.status === "fulfilled" ? [r.value] : [],
    );
    if (items.length)
      await db.mutation(api.runs.commitVerdicts, {
        serverKey,
        user: job.user,
        autoLink: job._id,
        items,
      });
    if (items.length < results.length)
      throw new Error("Commit verification unavailable");
  }
  let failure: unknown;
  try {
    for await (const { oid, at, evidence } of privateCommits(
      access,
      job.user,
      privateFrom(job),
      until,
    )) {
      const fingerprint = createHmac("sha256", serverKey)
        .update(`commit:${oid}`)
        .digest("hex")
        .slice(0, 24);
      if (known.has(fingerprint)) continue;
      if (known.size >= commitLimit) break;
      if (Date.now() >= until) throw new Error("Out of time");
      known.add(fingerprint);
      batch.push({ fingerprint, at, evidence });
      if (batch.length === 8) await flush();
    }
  } catch (e) {
    failure = e;
  }
  // Keep verified commits even when a later repository could not be read.
  if (batch.length) await flush();
  if (failure) throw failure;
}

const privateFrom = (job: Job) =>
  Math.max(
    (Math.floor(Date.now() / period) - 89) * period,
    job.privateSince ?? 0,
  );

async function syncAccount(db: ConvexHttpClient, serverKey: string, job: Job) {
  const { user, runs } = job;
  let previous = job.grant;
  let failed = false;
  let access: string | undefined;
  try {
    let grant = open(serverKey, job);
    if (grant.expires && grant.expires < Date.now() + 120000) {
      if (!grant.refresh) throw new Error("Reconnect");
      if (
        !(await db.mutation(api.runs.claimRefresh, {
          serverKey,
          user,
          previous,
        }))
      )
        return;
      grant = await exchange({
        grant_type: "refresh_token",
        refresh_token: grant.refresh,
      });
      const updated = seal(serverKey, user, grant);
      const save = () =>
        db.mutation(api.runs.checked, {
          serverKey,
          user,
          previous,
          grant: updated,
          failed: false,
        });
      // Retrying the conditional write is safe; repeating the exchange isn't.
      await save().catch(save);
      previous = updated;
    }
    access = grant.access;
    const start = Math.min(...runs.map((r) => r.start));
    const accepted = new Map(
      job.privateMerges?.map((m) => [m.fingerprint, !m.fake]),
    );
    // Leave room in the 60s request for GitHub, race writes and the last verdict.
    const judgeUntil = Date.now() + 20000;
    for (const privateOnly of job.privateSince ? [false, true] : [false]) {
      if (!privateOnly && !runs.length) continue;
      try {
        const since = privateOnly ? privateFrom(job) : start;
        for await (const { proof, fingerprint, evidence } of merges(
          grant.access,
          user,
          since,
          privateOnly,
          serverKey,
        )) {
          if (privateOnly) {
            if (!accepted.has(fingerprint)) {
              if (!evidence || Date.now() >= judgeUntil) {
                failed = true;
                continue;
              }
              const fake = await fakeMerge(evidence);
              const valid = await db.mutation(api.runs.privateVerdict, {
                serverKey,
                user,
                autoLink: job._id,
                fingerprint,
                mergedAt: proof.mergedAt,
                fake,
              });
              accepted.set(fingerprint, valid);
            }
            if (!accepted.get(fingerprint)) continue;
          }
          for (const run of runs) {
            if (
              proof.mergedAt < run.start ||
              proof.mergedAt >= run.until ||
              proof.lines < run.minimum ||
              run.known.includes(proof.id) ||
              run.known.includes(fingerprint)
            )
              continue;
            try {
              await db.mutation(api.runs.record, {
                serverKey,
                code: run.code,
                user,
                proof,
                autoLink: job._id,
                fingerprint,
              });
            } catch (e) {
              if (!(e instanceof ConvexError)) throw e;
              // A manual post or deadline can win the race with the search.
              if (
                !/already counts|over|eliminated|before the deadline|ahead of the run clock|Private credit is disabled|Account disconnected/.test(
                  e.data.message,
                )
              )
                failed = true;
            }
          }
        }
      } catch {
        // A capped public search must not block private credit before settlement.
        failed = true;
      }
    }
  } catch {
    failed = true;
  }
  await db.mutation(api.runs.checked, {
    serverKey,
    user,
    previous,
    failed,
  });
  return { ok: !failed, access, previous };
}
// Watching an island must never use the friend's grant or change their run sync status.
async function syncOcean(db: ConvexHttpClient, serverKey: string, job: Job) {
  const now = Date.now();
  const recent = new Map<number, NonNullable<Job["recentShips"]>[number]>();
  try {
    const token = process.env.GITHUB_PUBLIC_READ_TOKEN;
    if (!token) throw new Error("Missing public read token");
    for await (const { proof } of merges(
      token,
      job.user,
      now - period,
      false,
      serverKey,
      job.login,
    )) {
      const { id, repo, number, mergedAt } = proof;
      if (typeof id === "number" && mergedAt > now - period && mergedAt <= now)
        recent.set(id, { id, repo, number, mergedAt });
    }
  } catch {
    // Discard even partially read results when visibility cannot be verified.
    await db.mutation(api.runs.updateShips, {
      serverKey,
      linkId: job._id,
      checked: now,
    });
    return false;
  }
  await db.mutation(api.runs.updateShips, {
    serverKey,
    linkId: job._id,
    checked: now,
    ships: [...recent.values()]
      .sort((a, b) => b.mergedAt - a.mergedAt || b.id - a.id)
      .slice(0, 5),
  });
  return true;
}
export function tracker(db: ConvexHttpClient, serverKey: string) {
  const active = new Map<number, ReturnType<typeof syncAccount>>();
  return async (user?: number) => {
    // Leave room in the 60s request for the last lookup and verdicts.
    const scanUntil = Date.now() + 30000;
    const jobs = await db.query(api.runs.tracking, {
      serverKey,
      now: Date.now(),
      user,
    });
    const done: boolean[] = [];
    const scans: (() => Promise<void>)[] = [];
    for (let i = 0; i < jobs.length; i += 8)
      await Promise.all(
        jobs.slice(i, i + 8).map(async (job, k) => {
          const sync = job.runs.length || job.knownCommits;
          if (sync && !active.has(job.user))
            active.set(
              job.user,
              syncAccount(db, serverKey, job).finally(() =>
                active.delete(job.user),
              ),
            );
          const [account, ocean] = await Promise.all([
            sync ? active.get(job.user) : undefined,
            job.watched && syncOcean(db, serverKey, job),
          ]);
          done[i + k] = !!account?.ok || !!ocean;
          // No account means another host is refreshing the grant.
          if (!job.knownCommits || !account) return;
          scans.push(async () => {
            // Unclaimed work stays due, so the next poll picks it up.
            if (Date.now() >= scanUntil) return;
            const claimed = await db.mutation(api.runs.claimScan, {
              serverKey,
              user: job.user,
              autoLink: job._id,
              since: job.privateSince!,
              manual: user !== undefined,
            });
            if (!claimed || !account.access) return;
            try {
              await syncCommits(db, serverKey, job, account.access, scanUntil);
            } catch {
              // Shown to the owner, but run credit was already synced.
              await db.mutation(api.runs.checked, {
                serverKey,
                user: job.user,
                previous: account.previous,
                failed: true,
              });
            }
          });
        }),
      );
    // Commits never score in runs, so every account's run credit goes first.
    for (let i = 0; i < scans.length; i += 8)
      await Promise.all(scans.slice(i, i + 8).map((scan) => scan()));
    return { active: jobs.length, successful: done.filter(Boolean).length };
  };
}
