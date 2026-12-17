import { v, ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import {
  internalMutation,
  mutation,
  type MutationCtx,
} from "./_generated/server";

const minute = 60000;
function authorize(key: string) {
  if (!key || key !== process.env.SERVER_KEY)
    throw new ConvexError("Not authorized.");
}

// Charge a miss atomically with the refresh lease. Cache hits and concurrent
// readers never spend another visitor's allowance.
async function windowFor(
  ctx: MutationCtx,
  key: string,
  limit: number,
  beforeCharge?: "check" | (() => Promise<number | null>),
) {
  const now = Date.now();
  const row = await ctx.db
    .query("lookupWindows")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();
  const hits = row?.hits.filter((t) => t > now - minute) ?? [];
  if (hits.length >= limit) return hits[hits.length - limit] + minute;
  if (beforeCharge === "check") return null;
  if (beforeCharge) {
    const denied = await beforeCharge();
    if (denied) return denied;
  }
  const data = { key, hits: [...hits, now], expires: now + minute };
  if (row) await ctx.db.replace(row._id, data);
  else await ctx.db.insert("lookupWindows", data);
  return null;
}

export const charge = mutation({
  args: {
    serverKey: v.string(),
    visitor: v.string(),
    kind: v.union(v.literal("write"), v.literal("proof"), v.literal("event")),
  },
  handler: async (ctx, { serverKey, visitor, kind }) => {
    authorize(serverKey);
    return windowFor(
      ctx,
      `${kind}:${visitor}`,
      { write: 60, proof: 30, event: 20 }[kind],
    );
  },
});

function visitorLimit(authenticated: boolean, verified = false) {
  return authenticated ? (verified ? 16 : 8) : verified ? 5 : 3;
}

export const claim = mutation({
  args: {
    serverKey: v.string(),
    login: v.string(),
    visitor: v.string(),
    verified: v.boolean(),
    authenticated: v.boolean(),
  },
  handler: async (ctx, args) => {
    authorize(args.serverKey);
    const now = Date.now();
    const login = args.login.toLowerCase();
    const row = await ctx.db
      .query("publicSnapshots")
      .withIndex("by_login", (q) => q.eq("login", login))
      .unique();
    const snapshot = row && row.expires > now ? row.snapshot : undefined;
    if (args.visitor === "preview")
      return { snapshot, stale: !row || row.freshUntil <= now };
    if (row && (row.freshUntil > now || row.leaseUntil > now))
      return {
        snapshot,
        pending: row.leaseUntil > now,
        stale: row.freshUntil <= now,
      };
    const floor = await ctx.db
      .query("lookupWindows")
      .withIndex("by_key", (q) => q.eq("key", "core-reserve"))
      .unique();
    if (floor && floor.expires > now)
      return { snapshot, retryAt: floor.expires, stale: true };
    const linked = await ctx.db
      .query("links")
      .withIndex("by_lookup", (q) => q.eq("lookupName", login))
      .first();
    if (args.visitor === "badge" && !linked) return { snapshot, stale: true };
    // A visitor who has no searches left must not cache a failure for everyone.
    if (!linked) {
      const retryAt = await windowFor(
        ctx,
        `search:${args.visitor}`,
        visitorLimit(args.authenticated, args.verified),
        "check",
      );
      if (retryAt)
        return { snapshot, retryAt, challenge: !args.verified, stale: true };
    }
    let globalLimit = false;
    const retryAt = await windowFor(
      ctx,
      args.visitor,
      args.visitor === "badge" ? 3 : args.verified ? 7 : 5,
      async () => {
        const busy = await windowFor(
          ctx,
          "lookups",
          args.authenticated ? (linked ? 10 : 8) : linked ? 4 : 3,
        );
        globalLimit = busy !== null;
        return busy;
      },
    );
    if (retryAt)
      return {
        snapshot,
        retryAt,
        challenge: args.visitor !== "badge" && !globalLimit && !args.verified,
        stale: true,
      };
    const leaseUntil = now + minute;
    const data = {
      login,
      snapshot,
      checkpoint: snapshot ? row?.checkpoint : undefined,
      freshUntil: 0,
      leaseUntil,
      expires: Math.max(row?.expires ?? 0, leaseUntil),
    };
    const id = row ? row._id : await ctx.db.insert("publicSnapshots", data);
    if (row) await ctx.db.replace(id, data);
    return {
      snapshot,
      checkpoint: data.checkpoint,
      lease: { id, leaseUntil },
      stale: !!snapshot,
    };
  },
});

export const protectCore = mutation({
  args: { serverKey: v.string(), until: v.number() },
  handler: async (ctx, { serverKey, until }) => {
    authorize(serverKey);
    const row = await ctx.db
      .query("lookupWindows")
      .withIndex("by_key", (q) => q.eq("key", "core-reserve"))
      .unique();
    if (!row)
      await ctx.db.insert("lookupWindows", {
        key: "core-reserve",
        hits: [],
        expires: until,
      });
    else if (row.expires < until)
      await ctx.db.patch(row._id, { expires: until });
  },
});

export const reserveSearch = mutation({
  args: {
    serverKey: v.string(),
    user: v.number(),
    authenticated: v.boolean(),
    visitor: v.optional(v.string()),
    verified: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    authorize(args.serverKey);
    const linked = await ctx.db
      .query("links")
      .withIndex("by_user", (q) => q.eq("user", args.user))
      .unique();
    // Keep the final few searches for linked players.
    const shared = () =>
      windowFor(
        ctx,
        "search",
        args.authenticated ? (linked ? 29 : 24) : linked ? 9 : 7,
      );
    if (linked) return shared();
    return windowFor(
      ctx,
      `search:${args.visitor ?? "legacy"}`,
      visitorLimit(args.authenticated, args.verified),
      shared,
    );
  },
});

export const publish = mutation({
  args: {
    serverKey: v.string(),
    id: v.id("publicSnapshots"),
    leaseUntil: v.number(),
    snapshot: v.string(),
    checkpoint: v.optional(v.string()),
    ttl: v.number(),
    preview: v.boolean(),
  },
  handler: async (ctx, args) => {
    authorize(args.serverKey);
    const row = await ctx.db.get(args.id);
    const now = Date.now();
    if (!row || row.leaseUntil !== args.leaseUntil || row.leaseUntil <= now)
      return false;
    await ctx.db.patch(row._id, {
      snapshot: args.snapshot,
      checkpoint: args.checkpoint,
      leaseUntil: args.preview ? row.leaseUntil : 0,
      freshUntil: now + args.ttl,
      expires: now + 60 * minute,
    });
    return true;
  },
});

export const cleanup = internalMutation({
  args: {},
  handler: async (ctx) => {
    const legacy = await ctx.db
      .query("links")
      .withIndex("by_lookup", (q) => q.eq("lookupName", undefined))
      .take(50);
    for (const link of legacy)
      await ctx.db.patch(link._id, { lookupName: link.login.toLowerCase() });
    for (const table of ["publicSnapshots", "lookupWindows"] as const) {
      const limit = table === "publicSnapshots" ? 10 : 100;
      const expired = await ctx.db
        .query(table)
        .withIndex("by_expiry", (q) => q.lte("expires", Date.now()))
        .take(limit);
      for (const item of expired) await ctx.db.delete(item._id);
      if (expired.length === limit) {
        await ctx.scheduler.runAfter(0, internal.profiles.cleanup, {});
        break;
      }
    }
  },
});
