import { ConvexError, v } from "convex/values";
import {
  internalMutation,
  mutation,
  query,
  type QueryCtx,
  type MutationCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  appearance,
  player,
  pull,
  publicShip,
  runRules,
  village,
} from "./schema";
import { commitLimit, period, standings, settlement } from "../standings";
import { progress, trophies } from "../rewards";

function reject(message: string): never {
  throw new ConvexError({ message });
}
function authorize(key: string) {
  if (!key || key !== process.env.SERVER_KEY) reject("Not authorized.");
}
const apiArgs = { serverKey: v.string(), code: v.string() };
async function find(ctx: QueryCtx, code: string) {
  const run = await ctx.db
    .query("runs")
    .withIndex("by_code", (q) => q.eq("code", code))
    .unique();
  return run?.practice ? null : run;
}
async function getRun(ctx: QueryCtx, code: string) {
  const run = await find(ctx, code);
  if (!run) return null;
  const credits = await ctx.db
    .query("credits")
    .withIndex("by_run_pr", (q) => q.eq("run", run._id))
    .collect();
  return {
    ...run,
    events: credits.map((c) => c.pull),
    fingerprints: credits.map((c) => c.fingerprint ?? ""),
  };
}
async function lifetime(ctx: QueryCtx, user: number) {
  if (user < 0) return progress(0, 0);
  const credits = await ctx.db
    .query("credits")
    .withIndex("by_author_time", (q) => q.eq("pull.authorId", user))
    .collect();
  const hashes = new Map(
    credits.filter((c) => c.fingerprint).map((c) => [c.pull.id, c.fingerprint]),
  );
  return progress(
    new Set(credits.map((c) => hashes.get(c.pull.id) ?? c.pull.id)).size,
    new Set(credits.map((c) => Math.floor(c.pull.mergedAt / period))).size,
  );
}
const accountArgs = { serverKey: v.string(), user: v.number() };
const sessionArgs = { ...accountArgs, session: v.optional(v.id("links")) };
async function link(ctx: QueryCtx, user: number) {
  return ctx.db
    .query("links")
    .withIndex("by_user", (q) => q.eq("user", user))
    .unique();
}

async function commitLog(ctx: QueryCtx, id: Id<"links">) {
  return ctx.db
    .query("privateCommits")
    .withIndex("by_link", (q) => q.eq("link", id))
    .unique();
}

const runSession = v.union(v.id("links"), v.null());
async function deleting(ctx: QueryCtx, user: number) {
  return ctx.db
    .query("accountDeletions")
    .withIndex("by_user", (q) => q.eq("user", user))
    .unique();
}
// Browser requests always carry a link ID or explicit null (local gist).
// Only trusted server-side callers may omit the session.
async function validSession(
  ctx: QueryCtx,
  user: number,
  session: Id<"links"> | null,
) {
  if (session === null)
    return !(await link(ctx, user)) && !(await deleting(ctx, user));
  return (await ctx.db.get(session))?.user === user;
}
async function checkSession(
  ctx: QueryCtx,
  user: number,
  session?: Id<"links"> | null,
) {
  if (session !== undefined && !(await validSession(ctx, user, session)))
    reject("Account disconnected.");
}
export const sessionValid = query({
  args: { ...accountArgs, session: runSession },
  handler: async (ctx, { serverKey, user, session }) => {
    authorize(serverKey);
    return validSession(ctx, user, session);
  },
});

async function connections(ctx: QueryCtx, user: number) {
  const [outgoing, incoming] = await Promise.all([
    ctx.db
      .query("friendships")
      .withIndex("by_sender", (q) => q.eq("sender", user))
      .collect(),
    ctx.db
      .query("friendships")
      .withIndex("by_recipient", (q) => q.eq("recipient", user))
      .collect(),
  ]);
  return [...incoming, ...outgoing];
}

// A visible Ocean keeps a short lease. Overlapping viewers share one GitHub search per friend.
export const watchOcean = mutation({
  args: accountArgs,
  handler: async (ctx, { serverKey, user }) => {
    authorize(serverKey);
    for (const edge of await connections(ctx, user)) {
      if (!edge.accepted) continue;
      const other = await link(
        ctx,
        edge.sender === user ? edge.recipient : edge.sender,
      );
      if (other && (other.watchingUntil ?? 0) < Date.now() + 90000)
        await ctx.db.patch(other._id, { watchingUntil: Date.now() + 135000 });
    }
  },
});

