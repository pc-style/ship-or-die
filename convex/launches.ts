import { ConvexError, v } from "convex/values";
import { query, mutation, type QueryCtx } from "./_generated/server";
import { rankingRow, suggestionKind } from "./launchTables";

function authorize(key: string) {
  if (!key || key !== process.env.SERVER_KEY) throw new Error("Not authorized");
}

async function parts(ctx: QueryCtx, checked: number) {
  return await ctx.db
    .query("launchSnapshotParts")
    .withIndex("by_checked", (q) => q.eq("checked", checked))
    .collect();
}

/** The saved snapshot: legacy JSON in `snapshot`, or gzip bytes in `parts`. */
export const latest = query({
  args: { serverKey: v.string() },
  handler: async (ctx, { serverKey }) => {
    authorize(serverKey);
    const board = await ctx.db.query("launchBoard").unique();
    if (!board) return null;
    const saved = await parts(ctx, board.checked);
    return {
      checked: board.checked,
      snapshot: board.snapshot,
      parts: saved.map((p) => p.data),
    };
  },
});

/** Cheap freshness check so page views only download a newer snapshot. */
export const checked = query({
  args: { serverKey: v.string() },
  handler: async (ctx, { serverKey }) => {
    authorize(serverKey);
    return (await ctx.db.query("launchBoard").unique())?.checked ?? 0;
  },
});

const partBytes = 1_000_000;
export const save = mutation({
  args: {
    serverKey: v.string(),
    base: v.number(),
    checked: v.number(),
    snapshot: v.string(),
    parts: v.optional(v.array(v.bytes())),
  },
  handler: async (ctx, { serverKey, base, checked, snapshot, parts: next }) => {
    authorize(serverKey);
    if (
      next &&
      (next.length > 15 || next.some((p) => p.byteLength > partBytes))
    )
      throw new Error("Snapshot parts too large");
    const old = await ctx.db.query("launchBoard").unique();
    if ((old?.checked ?? 0) !== base || checked <= base) return false;
    if (old)
      for (const p of await parts(ctx, old.checked)) await ctx.db.delete(p._id);
    for (const [index, data] of (next ?? []).entries())
      await ctx.db.insert("launchSnapshotParts", { checked, index, data });
    if (!old) await ctx.db.insert("launchBoard", { checked, snapshot });
    else await ctx.db.replace(old._id, { checked, snapshot });
    return true;
  },
});

const ranking = v.object({
  day: v.string(),
  checked: v.number(),
  scope: v.string(),
  policy: v.string(),
  impactPolicy: v.string(),
  rows: v.array(rankingRow),
});

/**
 * Keeps one ranking per UTC day. A later sync that day replaces it only when
 * it ranks more startups, so a failed feed does not become the day's record.
 */
export const recordRanking = mutation({
  args: { serverKey: v.string(), ranking },
  handler: async (ctx, { serverKey, ranking }) => {
    authorize(serverKey);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(ranking.day) ||
      new Date(ranking.checked).toISOString().slice(0, 10) !== ranking.day ||
      ranking.rows.length > 1000
    )
      throw new Error("Invalid ranking");
    const old = await ctx.db
      .query("launchRankings")
      .withIndex("by_day", (q) => q.eq("day", ranking.day))
      .unique();
    const ranked = (rows: typeof ranking.rows) =>
      rows.filter((r) => r.rank !== null).length;
    if (!old) await ctx.db.insert("launchRankings", ranking);
    else if (
      old.scope !== ranking.scope || old.policy !== ranking.policy
        ? ranking.checked > old.checked
        : ranked(ranking.rows) > ranked(old.rows)
    )
      await ctx.db.replace(old._id, ranking);
    else return false;
    return true;
  },
});

export const rankings = query({
  args: { serverKey: v.string(), since: v.string() },
  handler: async (ctx, { serverKey, since }) => {
    authorize(serverKey);
    const rows = await ctx.db
      .query("launchRankings")
      .withIndex("by_day", (q) => q.gte("day", since))
      .order("desc")
      .take(400);
    return rows.map(({ _id, _creationTime, ...r }) => r);
  },
});

const hour = 3600000;
const day = 24 * hour;
const limits = { hour: 5, day: 20, global: 300, voters: 50 };

/**
 * Stores a suggestion for manual review. Nothing here or in the server
 * fetches the URL. Each hashed client gets a few accepted submissions per
 * hour and day, and all clients share a daily cap. A repeat URL adds one
 * vote per client instead of a new row.
 */
export const suggest = mutation({
  args: {
    serverKey: v.string(),
    client: v.string(),
    kind: suggestionKind,
    startup: v.optional(v.string()),
    name: v.optional(v.string()),
    url: v.string(),
    key: v.string(),
    date: v.optional(v.string()),
    note: v.string(),
  },
  handler: async (ctx, { serverKey, client, ...entry }) => {
    authorize(serverKey);
    if (
      !/^[a-f0-9]{64}$/.test(client) ||
      entry.url.length > 500 ||
      entry.key.length > 600 ||
      entry.note.length > 280 ||
      (entry.name?.length ?? 0) > 60 ||
      (entry.startup?.length ?? 0) > 60 ||
      (entry.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(entry.date))
    )
      throw new ConvexError({ message: "Invalid suggestion." });
    const now = Date.now();
    for (const stale of await ctx.db
      .query("launchSuggestionLimits")
      .withIndex("by_at", (q) => q.lt("at", now - day))
      .take(50))
      await ctx.db.delete(stale._id);
    const recent = await ctx.db
      .query("launchSuggestionLimits")
      .withIndex("by_client_at", (q) =>
        q.eq("client", client).gt("at", now - day),
      )
      .take(limits.day);
    const everyone = await ctx.db
      .query("launchSuggestionLimits")
      .withIndex("by_at", (q) => q.gt("at", now - day))
      .take(limits.global);
    if (
      recent.length >= limits.day ||
      recent.filter((r) => r.at > now - hour).length >= limits.hour ||
      everyone.length >= limits.global
    )
      return "limited" as const;
    await ctx.db.insert("launchSuggestionLimits", { client, at: now });
    const existing = await ctx.db
      .query("launchSuggestions")
      .withIndex("by_key", (q) => q.eq("key", entry.key))
      .first();
    if (existing) {
      if (
        !existing.clients.includes(client) &&
        existing.clients.length < limits.voters
      )
        await ctx.db.patch(existing._id, {
          votes: existing.votes + 1,
          clients: [...existing.clients, client],
          updatedAt: now,
        });
      return "duplicate" as const;
    }
    await ctx.db.insert("launchSuggestions", {
      ...entry,
      votes: 1,
      clients: [client],
      createdAt: now,
      updatedAt: now,
    });
    return "created" as const;
  },
});

/** For operators only, e.g. `npx convex run launches:suggestions '{"serverKey":"…"}'`. */
export const suggestions = query({
  args: { serverKey: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, { serverKey, limit }) => {
    authorize(serverKey);
    const rows = await ctx.db
      .query("launchSuggestions")
      .withIndex("by_updated")
      .order("desc")
      .take(Math.min(Math.max(1, limit ?? 50), 200));
    return rows.map(({ clients, ...r }) => r);
  },
});