export const friends = query({
  args: {
    ...sessionArgs,
    target: v.optional(v.number()),
    asOf: v.optional(v.number()),
  },
  handler: async (
    ctx,
    { serverKey, user, session, target, asOf = Date.now() },
  ) => {
    authorize(serverKey);
    const me = await link(ctx, user);
    if (!me || (session && me._id !== session)) return null;
    const profile = target ? await link(ctx, target) : null;
    const edges = await connections(ctx, user);
    const people = await Promise.all(
      edges.map(async (edge) => {
        const incoming = edge.recipient === user;
        const other = await link(ctx, incoming ? edge.sender : edge.recipient);
        if (!other) return null;
        const status = edge.accepted
          ? ("friend" as const)
          : incoming
            ? ("incoming" as const)
            : ("outgoing" as const);
        return {
          id: other.user,
          login: other.login,
          status,
          ships:
            edge.accepted &&
            !target &&
            other.shipsChecked &&
            other.shipsChecked >= (edge.acceptedAt ?? 0) &&
            other.shipsChecked > asOf - 135000
              ? other.recentShips?.filter((s) => s.mergedAt > asOf - period)
              : undefined,
          village: edge.accepted ? other.village : null,
          appearance: edge.accepted ? other.appearance : undefined,
        };
      }),
    );
    return {
      me: {
        login: me.login,
        id: user,
        village: me.village,
        appearance: me.appearance,
      },
      joined: target ? !!profile : undefined,
      unavailable: profile?.blocked?.some((p) => p.id === user) || undefined,
      blocked: me.blocked ?? [],
      people: people.filter((p) => p !== null),
    };
  },
});

export const friendship = mutation({
  args: {
    ...sessionArgs,
    other: v.number(),
    action: v.union(
      v.literal("request"),
      v.literal("accept"),
      v.literal("decline"),
      v.literal("cancel"),
      v.literal("remove"),
      v.literal("block"),
      v.literal("unblock"),
    ),
  },
  handler: async (ctx, { serverKey, user, session, other, action }) => {
    authorize(serverKey);
    if (user === other) reject("This is your own island.");
    const me = await link(ctx, user);
    if (!me || (session && session !== me._id)) reject("Connect GitHub first.");
    if ((action === "block" || action === "unblock") && !session)
      reject("Sign in with GitHub first.");
    const blocked = me.blocked ?? [];
    if (action === "unblock") {
      await ctx.db.patch(me._id, {
        blocked: blocked.filter((p) => p.id !== other),
      });
      return;
    }
    const edges = await connections(ctx, user);
    const edge = edges.find((e) => e.sender === other || e.recipient === other);
    const recipient = await link(ctx, other);
    if (action === "block") {
      if (!recipient) reject("Account not found.");
      if (edge) await ctx.db.delete(edge._id);
      if (!blocked.some((p) => p.id === other))
        await ctx.db.patch(me._id, {
          blocked: [...blocked, { id: other, login: recipient.login }],
        });
      return;
    }
    if (
      blocked.some((p) => p.id === other) ||
      recipient?.blocked?.some((p) => p.id === user)
    )
      reject("Friend requests are unavailable.");
    if (action === "request") {
      if (edge) reject("You already have a connection or a pending request.");
      if (!recipient)
        reject(
          "They haven’t joined yet. Share your profile link so they can sign in and add you.",
        );
      if (
        recipient.declined?.some(
          (d) => d.sender === user && d.until > Date.now(),
        )
      )
        reject("You can’t send another request to this person yet.");
      const sentAt = (me.sentAt ?? []).filter((t) => t > Date.now() - 3600000);
      if (sentAt.length >= 15)
        reject("Friend request limit reached. Try again in an hour.");
      const theirs = await connections(ctx, other);
      if (
        edges.length >= 100 ||
        theirs.length >= 100 ||
        theirs.filter((e) => !e.accepted && e.recipient === other).length >= 25
      )
        reject("Too many connections or pending requests.");
      await ctx.db.patch(me._id, { sentAt: [...sentAt, Date.now()] });
      await ctx.db.insert("friendships", {
        sender: user,
        recipient: other,
        accepted: false,
      });
      return;
    }
    if (
      !edge ||
      (edge.accepted
        ? action !== "remove"
        : edge.sender === user
          ? action !== "cancel"
          : action !== "accept" && action !== "decline")
    )
      reject("This request changed. Refresh and try again.");
    if (action === "decline") {
      const recent = (me.declined ?? [])
        .filter((d) => d.until > Date.now())
        .slice(-99);
      await ctx.db.patch(me._id, {
        declined: [
          ...recent,
          { sender: other, until: Date.now() + 30 * period },
        ],
      });
    }
    if (action === "accept")
      await ctx.db.patch(edge._id, { accepted: true, acceptedAt: Date.now() });
    else await ctx.db.delete(edge._id);
  },
});

// Only a linked account can enter the rankings. Public lookups can refresh
// its score, but can never create a link, a lobby or a competition credit.
export const publicScore = mutation({
  args: {
    ...accountArgs,
    activeDays: v.number(),
    checked: v.number(),
    village: v.optional(village),
  },
  handler: async (ctx, args) => {
    authorize(args.serverKey);
    const item = await link(ctx, args.user);
    if (!item || (item.publicChecked ?? 0) > args.checked) return;
    if (item.publicChecked === args.checked) {
      // Resuming the same lookup can complete the village after ranking finished.
      if (args.village) await ctx.db.patch(item._id, { village: args.village });
      return;
    }
    await ctx.db.patch(item._id, {
      publicDays: args.activeDays,
      village: args.village ?? item.village,
      publicChecked: args.checked,
    });
  },
});

export const customize = mutation({
  args: { ...sessionArgs, appearance },
  handler: async (ctx, args) => {
    authorize(args.serverKey);
    const item = await link(ctx, args.user);
    if (!item || (args.session && item._id !== args.session))
      reject("Reconnect GitHub to save your island.");
    const selected = trophies.filter(({ key }) => args.appearance[key]);
    if (selected.length) {
      const stats = await lifetime(ctx, args.user);
      for (const { label, reward } of selected) {
        if (stats[reward.metric] < reward.goal)
          reject(`${label} is locked. Earn ${reward.name} first.`);
      }
    }
    await ctx.db.patch(item._id, { appearance: args.appearance });
  },
});

export const profile = query({
  args: accountArgs,
  handler: async (ctx, { user, serverKey }) => {
    authorize(serverKey);
    const now = Date.now();
    const item = await link(ctx, user);
    if (!item)
      return {
        rank: null,
        participants: 0,
        history: [],
        limited: false,
        appearance: null,
      };
    let rank: number | null = null;
    let participants = 0;
    if (
      item?.publicDays !== undefined &&
      item.publicChecked &&
      item.publicChecked > now - period
    ) {
      rank = 1;
      for await (const other of ctx.db
        .query("links")
        .withIndex("by_public_check", (q) =>
          q.gt("publicChecked", now - period),
        )) {
        if (other.publicDays === undefined) continue;
        participants++;
        if (other.publicDays > item.publicDays) rank++;
      }
    }
    // Do not expose titles, invite codes, opponents, or results derived from private PRs.
    const history = [];
    const recent = ctx.db
      .query("runs")
      .withIndex("by_active", (q) =>
        q.eq("practice", false).gt("start", null).lte("start", now),
      )
      .order("desc");
    let scanned = 0;
    for await (const run of recent) {
      if (run.start !== null && run.players.some((p) => p.id === user)) {
        history.push({
          mode: run.mode,
          days: run.days,
          date: new Date(run.start).toISOString().slice(0, 10),
        });
      }
      if (++scanned === 500 || history.length === 10) break;
    }
    return {
      appearance: item.appearance ?? null,
      rank,
      participants,
      history,
      limited: scanned === 500 || history.length === 10,
    };
  },
});
export const leaderboard = query({
  args: { serverKey: v.string() },
  handler: async (ctx, { serverKey }) => {
    authorize(serverKey);
    const rows = [];
    const cutoff = Date.now() - period;
    // Jump past stale scores in a single index seek, even when thousands are tied.
    let ceiling = 91;
    while (rows.length < 50) {
      const best = await ctx.db
        .query("links")
        .withIndex("by_score", (q) => q.lt("publicDays", ceiling))
        .order("desc")
        .first();
      if (best?.publicDays === undefined) break;
      ceiling = best.publicDays;
      const group = await ctx.db
        .query("links")
        .withIndex("by_score", (q) =>
          q.eq("publicDays", ceiling).gt("publicChecked", cutoff),
        )
        .order("desc")
        .take(50 - rows.length);
      for (const { login } of group) rows.push({ login, days: ceiling });
    }
    return rows.sort(
      (a, b) => b.days - a.days || a.login.localeCompare(b.login),
    );
  },
});
export const account = query({
  args: { ...accountArgs, session: v.optional(runSession) },
  handler: async (ctx, args) => {
    authorize(args.serverKey);
    await checkSession(ctx, args.user, args.session);
    const item = await link(ctx, args.user);
    const latest = await ctx.db
      .query("credits")
      .withIndex("by_author_time", (q) => q.eq("pull.authorId", args.user))
      .order("desc")
      .first();
    const oldest = Math.floor(Date.now() / period) - 89;
    const byDay = (records: { day: number; fake: boolean }[] = []) => {
      const days: Record<string, number> = {};
      for (const { day, fake } of records) {
        if (fake || day < oldest) continue;
        const date = new Date(day * period).toISOString().slice(0, 10);
        days[date] = (days[date] ?? 0) + 1;
      }
      return days;
    };
    const commits = item && (await commitLog(ctx, item._id));
    return {
      stats: await lifetime(ctx, args.user),
      privateDays: byDay(item?.privateMerges),
      privateCommitDays: byDay(commits?.items),
      lastMerge: latest?.pull.mergedAt ?? null,
      linked: !!item,
      privateEnabled: !!item?.privateSince,
      checked: item?.checked ?? null,
      failed: !!item?.failed,
    };
  },
});
export const connect = mutation({
  args: { ...accountArgs, login: v.string(), grant: v.string() },
  handler: async (ctx, { serverKey, user, login, grant }) => {
    authorize(serverKey);
    if (await deleting(ctx, user))
      reject("Account deletion is still in progress.");
    const old = await link(ctx, user);
    const lookupName = login.toLowerCase();
    if (old)
      await ctx.db.patch(old._id, {
        login,
        lookupName,
        grant,
        failed: false,
        refreshingUntil: undefined,
      });
    else return ctx.db.insert("links", { user, login, lookupName, grant });
    return old._id;
  },
});
async function clearSnapshot(ctx: MutationCtx, login: string) {
  const snapshot = await ctx.db
    .query("publicSnapshots")
    .withIndex("by_login", (q) => q.eq("login", login.toLowerCase()))
    .unique();
  if (snapshot) await ctx.db.delete(snapshot._id);
}

export const purgeAccount = internalMutation({
  args: {
    job: v.id("accountDeletions"),
    phase: v.union(v.literal("credits"), v.literal("runs"), v.literal("links")),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, { job, phase, cursor }): Promise<void> => {
    const pending = await ctx.db.get(job);
    if (!pending) return;
    const { user } = pending;
    const next = async (
      phase: "credits" | "runs" | "links",
      cursor: string | null = null,
    ) => {
      await ctx.scheduler.runAfter(0, internal.runs.purgeAccount, {
        job,
        phase,
        cursor,
      });
    };
    if (phase === "credits") {
      const credits = await ctx.db
        .query("credits")
        .withIndex("by_author_time", (q) => q.eq("pull.authorId", user))
        .take(100);
      for (const credit of credits) await ctx.db.delete(credit._id);
      return next(credits.length === 100 ? "credits" : "runs");
    }
    if (phase === "runs") {
      const page = await ctx.db.query("runs").paginate({ numItems: 8, cursor });
      const logins = new Set<string>();
      for (const run of page.page) {
        const member = run.players.find((p) => p.id === user);
        if (!member) continue;
        const membership = await ctx.db
          .query("runMembers")
          .withIndex("by_user_run", (q) =>
            q.eq("user", user).eq("run", run._id),
          )
          .unique();
        if (membership) await ctx.db.delete(membership._id);
        logins.add(member.login);
        const players = run.players.filter((p) => p.id !== user);
        if (players.length) await ctx.db.patch(run._id, { players });
        else await ctx.db.delete(run._id);
      }
      for (const login of logins) await clearSnapshot(ctx, login);
      return page.isDone ? next("links") : next("runs", page.continueCursor);
    }
    const page = await ctx.db
      .query("links")
      .paginate({ numItems: 32, cursor, maximumBytesRead: 2_000_000 });
    for (const other of page.page) {
      if (
        other.blocked?.some((p) => p.id === user) ||
        other.declined?.some((d) => d.sender === user)
      )
        await ctx.db.patch(other._id, {
          // Keep the safety preference across re-registration, not the old handle.
          blocked: other.blocked?.map((p) =>
            p.id === user ? { id: user, login: "" } : p,
          ),
          declined: other.declined?.filter((d) => d.sender !== user),
        });
    }
    if (!page.isDone) return next("links", page.continueCursor);
    await ctx.db.delete(job);
  },
});

export const settings = mutation({
  args: {
    ...sessionArgs,
    action: v.union(
      v.literal("enable"),
      v.literal("disable"),
      v.literal("disconnect"),
      v.literal("delete"),
    ),
  },
  handler: async (ctx, args) => {
    authorize(args.serverKey);
    const item = await link(ctx, args.user);
    if (!item || (args.session && item._id !== args.session))
      reject("Connect GitHub first.");
    if (args.action === "delete") {
      if (!args.session) reject("Sign in with GitHub first.");
      await clearSnapshot(ctx, item.login);
      const job = await ctx.db.insert("accountDeletions", { user: args.user });
      await ctx.scheduler.runAfter(0, internal.runs.purgeAccount, {
        job,
        phase: "credits",
        cursor: null,
      });
    }
    if (args.action === "disconnect" || args.action === "delete") {
      for (const edge of await connections(ctx, args.user))
        await ctx.db.delete(edge._id);
      const commits = await commitLog(ctx, item._id);
      if (commits) await ctx.db.delete(commits._id);
      return ctx.db.delete(item._id);
    }
    await ctx.db.patch(item._id, {
      nextPrivateCheck:
        args.action === "enable" ? Date.now() + 600000 : undefined,
      privateSince:
        args.action === "enable"
          ? (item.privateSince ?? Date.now())
          : undefined,
    });
  },
});
// A race and the island can sync concurrently. The first verified verdict wins.
export const privateVerdict = mutation({
  args: {
    ...accountArgs,
    autoLink: v.id("links"),
    fingerprint: v.string(),
    mergedAt: v.number(),
    fake: v.boolean(),
  },
  handler: async (ctx, args) => {
    authorize(args.serverKey);
    const item = await ctx.db.get(args.autoLink);
    const now = Date.now();
    const day = Math.floor(args.mergedAt / period);
    const oldest = Math.floor(now / period) - 89;
    if (
      !item?.privateSince ||
      item.user !== args.user ||
      args.mergedAt < item.privateSince ||
      args.mergedAt > now ||
      day < oldest
    )
      return false;
    const records = (item.privateMerges ?? []).filter((m) => m.day >= oldest);
    const known = records.find((m) => m.fingerprint === args.fingerprint);
    if (known) return !known.fake;
    records.push({ fingerprint: args.fingerprint, day, fake: args.fake });
    await ctx.db.patch(item._id, { privateMerges: records });
    return !args.fake;
  },
});
export const commitVerdicts = mutation({
  args: {
    ...accountArgs,
    autoLink: v.id("links"),
    items: v.array(
      v.object({ fingerprint: v.string(), at: v.number(), fake: v.boolean() }),
    ),
  },
  handler: async (ctx, args) => {
    authorize(args.serverKey);
    const item = await ctx.db.get(args.autoLink);
    if (!item?.privateSince || item.user !== args.user) return;
    const now = Date.now();
    const oldest = Math.floor(now / period) - 89;
    const log = await commitLog(ctx, item._id);
    const items = (log?.items ?? []).filter((c) => c.day >= oldest);
    const known = new Set(items.map((c) => c.fingerprint));
    for (const { fingerprint, at, fake } of args.items) {
      const day = Math.floor(at / period);
      if (
        items.length >= commitLimit ||
        known.has(fingerprint) ||
        at < item.privateSince ||
        at > now ||
        day < oldest
      )
        continue;
      known.add(fingerprint);
      items.push({ fingerprint, day, fake });
    }
    if (log) await ctx.db.patch(log._id, { items });
    else await ctx.db.insert("privateCommits", { link: item._id, items });
  },
});
// Claimed before the work, so hosts don't overlap and a killed request waits its turn.
export const claimScan = mutation({
  args: {
    ...accountArgs,
    autoLink: v.id("links"),
    since: v.number(),
    manual: v.boolean(),
    late: v.boolean(),
  },
  handler: async (ctx, args) => {
    authorize(args.serverKey);
    const item = await ctx.db.get(args.autoLink);
    const now = Date.now();
    // Reconnecting or opting in again needs a job with the new grant and date.
    if (
      item?.user !== args.user ||
      item.privateSince !== args.since ||
      (!args.manual && (item.nextPrivateCheck ?? 0) > now)
    )
      return false;
    await ctx.db.patch(item._id, {
      nextPrivateCheck: args.late ? now : now + 600000,
    });
    return true;
  },
});
// GitHub refresh tokens are single use. A cron and a manual sync may run on different hosts.
export const claimRefresh = mutation({
  args: { ...accountArgs, previous: v.string() },
  handler: async (ctx, args) => {
    authorize(args.serverKey);
    const item = await link(ctx, args.user);
    if (
      !item ||
      item.grant !== args.previous ||
      (item.refreshingUntil ?? 0) > Date.now()
    )
      return false;
    await ctx.db.patch(item._id, { refreshingUntil: Date.now() + 60000 });
    return true;
  },
});
export const updateShips = mutation({
  args: {
    serverKey: v.string(),
    linkId: v.id("links"),
    checked: v.number(),
    ships: v.optional(v.array(publicShip)),
  },
  handler: async (ctx, args) => {
    authorize(args.serverKey);
    const item = await ctx.db.get(args.linkId);
    if (!item || (item.shipsChecked ?? 0) > args.checked) return;
    await ctx.db.patch(item._id, {
      recentShips: args.ships,
      shipsChecked: args.checked,
    });
  },
});
export const checked = mutation({
  args: {
    ...accountArgs,
    previous: v.string(),
    grant: v.optional(v.string()),
    failed: v.boolean(),
  },
  handler: async (ctx, args) => {
    authorize(args.serverKey);
    const item = await link(ctx, args.user);
    if (!item || item.grant !== args.previous) return;
    await ctx.db.patch(item._id, {
      grant: args.grant ?? item.grant,
      refreshingUntil: args.grant ? undefined : item.refreshingUntil,
      checked: Date.now(),
      failed: args.failed,
    });
  },
});
// The server polls independently of page views, including the settlement window.
export const tracking = query({
  args: {
    serverKey: v.string(),
    now: v.number(),
    user: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    authorize(args.serverKey);
    const recent = await ctx.db
      .query("runs")
      .withIndex("by_active", (q) =>
        q
          .eq("practice", false)
          .gte("start", args.now - 30 * period - settlement),
      )
      .collect();
    const groups = new Map<
      number,
      {
        code: string;
        start: number;
        until: number;
        minimum: number;
        known: (string | number)[];
      }[]
    >();
    for (const r of recent) {
      if (
        !r.start ||
        r.start > args.now ||
        r.start + r.days * period + settlement <= args.now
      )
        continue;
      const run = (await getRun(ctx, r.code))!;
      const state = standings({ ...r, start: r.start }, run.events, args.now);
      if (state.finished) continue;
      for (const p of state.rows) {
        if (p.outOn || (args.user !== undefined && p.id !== args.user))
          continue;
        const list = groups.get(p.id) ?? [];
        list.push({
          code: r.code,
          start: r.start,
          minimum: r.minimum,
          until: state.closing ?? state.end,
          known: run.events.flatMap((e, i) =>
            e.authorId === p.id ? [e.id, run.fingerprints[i]] : [],
          ),
        });
        groups.set(p.id, list);
      }
    }
    // A private island keeps syncing between runs, independently of friend views.
    const due = new Set<number>();
    if (args.user !== undefined) {
      if ((await link(ctx, args.user))?.privateSince) due.add(args.user);
    } else {
      const unscanned = await ctx.db
        .query("links")
        .withIndex("by_private_check", (q) =>
          q.eq("nextPrivateCheck", undefined).gt("privateSince", 0),
        )
        .take(8);
      const scheduled = await ctx.db
        .query("links")
        .withIndex("by_private_check", (q) =>
          q.gt("nextPrivateCheck", 0).lte("nextPrivateCheck", args.now),
        )
        .take(8);
      for (const item of [...unscanned, ...scheduled]) due.add(item.user);
    }
    for (const user of due) if (!groups.has(user)) groups.set(user, []);
    const watched = new Set<number>();
    if (args.user === undefined) {
      const active = await ctx.db
        .query("links")
        .withIndex("by_watching", (q) => q.gt("watchingUntil", args.now))
        .collect();
      // Oldest first, with room for two batches of eight after ranked jobs.
      active.sort((a, b) => (a.shipsChecked ?? 0) - (b.shipsChecked ?? 0));
      for (const { user } of active.slice(0, 16)) {
        watched.add(user);
        if (!groups.has(user)) groups.set(user, []);
      }
    }
    const work = [];
    for (const [user, runs] of groups) {
      const item = await link(ctx, user);
      if (item)
        work.push({
          ...item,
          runs,
          // The previous server release still reads this during a deploy or rollback.
          syncAccount: !!runs.length || due.has(user),
          // Null outside the ten-minute private check.
          knownCommits:
            due.has(user) && item.privateSince
              ? ((await commitLog(ctx, item._id))?.items ?? [])
                  .filter((c) => c.day >= Math.floor(args.now / period) - 89)
                  .map((c) => c.fingerprint)
              : null,
          watched: watched.has(user),
        });
    }
    return work;
  },
});
function legacyRuns(ctx: QueryCtx) {
  return ctx.db
    .query("runs")
    .withIndex("by_indexed", (q) =>
      q.eq("indexed", undefined).eq("practice", false),
    );
}

export const indexRuns = internalMutation({
  args: {},
  handler: async (ctx): Promise<void> => {
    const batch = await legacyRuns(ctx).take(50);
    for (const run of batch) {
      for (const p of run.players)
        await ctx.db.insert("runMembers", { user: p.id, run: run._id });
      await ctx.db.patch(run._id, { indexed: true });
    }
    if (batch.length === 50)
      await ctx.scheduler.runAfter(0, internal.runs.indexRuns, {});
  },
});

export const mine = query({
  args: {
    ...accountArgs,
    session: runSession,
    before: v.optional(v.number()),
    asOf: v.optional(v.number()),
  },
  handler: async (ctx, { serverKey, user, session, before, asOf }) => {
    authorize(serverKey);
    await checkSession(ctx, user, session);
    const links = await ctx.db
      .query("runMembers")
      .withIndex("by_user_run", (q) => q.eq("user", user))
      .collect();
    const runs = await Promise.all(links.map((link) => ctx.db.get(link.run)));
    // Keep pre-deploy lobbies visible while the membership index catches up.
    const legacy = await legacyRuns(ctx).take(51);
    runs.push(...legacy);
    const now = Math.max(Date.now(), asOf ?? 0);
    const page = runs
      .filter((run) => run !== null)
      .filter(
        (run) =>
          !run.practice &&
          (before === undefined || run._creationTime < before) &&
          run.players.some((p) => p.id === user),
      )
      .sort((a, b) => b._creationTime - a._creationTime);
    const size = 10;
    let refreshAt = now + 50000;
    const results = [];
    for (const run of page.slice(0, size)) {
      const { name, code, mode, days, capacity, players, start } = run;
      const base = {
        name,
        code,
        mode,
        days,
        capacity,
        count: players.length,
        host: players[0].login,
        hosting: players[0].id === user,
        created: run._creationTime,
      };
      if (start === null) {
        results.push({ ...base, score: null });
        continue;
      }
      const credits = await ctx.db
        .query("credits")
        .withIndex("by_run_pr", (q) => q.eq("run", run._id))
        .collect();
      const { rows, end, finished, closing } = standings(
        { ...run, start },
        credits.map((c) => c.pull),
        now,
      );
      const { rank, prs, stage, outOn } = rows.find((r) => r.id === user)!;
      if (!finished) {
        const nextDay =
          start + (Math.floor((now - start) / period) + 1) * period;
        refreshAt = Math.min(
          refreshAt,
          closing === null ? nextDay : closing + settlement,
        );
      }
      results.push({
        ...base,
        score: {
          rank,
          prs,
          stage,
          outOn,
          end,
          finished,
          closing,
          winners: rows.filter((r) => r.rank === 1).map((r) => r.login),
        },
      });
    }
    return {
      now,
      refreshAt,
      runs: results,
      more: page.length > size,
      indexing: legacy.length > 50,
    };
  },
});

export const get = query({
  args: apiArgs,
  handler: async (ctx, args) => {
    authorize(args.serverKey);
    const data = await getRun(ctx, args.code);
    if (!data) return null;
    const { fingerprints, events, ...run } = data;
    const stats = await Promise.all(
      run.players.map(async (p) => ({
        flag: (await lifetime(ctx, p.id)).flag,
      })),
    );
    // Never send a private identifier, exact timestamp or diff size to spectators.
    return {
      ...run,
      stats,
      events: events.map((e, i) =>
        typeof e.id === "string"
          ? {
              id: -(i + 1),
              authorId: e.authorId,
              mergedAt:
                run.start! +
                Math.floor((e.mergedAt - run.start!) / period) * period,
              lines: run.minimum,
              repo: "",
              repoId: 0,
              number: 0,
            }
          : { ...e, id: e.id },
      ),
    };
  },
});

export const create = mutation({
  args: {
    serverKey: v.string(),
    host: player,
    session: v.optional(runSession),
    ...runRules,
  },
  handler: async (ctx, { serverKey, host, session, ...rules }) => {
    authorize(serverKey);
    await checkSession(ctx, host.id, session);
    if (!rules.name.trim() || rules.name.length > 50)
      reject("Choose a name up to 50 characters.");
    if (
      !Number.isInteger(rules.minimum) ||
      rules.minimum < 0 ||
      rules.minimum > 100000
    )
      reject("Use a minimum between 0 and 100,000 lines.");
    if (host.id <= 0) reject("Use the correct account for this run.");
    const code = crypto.randomUUID();
    const run = await ctx.db.insert("runs", {
      ...rules,
      code,
      players: [host],
      indexed: true,
      start: null,
      practice: false,
      offset: 0,
    });
    await ctx.db.insert("runMembers", { user: host.id, run });
    return code;
  },
});

export const join = mutation({
  args: { ...apiArgs, player, session: v.optional(runSession) },
  handler: async (ctx, args) => {
    authorize(args.serverKey);
    await checkSession(ctx, args.player.id, args.session);
    const run = await find(ctx, args.code);
    if (!run) reject("Run not found.");
    if (args.player.id <= 0) reject("Use a GitHub account.");
    if (run.players.some((p) => p.id === args.player.id)) return;
    if (run.start !== null) reject("This run has already started.");
    if (run.players.length >= run.capacity) reject("All spots are taken.");
    await ctx.db.patch(run._id, { players: [...run.players, args.player] });
    if (run.indexed)
      await ctx.db.insert("runMembers", { user: args.player.id, run: run._id });
  },
});

export const start = mutation({
  args: { ...apiArgs, user: v.number(), session: v.optional(runSession) },
  handler: async (ctx, args) => {
    authorize(args.serverKey);
    await checkSession(ctx, args.user, args.session);
    const run = await find(ctx, args.code);
    if (!run || run.players[0].id !== args.user)
      reject("Only the host can start the run.");
    if (run.start !== null) reject("This run already started.");
    if (run.players.length < 2) reject("Invite a friend first.");
    // GitHub merge times have second precision. Never include pre-start fractions.
    const now = Date.now();
    await ctx.db.patch(run._id, {
      start: Math.ceil(now / 1000) * 1000,
    });
  },
});

export const record = mutation({
  args: {
    ...apiArgs,
    user: v.number(),
    proof: pull,
    fingerprint: v.optional(v.string()),
    autoLink: v.optional(v.id("links")),
    session: v.optional(runSession),
  },
  handler: async (ctx, args) => {
    authorize(args.serverKey);
    await checkSession(ctx, args.user, args.session);
    const run = await getRun(ctx, args.code);
    if (!run || run.start === null) reject("The run has not started.");
    if (!run.players.some((p) => p.id === args.user))
      reject("Only participants can post.");
    const now = Date.now();
    const current = standings({ ...run, start: run.start }, run.events, now);
    if (current.finished) reject("This run is over.");
    if (current.rows.find((p) => p.id === args.user)?.outOn)
      reject("Your island has been eliminated.");
    const event = args.proof;
    if (event.authorId !== args.user) reject("Post a PR you authored.");
    if (args.autoLink || typeof event.id === "string") {
      const item = await link(ctx, args.user);
      if (!item || item._id !== args.autoLink) reject("Account disconnected.");
      if (
        typeof event.id === "string" &&
        (!item.privateSince ||
          event.mergedAt < item.privateSince ||
          event.repo ||
          event.repoId ||
          event.number ||
          event.id !== args.fingerprint ||
          !item.privateMerges?.some(
            (m) =>
              !m.fake &&
              m.fingerprint === event.id &&
              m.day === Math.floor(event.mergedAt / period),
          ))
      )
        reject("Private credit is disabled.");
    }
    if (current.closing && event.mergedAt >= current.closing)
      reject(
        "Only merges before the deadline count during verification. Try new merges again once the day settles.",
      );
    if (event.mergedAt < run.start || event.mergedAt >= current.end)
      reject("The merge must be inside this run.");
    if (event.mergedAt > now)
      reject(
        "GitHub’s merge time is ahead of the run clock. Try again in a few seconds.",
      );
    if (event.lines < run.minimum)
      reject(`This run requires at least ${run.minimum} changed lines.`);
    if (
      (args.fingerprint && run.fingerprints.includes(args.fingerprint)) ||
      run.events.some(
        (e) =>
          e.id === event.id ||
          (typeof event.id === "number" &&
            e.repoId === event.repoId &&
            e.number === event.number),
      )
    )
      reject("This PR already counts.");
    await ctx.db.insert("credits", {
      run: run._id,
      pull:
        typeof event.id === "string" ? { ...event, lines: run.minimum } : event,
      fingerprint: args.fingerprint,
    });
  },
});
